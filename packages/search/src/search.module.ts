import { Global, Module } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { AiMeterService, DatabaseModule } from '@nexora/database';
import { ObservabilityModule } from '@nexora/observability';
import { EMBEDDING_PROVIDER_TOKEN, type EmbeddingProvider } from './embedding/embedding.interface';
import { DeterministicEmbeddingProvider } from './embedding/deterministic-embedding.provider';
import { OpenAIEmbeddingProvider } from './embedding/openai-embedding.provider';
import { RERANK_PROVIDER_TOKEN } from './rerank/rerank.interface';
import { PassthroughRerankProvider } from './rerank/passthrough-rerank.provider';
import { SEARCH_PROVIDER_TOKEN } from './search.interface';
import { PostgresSearchProvider } from './providers/postgres-search.provider';

@Global()
@Module({
  imports: [DatabaseModule, ObservabilityModule],
  providers: [
    {
      provide: DeterministicEmbeddingProvider,
      inject: [APP_ENV_TOKEN],
      useFactory: (env: AppEnv) =>
        new DeterministicEmbeddingProvider(env.EMBEDDING_DIMENSIONS ?? 1536),
    },
    {
      provide: OpenAIEmbeddingProvider,
      inject: [APP_ENV_TOKEN, AiMeterService],
      useFactory: (env: AppEnv, meter: AiMeterService) =>
        new OpenAIEmbeddingProvider(
          {
            apiKey: env.EMBEDDING_API_KEY,
            model: env.EMBEDDING_MODEL,
            dimensions: env.EMBEDDING_DIMENSIONS,
          },
          meter,
        ),
    },
    {
      provide: EMBEDDING_PROVIDER_TOKEN,
      inject: [APP_ENV_TOKEN, DeterministicEmbeddingProvider, OpenAIEmbeddingProvider],
      useFactory: (
        env: AppEnv,
        deterministic: DeterministicEmbeddingProvider,
        openai: OpenAIEmbeddingProvider,
      ): EmbeddingProvider => {
        return env.EMBEDDING_PROVIDER === 'openai' ? openai : deterministic;
      },
    },
    PassthroughRerankProvider,
    {
      provide: RERANK_PROVIDER_TOKEN,
      useExisting: PassthroughRerankProvider,
    },
    PostgresSearchProvider,
    {
      provide: SEARCH_PROVIDER_TOKEN,
      useExisting: PostgresSearchProvider,
    },
  ],
  exports: [
    SEARCH_PROVIDER_TOKEN,
    EMBEDDING_PROVIDER_TOKEN,
    RERANK_PROVIDER_TOKEN,
    DeterministicEmbeddingProvider,
    OpenAIEmbeddingProvider,
    PassthroughRerankProvider,
    PostgresSearchProvider,
  ],
})
export class SearchModule {}
