import type { TranscriptionResult } from '@nexora/contracts';

export const TRANSCRIPTION_PROVIDER_TOKEN = Symbol('TRANSCRIPTION_PROVIDER_TOKEN');

export interface TranscriptionOptions {
  language?: string;
  audio?: { bytes: Uint8Array; mimeType: string };
  diarization?: boolean;
  timeoutMs?: number;
}

export interface TranscriptionProvider {
  readonly providerName: string;
  transcribe(recordingUrl: string, options?: TranscriptionOptions): Promise<TranscriptionResult>;
}
