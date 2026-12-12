import { PageContent } from './pdfParser';

export interface Chunk {
  id: string;
  documentId: string;
  documentName: string;
  page: number;
  chunkIndex: number;
  text: string;
}

// Approximate token count: 1 token ≈ 0.75 words
const WORDS_PER_TOKEN = 0.75;
const MAX_TOKENS = 512;
const OVERLAP_TOKENS = 64;

const MAX_WORDS = Math.floor(MAX_TOKENS * WORDS_PER_TOKEN);       // ~384 words
const OVERLAP_WORDS = Math.floor(OVERLAP_TOKENS * WORDS_PER_TOKEN); // ~48 words

function splitIntoSentences(text: string): string[] {
  // Split on sentence-ending punctuation followed by whitespace
  return text
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

export function chunkPages(
  pages: PageContent[],
  documentId: string,
  documentName: string
): Chunk[] {
  const chunks: Chunk[] = [];
  let chunkIndex = 0;

  for (const { page, text } of pages) {
    if (!text.trim()) continue;

    const sentences = splitIntoSentences(text);
    let currentWords: string[] = [];
    let currentSentences: string[] = [];

    for (const sentence of sentences) {
      const sentenceWords = sentence.split(/\s+/);

      if (currentWords.length + sentenceWords.length > MAX_WORDS && currentWords.length > 0) {
        // Emit the current chunk
        chunks.push({
          id: `${documentId}_p${page}_c${chunkIndex}`,
          documentId,
          documentName,
          page,
          chunkIndex,
          text: currentSentences.join(' '),
        });
        chunkIndex++;

        // Keep overlap: take the last OVERLAP_WORDS worth of content
        const overlapText = currentWords.slice(-OVERLAP_WORDS).join(' ');
        currentWords = overlapText.split(/\s+/);
        currentSentences = [overlapText];
      }

      currentWords.push(...sentenceWords);
      currentSentences.push(sentence);
    }

    // Emit the last chunk for this page
    if (currentWords.length > 0) {
      chunks.push({
        id: `${documentId}_p${page}_c${chunkIndex}`,
        documentId,
        documentName,
        page,
        chunkIndex,
        text: currentSentences.join(' '),
      });
      chunkIndex++;
    }
  }

  return chunks;
}
