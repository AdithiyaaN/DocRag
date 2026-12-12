# docRag

Ask questions in plain English and get cited answers from your own documents.

---

## Quickstart

**macOS / Linux:**
```bash
git clone https://github.com/AdithiyaaN/DocRag.git
cd DocRag
bash setup.sh
```

**Windows:**
```
git clone https://github.com/AdithiyaaN/DocRag.git
cd DocRag
```
Then double-click `setup.bat`, or in PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
```

The script will:
- Install Node.js, pnpm, Python 3.11, and PostgreSQL if missing
  - macOS: via Homebrew
  - Linux: via apt (Debian/Ubuntu) or dnf (Fedora/RHEL)
  - Windows: via winget (built into Windows 10/11)
- Install ChromaDB and start it locally
- Create the Postgres database and run migrations
- Ask for your Groq API key (free at [console.groq.com](https://console.groq.com))
- Install all dependencies and start both servers

The app opens at **[http://localhost:3000](http://localhost:3000)**.

---

## Architecture

```
Next.js frontend (localhost:3000)
        │
        │ REST API — JWT Bearer token
        ▼
Express backend (localhost:4000)
  ├── PostgreSQL          — user accounts, document metadata
  ├── ChromaDB            — vector embeddings, per-user collections
  ├── uploads/            — raw PDF files stored on disk
  ├── @xenova/transformers — all-MiniLM-L6-v2 embeddings, runs locally, free
  └── Groq API            — chat completions (openai/gpt-oss-20b), free tier
```

**Upload flow:**
1. User uploads a PDF → Express saves it to disk, creates a `Document` record (status: PROCESSING)
2. Text is extracted page-by-page with pdfjs-dist
3. Text is split into 512-token chunks with 64-token overlap
4. Each chunk is embedded with `all-MiniLM-L6-v2` (384-dim vectors)
5. Embeddings are stored in ChromaDB under a per-user collection
6. Document status flips to READY

**Query flow:**
1. User submits a question
2. Question is embedded with the same local model
3. ChromaDB returns the top-5 most similar chunks, filtered to the user's collection
4. Chunks + question go to Groq with a system prompt that forbids answering outside the provided context
5. Answer + source citations (document name, page, excerpt) are returned to the frontend

---

## Decisions and trade-offs

**JWT in localStorage**
Simple to implement for v1. The trade-off is XSS exposure — a production version should use httpOnly cookies via a Next.js API route proxy.

**Local embeddings (@xenova/transformers)**
Groq doesn't offer an embeddings endpoint. Running `all-MiniLM-L6-v2` in-process keeps everything free. The first upload is slow (~30s) while the model downloads (~90MB); subsequent ones are fast. Switching to a paid embedding API is a one-file change in `embedder.ts`.

**pdfjs-dist for extraction**
Free, in-process, no cost. It represents tables as flat text spans, which works for simple tables but loses structure in complex ones. LlamaParse would be a drop-in replacement for better table handling.

**ChromaDB**
Single-node, runs in-process via a local HTTP server. Not horizontally scalable. For production scale, Qdrant or Pinecone are better choices.

**Fire-and-forget processing**
The upload endpoint returns 202 immediately and processes in the background. The frontend polls for status every 3 seconds. This keeps uploads responsive but means errors only surface after the fact.

---

## What was left out and why

- **Rate limiting** — add `express-rate-limit` before exposing publicly
- **Refresh tokens** — 7-day JWT is acceptable for v1
- **Streaming responses** — Groq supports it; skipped to keep the frontend simple
- **Magic bytes PDF validation** — multer checks MIME type but not the actual file header
- **Full-text search fallback** — a Postgres FTS fallback would improve recall when no chunks score above a similarity threshold

---

## Biggest risks

1. **Embedding model cold start** — first upload triggers a ~90MB model download. Pre-warming it in `index.ts` on startup would fix this.
2. **ChromaDB memory** — HNSW index lives in memory. Large collections on a small server will OOM. Qdrant handles this better.
3. **PDF extraction quality** — scanned or image-only PDFs produce empty text. The app will silently create zero chunks and return no results.

---

## AI setup

Built with Kiro (Claude-based). One place it was wrong: the initial `pdfjs-dist` import used the standard ESM build (`pdfjs-dist/build/pdf`), which fails in Node.js without a canvas polyfill. Fixed by switching to the legacy build (`pdfjs-dist/legacy/build/pdf.mjs`). Caught by running the parser against a sample PDF and seeing a `canvas` module not found error.
