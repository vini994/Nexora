import type { QueryIntent, IdentifiedRisk } from '@nexora/contracts';
import type { z } from 'zod';

export const LLM_PROVIDER_TOKEN = Symbol('LLM_PROVIDER_TOKEN');

export interface LLMOptions {
  model?: string;
  purpose?: 'project-planning';
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  systemPrompt?: string;
}

export interface LLMTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface LLMResponse<T = string> {
  content: T;
  rawText: string;
  model: string;
  provider: string;
  usage: LLMTokenUsage;
  latencyMs: number;
}

export interface LLMProvider {
  readonly providerName: string;

  /**
   * Free-form text completion or chat response.
   */
  generateText(prompt: string, options?: LLMOptions): Promise<LLMResponse<string>>;

  /**
   * Structured generation guaranteed to validate against the provided Zod schema.
   */
  generateStructured<T>(
    prompt: string,
    schema: z.ZodSchema<T>,
    options?: LLMOptions,
  ): Promise<LLMResponse<T>>;

  /**
   * Fast intent classification for incoming user queries.
   */
  detectIntent(query: string, options?: LLMOptions): Promise<LLMResponse<QueryIntent>>;

  /**
   * Expands and rewrites queries for hybrid search retrieval.
   */
  rewriteQuery(query: string, options?: LLMOptions): Promise<LLMResponse<string>>;

  /**
   * Synthesizes AI risk signals from discussions, meeting risks, and comments.
   */
  analyzeProjectRisks(
    contextText: string,
    deterministicSummary: string,
    options?: LLMOptions,
  ): Promise<LLMResponse<IdentifiedRisk[]>>;
}
