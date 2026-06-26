/**
 * Embedding generation client for Synapse semantic search (Phase 2).
 *
 * Uses a local Ollama instance running nomic-embed-text (768 dims) to generate
 * vector embeddings for memories. The embeddings are stored in PostgreSQL as BYTEA
 * and compared via cosine similarity at query time.
 *
 * Architecture:
 *   - Synapse API → POST http://schaefer_ollama:11434/api/embed {model, input}
 *   - Ollama returns {embeddings: [[0.01, -0.02, ...]]}
 *   - We serialize the Float32Array to a Buffer for storage
 *   - At query time, we compute cosine similarity against all stored embeddings
 *
 * Why Ollama + nomic-embed-text?
 *   - Fully local, no API costs, no data leaves the server
 *   - nomic-embed-text is 274MB, runs on CPU, 768 dims (good quality/size ratio)
 *   - Ollama handles model loading/caching — we just call the HTTP API
 *
 * Fallback strategy:
 *   - If OLLAMA_URL is not set, embedding generation is silently skipped
 *   - Semantic search will return empty results if no embeddings exist
 *   - The API still works (FTS5 search is unaffected) — graceful degradation
 */

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://schaefer_ollama:11434';
const EMBED_MODEL = process.env.EMBED_MODEL || 'nomic-embed-text';
const EMBED_DIMS = parseInt(process.env.EMBED_DIMS || '768', 10);

// Check if Ollama is enabled (URL set and reachable)
let ollamaEnabled: boolean | null = null;

async function checkOllama(): Promise<boolean> {
  if (ollamaEnabled !== null) return ollamaEnabled;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${OLLAMA_URL}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    ollamaEnabled = res.ok;
    if (ollamaEnabled) {
      console.log(`[embeddings] Ollama connected at ${OLLAMA_URL}, model=${EMBED_MODEL}, dims=${EMBED_DIMS}`);
    } else {
      console.warn(`[embeddings] Ollama at ${OLLAMA_URL} returned ${res.status} — semantic search disabled`);
    }
  } catch (e) {
    ollamaEnabled = false;
    console.warn(`[embeddings] Ollama not reachable at ${OLLAMA_URL}: ${e instanceof Error ? e.message : 'unknown'} — semantic search disabled`);
  }
  return ollamaEnabled;
}

// Check on startup (non-blocking)
checkOllama();

// Re-check every 5 minutes in case Ollama comes online later
setInterval(() => { ollamaEnabled = null; }, 5 * 60 * 1000).unref();

export interface EmbeddingResult {
  embedding: Float32Array;
  dims: number;
  model: string;
}

/**
 * Generate an embedding for a single text input.
 * Returns null if Ollama is not available (graceful degradation).
 */
export async function generateEmbedding(text: string): Promise<EmbeddingResult | null> {
  const enabled = await checkOllama();
  if (!enabled) return null;

  // Truncate to ~2000 chars to stay within nomic-embed-text context (2048 tokens)
  const truncated = text.length > 2000 ? text.slice(0, 2000) : text;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000); // 30s timeout
    const res = await fetch(`${OLLAMA_URL}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: EMBED_MODEL, input: truncated }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.error(`[embeddings] Ollama API error: ${res.status} ${res.statusText}`);
      return null;
    }

    const data = await res.json() as { embeddings: number[][] };
    if (!data.embeddings || data.embeddings.length === 0) {
      console.error('[embeddings] Ollama returned no embeddings');
      return null;
    }

    const embeddingArray = data.embeddings[0];
    return {
      embedding: new Float32Array(embeddingArray),
      dims: embeddingArray.length,
      model: EMBED_MODEL,
    };
  } catch (e) {
    console.error(`[embeddings] Failed to generate embedding: ${e instanceof Error ? e.message : 'unknown'}`);
    return null;
  }
}

/**
 * Generate embeddings for multiple texts in a single batch.
 * More efficient than calling generateEmbedding() in a loop.
 */
export async function generateEmbeddings(texts: string[]): Promise<(EmbeddingResult | null)[]> {
  const enabled = await checkOllama();
  if (!enabled) return texts.map(() => null);

  // Truncate each text
  const truncated = texts.map(t => t.length > 2000 ? t.slice(0, 2000) : t);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000); // 60s for batch
    const res = await fetch(`${OLLAMA_URL}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: EMBED_MODEL, input: truncated }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.error(`[embeddings] Ollama batch API error: ${res.status}`);
      return texts.map(() => null);
    }

    const data = await res.json() as { embeddings: number[][] };
    if (!data.embeddings) return texts.map(() => null);

    return data.embeddings.map(arr => arr ? {
      embedding: new Float32Array(arr),
      dims: arr.length,
      model: EMBED_MODEL,
    } : null);
  } catch (e) {
    console.error(`[embeddings] Batch failed: ${e instanceof Error ? e.message : 'unknown'}`);
    return texts.map(() => null);
  }
}

/**
 * Serialize a Float32Array to a Buffer for PostgreSQL BYTEA storage.
 */
export function embeddingToBuffer(embedding: Float32Array): Buffer {
  return Buffer.from(embedding.buffer, embedding.byteOffset, embedding.byteLength);
}

/**
 * Deserialize a Buffer back to a Float32Array.
 */
export function bufferToEmbedding(buf: Buffer): Float32Array {
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

/**
 * Compute cosine similarity between two vectors.
 * Returns a value between -1 and 1 (1 = identical, 0 = unrelated, -1 = opposite).
 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new Error(`Dimension mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export { EMBED_DIMS, EMBED_MODEL, OLLAMA_URL };
