import { Injectable } from '@nestjs/common';
import type { LLMProvider } from './llm.interface';
import type { EmbeddingProvider } from './embedding.interface';
import type { RerankerProvider } from './reranker.interface';
import type { TranscriptionProvider } from '../transcription/transcription.interface';

@Injectable()
export class AiProviderRegistry {
  private readonly llmProviders = new Map<string, LLMProvider>();
  private readonly embeddingProviders = new Map<string, EmbeddingProvider>();
  private readonly rerankerProviders = new Map<string, RerankerProvider>();
  private readonly transcriptionProviders = new Map<string, TranscriptionProvider>();

  private defaultLlmProvider = 'deterministic';
  private defaultEmbeddingProvider = 'deterministic';
  private defaultRerankerProvider = 'passthrough';
  private defaultTranscriptionProvider = 'deterministic';

  // LLM Provider Management
  registerLLMProvider(provider: LLMProvider, isDefault = false): void {
    this.llmProviders.set(provider.providerName.toLowerCase(), provider);
    if (isDefault || this.llmProviders.size === 1) {
      this.defaultLlmProvider = provider.providerName.toLowerCase();
    }
  }

  getLLMProvider(name?: string): LLMProvider {
    const key = (name || this.defaultLlmProvider).toLowerCase();
    const provider = this.llmProviders.get(key) || this.llmProviders.get(this.defaultLlmProvider);
    if (!provider) {
      throw new Error(`LLMProvider "${name || this.defaultLlmProvider}" is not registered.`);
    }
    return provider;
  }

  // Embedding Provider Management
  registerEmbeddingProvider(provider: EmbeddingProvider, isDefault = false): void {
    this.embeddingProviders.set(provider.providerName.toLowerCase(), provider);
    if (isDefault || this.embeddingProviders.size === 1) {
      this.defaultEmbeddingProvider = provider.providerName.toLowerCase();
    }
  }

  getEmbeddingProvider(name?: string): EmbeddingProvider {
    const key = (name || this.defaultEmbeddingProvider).toLowerCase();
    const provider =
      this.embeddingProviders.get(key) ||
      this.embeddingProviders.get(this.defaultEmbeddingProvider);
    if (!provider) {
      throw new Error(
        `EmbeddingProvider "${name || this.defaultEmbeddingProvider}" is not registered.`,
      );
    }
    return provider;
  }

  // Reranker Provider Management
  registerRerankerProvider(provider: RerankerProvider, isDefault = false): void {
    this.rerankerProviders.set(provider.providerName.toLowerCase(), provider);
    if (isDefault || this.rerankerProviders.size === 1) {
      this.defaultRerankerProvider = provider.providerName.toLowerCase();
    }
  }

  getRerankerProvider(name?: string): RerankerProvider {
    const key = (name || this.defaultRerankerProvider).toLowerCase();
    const provider =
      this.rerankerProviders.get(key) || this.rerankerProviders.get(this.defaultRerankerProvider);
    if (!provider) {
      throw new Error(
        `RerankerProvider "${name || this.defaultRerankerProvider}" is not registered.`,
      );
    }
    return provider;
  }

  // Transcription Provider Management
  registerTranscriptionProvider(provider: TranscriptionProvider, isDefault = false): void {
    this.transcriptionProviders.set(provider.providerName.toLowerCase(), provider);
    if (isDefault || this.transcriptionProviders.size === 1) {
      this.defaultTranscriptionProvider = provider.providerName.toLowerCase();
    }
  }

  getTranscriptionProvider(name?: string): TranscriptionProvider {
    const key = (name || this.defaultTranscriptionProvider).toLowerCase();
    const provider =
      this.transcriptionProviders.get(key) ||
      this.transcriptionProviders.get(this.defaultTranscriptionProvider);
    if (!provider) {
      throw new Error(
        `TranscriptionProvider "${name || this.defaultTranscriptionProvider}" is not registered.`,
      );
    }
    return provider;
  }
}
