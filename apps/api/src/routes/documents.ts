import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/requireAuth';
import { extractPages } from '../services/pdfParser';
import { chunkPages } from '../services/chunker';
import { embedTexts } from '../services/embedder';
import { upsertChunks, deleteChunks, queryChunks } from '../services/vectorStore';
import { generateAnswer } from '../services/llm';

const router = Router();

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    cb(null, `${unique}-${file.originalname}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are accepted'));
    }
  },
});

// POST /documents/upload
router.post('/upload', requireAuth, upload.single('file'), async (req: Request, res: Response): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  const userId = req.user!.userId;
  const documentName = req.body.name || req.file.originalname;
  const filePath = req.file.path;

  // Versioning: if a document with this name already exists, replace it
  const existing = await prisma.document.findUnique({
    where: { userId_name: { userId, name: documentName } },
  });

  let newVersion = 1;

  if (existing) {
    // Delete old chunks from ChromaDB
    await deleteChunks(userId, existing.id);
    // Delete old file from disk
    if (fs.existsSync(existing.storedPath)) {
      fs.unlinkSync(existing.storedPath);
    }
    // Delete old DB record
    await prisma.document.delete({ where: { id: existing.id } });
    newVersion = existing.version + 1;
  }

  // Create new document record
  const document = await prisma.document.create({
    data: {
      userId,
      name: documentName,
      version: newVersion,
      storedPath: filePath,
      status: 'PROCESSING',
    },
  });

  // Run extraction + embedding asynchronously so the upload returns quickly
  res.status(202).json({
    documentId: document.id,
    name: document.name,
    version: document.version,
    status: document.status,
  });

  // Background processing (fire-and-forget with error handling)
  processDocument(document.id, userId, documentName, filePath).catch(async (err) => {
    console.error(`Failed to process document ${document.id}:`, err);
    await prisma.document.update({
      where: { id: document.id },
      data: { status: 'ERROR' },
    }).catch(() => {});
  });
});

async function processDocument(
  documentId: string,
  userId: string,
  documentName: string,
  filePath: string
): Promise<void> {
  // Extract text from PDF
  const pages = await extractPages(filePath);

  // Chunk pages
  const chunks = chunkPages(pages, documentId, documentName);

  if (chunks.length === 0) {
    await prisma.document.update({
      where: { id: documentId },
      data: { status: 'ERROR' },
    });
    return;
  }

  // Embed all chunks
  const embeddings = await embedTexts(chunks.map(c => c.text));

  // Store in ChromaDB
  await upsertChunks(userId, chunks, embeddings);

  // Mark as ready
  await prisma.document.update({
    where: { id: documentId },
    data: { status: 'READY' },
  });
}

// GET /documents — list user's documents
router.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.userId;
  const documents = await prisma.document.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, version: true, status: true, createdAt: true },
  });
  res.json({ documents });
});

// GET /documents/:id — get a single document
router.get('/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.userId;
  const docId = req.params['id'] as string;
  const document = await prisma.document.findFirst({
    where: { id: docId, userId },
    select: { id: true, name: true, version: true, status: true, createdAt: true },
  });
  if (!document) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  res.json({ document });
});

// DELETE /documents/:id
router.delete('/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.userId;
  const docId = req.params['id'] as string;
  const document = await prisma.document.findFirst({
    where: { id: docId, userId },
  });

  if (!document) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  // Delete ChromaDB chunks
  await deleteChunks(userId, document.id);

  // Delete file from disk
  if (fs.existsSync(document.storedPath)) {
    fs.unlinkSync(document.storedPath);
  }

  // Delete DB record
  await prisma.document.delete({ where: { id: document.id } });

  res.status(204).send();
});

// POST /documents/query
const QuerySchema = z.object({
  question: z.string().min(1).max(1000),
  documentIds: z.array(z.string()).optional(),
});

router.post('/query', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = QuerySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { question, documentIds } = parsed.data;
  const userId = req.user!.userId;

  // Embed the question
  const [queryEmbedding] = await embedTexts([question]);

  // Retrieve top-5 relevant chunks
  const chunks = await queryChunks(userId, queryEmbedding, 5, documentIds);

  if (chunks.length === 0) {
    res.json({
      answer: 'No relevant documents found. Please upload documents before asking questions.',
      sources: [],
    });
    return;
  }

  // Generate answer with Grok
  const result = await generateAnswer(question, chunks);

  res.json(result);
});

export default router;
