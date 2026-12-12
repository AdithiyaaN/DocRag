let pipeline: any = null;
let embedderInstance: any = null;

async function getEmbedder() {
  if (embedderInstance) return embedderInstance;

  // Lazy-load to avoid slow startup; singleton after first call
  const { pipeline: createPipeline } = await import('@xenova/transformers');
  embedderInstance = await createPipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
  return embedderInstance;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  const embedder = await getEmbedder();
  const results: number[][] = [];

  for (const text of texts) {
    const output = await embedder(text, { pooling: 'mean', normalize: true });
    results.push(Array.from(output.data as Float32Array));
  }

  return results;
}
