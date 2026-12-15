import { getMeta } from '@/lib/db';

export interface PageCheckpoint {
  nextPage: number;
  totalPages: number;
  total: number;
}

export async function readPageCheckpoint(key: string): Promise<PageCheckpoint | null> {
  try {
    const saved = JSON.parse(await getMeta(key) ?? 'null') as PageCheckpoint | null;
    if (saved && Number.isInteger(saved.nextPage) && saved.nextPage >= 1 &&
        Number.isInteger(saved.totalPages) && saved.totalPages >= 1 && saved.nextPage <= saved.totalPages + 1 &&
        Number.isInteger(saved.total) && saved.total >= 0) return saved;
  } catch { /* Rehacer una descarga cuyo punto de reanudación no es válido. */ }
  return null;
}
