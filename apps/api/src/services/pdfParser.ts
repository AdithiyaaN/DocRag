import * as fs from 'fs';
import * as path from 'path';

export interface PageContent {
  page: number;
  text: string;
}

export async function extractPages(filePath: string): Promise<PageContent[]> {
  // pdfjs-dist requires a canvas or no-canvas build in Node.js
  // We use the legacy build which works without a DOM
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs' as any);

  const data = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjsLib.getDocument({ data, useWorkerFetch: false, isEvalSupported: false });
  const pdfDocument = await loadingTask.promise;

  const pages: PageContent[] = [];

  for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
    const page = await pdfDocument.getPage(pageNum);
    const content = await page.getTextContent();

    // Join text items, preserving line breaks via transform y-position changes
    let text = '';
    let lastY: number | null = null;

    for (const item of content.items) {
      if ('str' in item) {
        const y = (item as any).transform?.[5] ?? 0;
        if (lastY !== null && Math.abs(y - lastY) > 5) {
          text += '\n';
        }
        text += (item as any).str;
        lastY = y;
      }
    }

    pages.push({ page: pageNum, text: text.trim() });
  }

  return pages;
}
