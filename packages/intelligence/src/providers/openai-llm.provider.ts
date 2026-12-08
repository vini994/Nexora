import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { IdentifiedRisk, QueryIntent } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import { z } from 'zod';
import { DeterministicLLMProvider } from './deterministic-llm.provider';
import type { LLMOptions, LLMProvider, LLMResponse } from './llm.interface';

@Injectable()
export class OpenAILLMProvider implements LLMProvider {
  readonly providerName = 'openai';
  private readonly fallback: DeterministicLLMProvider;
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-intelligence-openai',
    level: 'info',
  });

  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {
    this.fallback = new DeterministicLLMProvider();
  }

  async generateText(prompt: string, options?: LLMOptions): Promise<LLMResponse<string>> {
    const apiKey = this.env.LLM_API_KEY;
    if (!apiKey) {
      if (this.env.NODE_ENV !== 'test' && this.env.NODE_ENV !== 'development')
        throw new Error('OpenAI credentials unavailable');
      return this.fallback.generateText(prompt, options);
    }

    const startTime = Date.now();
    const model = options?.model ?? this.env.LLM_MODEL ?? 'gpt-4o-mini';

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: options?.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(options?.systemPrompt ? [{ role: 'system', content: options.systemPrompt }] : []),
            { role: 'user', content: prompt },
          ],
          temperature: options?.temperature ?? 0.2,
          max_tokens: options?.maxTokens ?? 1000,
        }),
      });

      if (!response.ok) {
        throw new Error(`OpenAI API returned status ${response.status}`);
      }

      const data = (await response.json()) as {
        choices: Array<{ message: { content: string } }>;
        usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      };

      const rawText = data.choices[0]?.message?.content ?? '';
      const latencyMs = Date.now() - startTime;

      return {
        content: rawText,
        rawText,
        model,
        provider: this.providerName,
        usage: {
          inputTokens: data.usage.prompt_tokens,
          outputTokens: data.usage.completion_tokens,
          totalTokens: data.usage.total_tokens,
        },
        latencyMs,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`OpenAI completion failed (${msg})`);
      throw new Error('OpenAI text generation failed');
    }
  }

  async generateStructured<T>(
    prompt: string,
    schema: z.ZodSchema<T>,
    options?: LLMOptions,
  ): Promise<LLMResponse<T>> {
    const apiKey = this.env.LLM_API_KEY;
    if (!apiKey) {
      if (this.env.NODE_ENV !== 'test' && this.env.NODE_ENV !== 'development')
        throw new Error('OpenAI credentials unavailable');
      return this.fallback.generateStructured(prompt, schema, options);
    }

    try {
      const systemPrompt = `${options?.systemPrompt ?? ''}\nYou must output strictly valid JSON conforming to the requested schema. Return raw JSON only with no markdown wrapping.`;
      const res = await this.generateText(prompt, { ...options, systemPrompt });
      const cleaned = res.rawText
        .replace(/^```json\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      const parsed = schema.parse(JSON.parse(cleaned));

      return {
        content: parsed,
        rawText: res.rawText,
        model: res.model,
        provider: this.providerName,
        usage: res.usage,
        latencyMs: res.latencyMs,
      };
    } catch (error) {
      if (this.env.NODE_ENV !== 'test' && this.env.NODE_ENV !== 'development') throw error;
      return this.fallback.generateStructured(prompt, schema, options);
    }
  }

  async detectIntent(query: string, options?: LLMOptions): Promise<LLMResponse<QueryIntent>> {
    return this.fallback.detectIntent(query, options);
  }

  async rewriteQuery(query: string, options?: LLMOptions): Promise<LLMResponse<string>> {
    return this.fallback.rewriteQuery(query, options);
  }

  async analyzeProjectRisks(
    contextText: string,
    deterministicSummary: string,
    options?: LLMOptions,
  ): Promise<LLMResponse<IdentifiedRisk[]>> {
    const apiKey = this.env.LLM_API_KEY;
    if (!apiKey) {
      if (this.env.NODE_ENV !== 'test' && this.env.NODE_ENV !== 'development')
        throw new Error('OpenAI credentials unavailable');
      return this.fallback.analyzeProjectRisks(contextText, deterministicSummary, options);
    }

    try {
      const prompt = `Synthesize identified project risks given context and deterministic findings:\nDeterministic: ${deterministicSummary}\nContext: ${contextText}`;
      const res = await this.generateStructured(
        prompt,
        z.array(z.custom<IdentifiedRisk>()),
        options,
      );
      return res;
    } catch (error) {
      if (this.env.NODE_ENV !== 'test' && this.env.NODE_ENV !== 'development') throw error;
      return this.fallback.analyzeProjectRisks(contextText, deterministicSummary, options);
    }
  }
}
