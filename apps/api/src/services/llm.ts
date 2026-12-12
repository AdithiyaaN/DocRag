import OpenAI from 'openai';
import { RetrievedChunk } from './vectorStore';

let openaiClient: OpenAI | null = null;

function getClient(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({
      baseURL: 'https://api.groq.com/openai/v1',
      apiKey: process.env.GROQ_API_KEY!,
    });
  }
  return openaiClient;
}

export interface Source {
  documentName: string;
  page: number;
  chunkText: string;
}

export interface AnswerResult {
  answer: string;
  sources: Source[];
}

const SYSTEM_PROMPT = `You are a document assistant. Your only job is to answer questions using the provided context passages.

Rules:
- Answer ONLY using information from the provided context. Do not use outside knowledge.
- If the context does not contain enough information to answer, say exactly: "I don't have enough information in the provided documents to answer that."
- Be concise and direct.
- Do not make up facts, citations, or page numbers.
- When referencing information, you may note which passage it came from.`;

export async function generateAnswer(
  question: string,
  contextChunks: RetrievedChunk[]
): Promise<AnswerResult> {
  const client = getClient();

  // Build numbered context block
  const contextBlock = contextChunks
    .map(
      (chunk, i) =>
        `[${i + 1}] Source: "${chunk.documentName}", Page ${chunk.page}\n${chunk.text}`
    )
    .join('\n\n');

  const userMessage = `Context passages:\n\n${contextBlock}\n\nQuestion: ${question}`;

  const completion = await client.chat.completions.create({
    model: 'openai/gpt-oss-20b',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMessage },
    ],
    temperature: 0.1, // Low temperature for factual, grounded answers
  });

  const answer = completion.choices[0]?.message?.content ?? 'No response generated.';

  const sources: Source[] = contextChunks.map(chunk => ({
    documentName: chunk.documentName,
    page: chunk.page,
    chunkText: chunk.text,
  }));

  return { answer, sources };
}
