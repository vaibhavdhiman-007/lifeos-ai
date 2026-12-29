export interface QdrantPointPayload {
  userId: string;
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  text: string;
}

export function isQdrantConfigured(): boolean {
  return Boolean(process.env.QDRANT_URL && process.env.QDRANT_URL.trim().length > 0);
}

function getBaseUrl(): string {
  return (process.env.QDRANT_URL || '').trim().replace(/\/+$/, '');
}

function getCollectionName(): string {
  return (process.env.QDRANT_COLLECTION || 'lifeos_chunks').trim();
}

function getHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (process.env.QDRANT_API_KEY) {
    headers['api-key'] = process.env.QDRANT_API_KEY;
  }
  return headers;
}

async function ensureCollection(vectorSize: number): Promise<void> {
  const base = getBaseUrl();
  const col = encodeURIComponent(getCollectionName());
  const check = await fetch(`${base}/collections/${col}`, { headers: getHeaders() });
  if (check.ok) return;
  await fetch(`${base}/collections/${col}`, {
    method: 'PUT',
    headers: getHeaders(),
    body: JSON.stringify({
      vectors: { size: vectorSize, distance: 'Cosine' },
    }),
  });
}

export async function qdrantUpsertChunks(
  points: Array<{ id: string; vector: number[]; payload: QdrantPointPayload }>
): Promise<boolean> {
  if (!isQdrantConfigured() || points.length === 0) return false;
  try {
    await ensureCollection(points[0].vector.length);
    const base = getBaseUrl();
    const col = encodeURIComponent(getCollectionName());
    const res = await fetch(`${base}/collections/${col}/points?wait=true`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ points }),
    });
    return res.ok;
  } catch (err) {
    console.warn('Qdrant upsert skipped:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function qdrantSearchChunks(
  userId: string,
  vector: number[],
  options?: { documentId?: string; topK?: number }
): Promise<Array<{ id: string; score: number; payload: QdrantPointPayload }> | null> {
  if (!isQdrantConfigured() || vector.length === 0) return null;
  try {
    const base = getBaseUrl();
    const col = encodeURIComponent(getCollectionName());
    const must: Array<Record<string, unknown>> = [{ key: 'userId', match: { value: userId } }];
    if (options?.documentId) {
      must.push({ key: 'documentId', match: { value: options.documentId } });
    }
    const res = await fetch(`${base}/collections/${col}/points/search`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({
        vector,
        limit: options?.topK ?? 5,
        with_payload: true,
        filter: { must },
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: Array<{ id: string; score: number; payload: QdrantPointPayload }> };
    return Array.isArray(data.result) ? data.result : [];
  } catch (err) {
    console.warn('Qdrant search skipped:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function qdrantDeleteDocument(userId: string, documentId: string): Promise<boolean> {
  if (!isQdrantConfigured()) return false;
  try {
    const base = getBaseUrl();
    const col = encodeURIComponent(getCollectionName());
    const res = await fetch(`${base}/collections/${col}/points/delete?wait=true`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({
        filter: {
          must: [
            { key: 'userId', match: { value: userId } },
            { key: 'documentId', match: { value: documentId } },
          ],
        },
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn('Qdrant delete skipped:', err instanceof Error ? err.message : err);
    return false;
  }
}
