import type { DependencyCheck, SearchQueryInput, SearchResponse } from '@nexora/contracts';

export const SEARCH_PROVIDER_TOKEN = Symbol('SEARCH_PROVIDER_TOKEN');

export interface SearchSecurityContext {
  tenantId: string;
  userId: string;
  allowedProjectIds: string[];
  permissions: string[];
  isSuperAdminOrOwner?: boolean;
}

export interface SearchProvider {
  /**
   * Execute unified search across all domains with strict security filters.
   */
  search(query: SearchQueryInput, context: SearchSecurityContext): Promise<SearchResponse>;

  /**
   * Check health and availability of search backend.
   */
  checkHealth(): Promise<DependencyCheck>;
}
