import { ChromaClient, Collection } from 'chromadb';
import { Chunk } from './chunker';

let client: ChromaClient | null = null;

function getClient(): ChromaClient {
  if (!client) {
    client = new ChromaClient({ path: process.env.CHROMA_URL || 'http://localhost:8000' });
  }
  return client;
}

function collectionName(userId: string): string {
  // ChromaDB collection names must be alphanumeric + hyphens, 3-63 chars
  return `user-${userId}`.slice(0, 63);
}

async function getOrCreateCollection(userId: string): Promise<Collection> {
  const chroma = getClient();
  return chroma.getOrCreateCollection({
    name: collectionName(userId),
    metadata: { 'hnsw:space': 'cosine' },
  });
}

export interface RetrievedChunk {
  id: string;
  documentId: string;
  documentName: string;
  page: number;
  chunkIndex: number;
  text: string;
  distance: number;
}

export async function upsertChunks(
  userId: string,
  chunks: Chunk[],
  embeddings: number[][]
): Promise<void> {
  if (chunks.length === 0) return;

  const collection = await getOrCreateCollection(userId);

  await collection.upsert({
    ids: chunks.map(c => c.id),
    embeddings,
    documents: chunks.map(c => c.text),
    metadatas: chunks.map(c => ({
      documentId: c.documentId,
      documentName: c.documentName,
      page: c.page,
      chunkIndex: c.chunkIndex,
    })),
  });
}

export async function deleteChunks(userId: string, documentId: string): Promise<void> {
  try {
    const collection = await getOrCreateCollection(userId);
    await collection.delete({ where: { documentId } });
  } catch (err) {
    // Collection may not exist yet — that's fine
    console.warn(`deleteChunks: collection for user ${userId} may not exist`, err);
  }
}

export async function queryChunks(
  userId: string,
  queryEmbedding: number[],
  topK: number,
  documentIds?: string[]
): Promise<RetrievedChunk[]> {
  const collection = await getOrCreateCollection(userId);

  const whereClause = documentIds && documentIds.length > 0
    ? { documentId: { $in: documentIds } }
    : undefined;

  const results = await collection.query({
    queryEmbeddings: [queryEmbedding],
    nResults: topK,
    where: whereClause,
    include: ['documents', 'metadatas', 'distances'] as any,
  });

  const chunks: RetrievedChunk[] = [];

  if (!results.ids[0]) return chunks;

  for (let i = 0; i < results.ids[0].length; i++) {
    const meta = results.metadatas[0][i] as any;
    chunks.push({
      id: results.ids[0][i],
      documentId: meta.documentId,
      documentName: meta.documentName,
      page: meta.page,
      chunkIndex: meta.chunkIndex,
      text: results.documents[0][i] ?? '',
      distance: results.distances?.[0]?.[i] ?? 1,
    });
  }

  return chunks;
}
