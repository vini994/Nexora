import {
  type DynamicModule,
  Inject,
  Module,
  type OnModuleInit,
  type Provider,
} from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { ObservabilityModule } from '@nexora/observability';
import { TRANSCRIPTION_PROVIDER_TOKEN } from './transcription/transcription.interface';
import { DeterministicTranscriptionProvider } from './transcription/deterministic-transcription.provider';
import { WhisperTranscriptionProvider } from './transcription/whisper-transcription.provider';
import { MEETING_INTELLIGENCE_PROVIDER_TOKEN } from './extraction/intelligence.interface';
import { DeterministicMeetingIntelligenceProvider } from './extraction/deterministic-intelligence.provider';
import { OpenAiMeetingIntelligenceProvider } from './extraction/openai-intelligence.provider';
import { LLM_PROVIDER_TOKEN } from './providers/llm.interface';
import { DeterministicLLMProvider } from './providers/deterministic-llm.provider';
import { OpenAILLMProvider } from './providers/openai-llm.provider';
import { RERANKER_PROVIDER_TOKEN } from './providers/reranker.interface';
import { PassthroughRerankerProvider } from './providers/passthrough-reranker.provider';
import { AiProviderRegistry } from './providers/ai-provider.registry';

export interface IntelligenceModuleOptions {
  transcriptionProvider?: Provider;
  intelligenceProvider?: Provider;
  llmProvider?: Provider;
  rerankerProvider?: Provider;
}

@Module({
  imports: [ObservabilityModule],
  providers: [
    AiProviderRegistry,
    DeterministicTranscriptionProvider,
    WhisperTranscriptionProvider,
    DeterministicMeetingIntelligenceProvider,
    OpenAiMeetingIntelligenceProvider,
    DeterministicLLMProvider,
    OpenAILLMProvider,
    PassthroughRerankerProvider,
    {
      provide: TRANSCRIPTION_PROVIDER_TOKEN,
      useClass: DeterministicTranscriptionProvider,
    },
    {
      provide: MEETING_INTELLIGENCE_PROVIDER_TOKEN,
      useClass: DeterministicMeetingIntelligenceProvider,
    },
    {
      provide: LLM_PROVIDER_TOKEN,
      inject: [APP_ENV_TOKEN, DeterministicLLMProvider, OpenAILLMProvider],
      useFactory: (env: AppEnv, local: DeterministicLLMProvider, openai: OpenAILLMProvider) =>
        env.NODE_ENV === 'test' || (env.NODE_ENV === 'development' && env.LLM_PROVIDER === 'local')
          ? local
          : openai,
    },
    {
      provide: RERANKER_PROVIDER_TOKEN,
      useClass: PassthroughRerankerProvider,
    },
  ],
  exports: [
    AiProviderRegistry,
    TRANSCRIPTION_PROVIDER_TOKEN,
    MEETING_INTELLIGENCE_PROVIDER_TOKEN,
    LLM_PROVIDER_TOKEN,
    RERANKER_PROVIDER_TOKEN,
    DeterministicTranscriptionProvider,
    WhisperTranscriptionProvider,
    DeterministicMeetingIntelligenceProvider,
    OpenAiMeetingIntelligenceProvider,
    DeterministicLLMProvider,
    OpenAILLMProvider,
    PassthroughRerankerProvider,
  ],
})
export class IntelligenceModule implements OnModuleInit {
  constructor(
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    private readonly registry: AiProviderRegistry,
    private readonly deterministicLlm: DeterministicLLMProvider,
    private readonly openAiLlm: OpenAILLMProvider,
    private readonly passthroughReranker: PassthroughRerankerProvider,
    private readonly deterministicTrans: DeterministicTranscriptionProvider,
    private readonly whisperTrans: WhisperTranscriptionProvider,
  ) {}

  onModuleInit(): void {
    // Register LLM Providers
    this.registry.registerLLMProvider(this.deterministicLlm, true);
    this.registry.registerLLMProvider(
      this.openAiLlm,
      this.env.NODE_ENV !== 'test' &&
        (this.env.NODE_ENV !== 'development' || this.env.LLM_PROVIDER === 'openai'),
    );

    // Register Rerankers
    this.registry.registerRerankerProvider(this.passthroughReranker, true);

    // Register Transcriptions
    this.registry.registerTranscriptionProvider(this.deterministicTrans, true);
    this.registry.registerTranscriptionProvider(this.whisperTrans);
  }

  static register(options?: IntelligenceModuleOptions): DynamicModule {
    const providers: Provider[] = [
      AiProviderRegistry,
      DeterministicTranscriptionProvider,
      WhisperTranscriptionProvider,
      DeterministicMeetingIntelligenceProvider,
      OpenAiMeetingIntelligenceProvider,
      DeterministicLLMProvider,
      OpenAILLMProvider,
      PassthroughRerankerProvider,
      options?.transcriptionProvider ?? {
        provide: TRANSCRIPTION_PROVIDER_TOKEN,
        useClass: DeterministicTranscriptionProvider,
      },
      options?.intelligenceProvider ?? {
        provide: MEETING_INTELLIGENCE_PROVIDER_TOKEN,
        useClass: DeterministicMeetingIntelligenceProvider,
      },
      options?.llmProvider ?? {
        provide: LLM_PROVIDER_TOKEN,
        inject: [APP_ENV_TOKEN, DeterministicLLMProvider, OpenAILLMProvider],
        useFactory: (env: AppEnv, local: DeterministicLLMProvider, openai: OpenAILLMProvider) =>
          env.NODE_ENV === 'test' ||
          (env.NODE_ENV === 'development' && env.LLM_PROVIDER === 'local')
            ? local
            : openai,
      },
      options?.rerankerProvider ?? {
        provide: RERANKER_PROVIDER_TOKEN,
        useClass: PassthroughRerankerProvider,
      },
    ];

    return {
      module: IntelligenceModule,
      imports: [ObservabilityModule],
      providers,
      exports: providers,
    };
  }
}
