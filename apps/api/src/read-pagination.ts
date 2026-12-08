import { HttpStatus } from '@nestjs/common';
import { AppException } from '@nexora/common';
import type { CursorPage } from '@nexora/contracts';
export interface PageOptions {
  limit: number;
  cursor?: string;
  sort?: 'newest' | 'oldest';
  offset?: number;
}

export async function readPage<T extends { id: string }>(
  query: PageOptions,
  anchorExists: (id: string) => Promise<unknown>,
  read: (options: { take: number; cursor?: { id: string }; skip?: number }) => Promise<T[]>,
): Promise<CursorPage<T>> {
  if (query.cursor && (query.offset || !(await anchorExists(query.cursor))))
    throw new AppException(
      'Cursor unavailable for these filters',
      'INVALID_CURSOR',
      HttpStatus.BAD_REQUEST,
    );
  const list = await read({
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : { skip: query.offset ?? 0 }),
  });
  const items = list.slice(0, query.limit);
  return { items, nextCursor: list.length > query.limit ? (items.at(-1)?.id ?? null) : null };
}

export const sortDirection = (query: Pick<PageOptions, 'sort'>) =>
  query.sort === 'oldest' ? 'asc' : 'desc';
export const nullableIso = (value: Date | null) => value?.toISOString() ?? null;
