# docRag

Ask questions in plain English and get cited answers from your own documents.

## Live demo

- Frontend: [Vercel URL — set after deploy]
- Backend: [Railway URL — set after deploy]

---

## Local development

### Prerequisites

- Node.js 20+
- pnpm (`npm install -g pnpm`)
- Docker (for Postgres and ChromaDB)

### Setup

```bash
# 1. Start Postgres and ChromaDB
docker compose up -d

# 2. Install dependencies
pnpm install

# 3. Configure the API
cp apps/api/.env.example apps/api/.env
# Edit apps/api/.env — set JWT_SECRET and GROQ_API_KEY

# 4. Configure the frontend
cp apps/web/.env.example apps/web/.env.local

# 5. Run database migrations
cd apps/api && pnpm db:migrate && cd ../..

# 6. Start both apps
pnpm dev
```

The API runs at `http://localhost:4000` and the frontend at `http://localhost:3000`.

---

## Architecture

```
Next.js (Vercel)
     │
     │ REST API (JWT Bearer token)
     ▼
Express + TypeScript (Railway)
  ├── PostgreSQL (Railway add-on)   — user accounts, document metadata
  ├── ChromaDB (Railway Docker)     — vector embeddings, per-user collections
  ├── Railway Volume (/uploads)     — raw PDF files
  ├── @xenova/transformers (local)  — all-MiniLM-L6-v2 embeddings, free
  └── Groq API (free)                — chat completions, llama-3.3-70b-versatile
```

**Upload flow:**
1. User uploads a PDF → Express saves it to disk, creates a `Document` record (status: PROCESSING)
2. API extracts text page-by-page with pdfjs-dist
3. Text is split into 512-token chunks with 64-token overlap
4. Each chunk is embedded with the local `all-MiniLM-L6-v2` model (384 dimensions)
5. Embeddings are stored in ChromaDB under a per-user collection
6. Document status flips to READY

**Query flow:**
1. User submits a question
2. Question is embedded with the same local model
3. ChromaDB returns the top-5 most similar chunks (cosine similarity), filtered to the user's collection
4. Chunks + question are sent to Groq (`llama-3.3-70b-versatile`) with a system prompt that forbids answering outside the provided context
5. Answer + source citations (document name, page, excerpt) are returned to the frontend

---

## Decisions and trade-offs

**JWT in localStorage**
Simple to implement and works across Vercel + Railway deployments. The trade-off is XSS exposure: a script injected into the page could read the token. For v1 this is acceptable; production should move to httpOnly cookies via a Next.js API route proxy.

**Local embeddings (@xenova/transformers)**
Groq doesn't offer an embeddings endpoint. Running `all-MiniLM-L6-v2` in-process keeps everything free. The downside is a ~200ms cold-start on the first embed call while the model downloads, and slightly lower quality than larger hosted models. Switching to a paid embedding API (OpenAI, Cohere) is a one-file change in `embedder.ts`.

**pdfjs-dist for extraction**
Good general-purpose extraction, runs in-process, no cost. It represents tables as extracted text spans, which works for simple tables but loses structure in complex ones (merged cells, rotated headers). For better table handling, a paid service like LlamaParse would be a drop-in replacement.

**ChromaDB**
Runs in Docker with zero config and has an official TypeScript client. The trade-off is that ChromaDB is single-node and not horizontally scalable. For production scale, Qdrant or Pinecone would be better choices.

**Fire-and-forget processing**
The upload endpoint returns a 202 immediately and processes the PDF in the background. The frontend polls for status. This keeps uploads fast but means errors only surface after the fact.

---

## What was left out and why

- **Rate limiting** — not critical for v1; add `express-rate-limit` before exposing publicly
- **Refresh tokens** — 7-day JWT is a reasonable v1 trade-off; worth adding for production
- **Streaming responses** — Groq supports streaming; skipped to keep the frontend simple
- **File type validation beyond MIME** — multer checks the MIME type but not the magic bytes; a production app should validate the PDF header
- **Virus scanning** — out of scope for v1
- **Full-text search fallback** — if ChromaDB finds no chunks above a similarity threshold, a Postgres full-text search fallback would improve recall

---

## Biggest risks

1. **Embedding model cold start** — The first request after a Railway deploy downloads the model weights (~90MB). This can cause a timeout on the first upload. Mitigation: pre-warm the model in `index.ts` on startup.

2. **ChromaDB memory on Railway free tier** — ChromaDB loads its HNSW index into memory. With many users and large collections this will OOM on a small instance. Mitigation: upgrade the Railway service, or switch to Qdrant which has better memory management.

3. **PDF extraction quality** — Complex PDFs (scanned, image-only, heavily formatted) will produce garbled text. pdfjs-dist cannot OCR images. Mitigation: detect empty-text pages and return a user-visible warning.

4. **Per-user collection naming** — ChromaDB collection names are limited to 63 characters and must match `[a-zA-Z0-9-_]`. The current scheme (`user-{cuid}`) is safe but worth validating on user creation.

---

## AI setup

This project was built with Kiro. See `KIRO.md` for the session details.

One place the AI was wrong: the initial `pdfjs-dist` import used the standard ESM entry point (`pdfjs-dist/build/pdf`), which fails in Node.js without a canvas polyfill. The fix was switching to the legacy build (`pdfjs-dist/legacy/build/pdf.mjs`) which works without a DOM. Caught by a quick test-run of the parser against a sample PDF.
