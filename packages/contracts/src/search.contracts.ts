export type SearchEntityType =
  | 'PROJECT'
  | 'TASK'
  | 'COMMENT'
  | 'MEETING'
  | 'DOCUMENT'
  | 'DECISION'
  | 'ACTION_ITEM'
  | 'INTEGRATION_ACTIVITY';

export const SEARCH_ENTITY_TYPES: SearchEntityType[] = [
  'PROJECT',
  'TASK',
  'COMMENT',
  'MEETING',
  'DOCUMENT',
  'DECISION',
  'ACTION_ITEM',
  'INTEGRATION_ACTIVITY',
];

export type SearchMode = 'hybrid' | 'keyword' | 'vector';

export interface SearchQueryInput {
  query?: string;
  entityType?: SearchEntityType | 'ALL';
  projectId?: string;
  startDate?: string;
  endDate?: string;
  authorId?: string;
  status?: string;
  mode?: SearchMode;
  limit?: number;
  offset?: number;
  cursor?: string;
}

export interface SearchResultItem {
  id: string;
  entityType: SearchEntityType;
  title: string;
  content: string;
  snippet?: string;
  projectId?: string | null;
  projectName?: string | null;
  authorId?: string | null;
  authorName?: string | null;
  status?: string | null;
  score: number;
  keywordScore?: number;
  vectorScore?: number;
  createdAt: string;
  updatedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface SearchResponse {
  items: SearchResultItem[];
  total: number;
  mode: SearchMode;
  nextCursor?: string | null;
  hasMore: boolean;
  tookMs: number;
}

export interface EmbeddingUsageStats {
  provider: string;
  dimensions: number;
  totalTokens: number;
  totalRequests: number;
  totalErrors: number;
  lastUsedAt?: string;
}
