# AI Setup — Kiro

This project was built using **Kiro IDE** (Kiro AI assistant).

## Model

- Main coding agent: Kiro (Claude-based, Auto model)
- LLM used in the app: xAI Grok (`grok-3-mini`) via OpenAI-compatible API

## How it was used

Kiro planned the full implementation, scaffolded the monorepo, wrote all source files,
and set up the deployment configuration. The plan was discussed and agreed on before
implementation started.

## One place Kiro was wrong

The initial `pdfjs-dist` integration used the standard ESM build:
```ts
import * as pdfjsLib from 'pdfjs-dist';
```
This fails in Node.js because the standard build expects a browser canvas API.
The fix was using the legacy Node.js-compatible build:
```ts
const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
```
Caught by running the parser against a sample PDF and seeing a `canvas` module not found error.
