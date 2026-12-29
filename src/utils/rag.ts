export interface TextChunkInput {
  text: string;
  chunkSize?: number;
  overlap?: number;
  charsPerPage?: number;
}

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number;
  text: string;
}

export interface EmbeddedChunk {
  id: string;
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  text: string;
  embedding: number[];
}

export interface RankedChunk extends EmbeddedChunk {
  score: number;
}

export function normalizeDocumentText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function chunkTextWithPages({
  text,
  chunkSize = 1100,
  overlap = 180,
  charsPerPage = 2400,
}: TextChunkInput): TextChunk[] {
  const cleaned = normalizeDocumentText(text);
  if (!cleaned) return [];

  const safeChunkSize = Math.max(200, Math.min(3600, chunkSize));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeChunkSize * 0.4), overlap));
  const step = Math.max(100, safeChunkSize - safeOverlap);

  const chunks: TextChunk[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < cleaned.length && index < 200) {
    let end = Math.min(cleaned.length, cursor + safeChunkSize);

    // Prefer splitting cleanly on paragraph or sentence boundaries
    if (end < cleaned.length) {
      const windowStart = cursor + Math.floor(safeChunkSize * 0.55);
      const paragraphBreak = cleaned.lastIndexOf('\n\n', end);
      const sentenceBreak = cleaned.lastIndexOf('. ', end);
      if (paragraphBreak >= windowStart) {
        end = paragraphBreak;
      } else if (sentenceBreak >= windowStart) {
        end = sentenceBreak + 1;
      }
    }

    const slice = cleaned.slice(cursor, end).trim();
    if (slice.length > 0) {
      chunks.push({
        chunkIndex: index,
        pageNumber: Math.max(1, Math.floor(cursor / charsPerPage) + 1),
        text: slice,
      });
      index += 1;
    }

    if (end >= cleaned.length) break;
    cursor = Math.max(cursor + 1, end - safeOverlap);
    if (cursor < step * index && index > 1 && end - safeOverlap <= cursor - 1) {
      cursor = end;
    }
  }

  return chunks;
}

export function compactEmbedding(vector: number[], dims = 256): number[] {
  if (!Array.isArray(vector) || vector.length === 0) return [];
  const slice = vector.slice(0, Math.min(dims, vector.length));
  let normSq = 0;
  for (const val of slice) {
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq) || 1;
  return slice.map((val) => Number((val / norm).toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return dot / denom;
}

export function lexicalScore(query: string, text: string): number {
  const qTokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);
  if (!qTokens.length) return 0;
  const lower = text.toLowerCase();
  let matches = 0;
  for (const token of qTokens) {
    if (lower.includes(token)) matches += 1;
  }
  return matches / qTokens.length;
}

export function rankChunksHybrid(
  query: string,
  queryEmbedding: number[],
  chunks: EmbeddedChunk[],
  options?: { documentId?: string; topK?: number; minScore?: number }
): RankedChunk[] {
  const topK = options?.topK ?? 5;
  const minScore = options?.minScore ?? 0.05;
  const filtered = options?.documentId
    ? chunks.filter((c) => c.documentId === options.documentId)
    : chunks;

  return filtered
    .map((chunk) => {
      const vec = queryEmbedding.length && chunk.embedding?.length
        ? cosineSimilarity(queryEmbedding, chunk.embedding)
        : 0;
      const lex = lexicalScore(query, chunk.text);
      const score = queryEmbedding.length && chunk.embedding?.length
        ? vec * 0.78 + lex * 0.22
        : lex;
      return { ...chunk, score: Number(score.toFixed(4)) };
    })
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
