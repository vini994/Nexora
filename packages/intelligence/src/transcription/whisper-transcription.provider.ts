import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { TranscriptionResult } from '@nexora/contracts';
import { z } from 'zod';
import type { TranscriptionOptions, TranscriptionProvider } from './transcription.interface';

export const WHISPER_MODEL = 'whisper-1';

const reply = z.object({
  text: z.string().min(1).max(100000),
  language: z.string().min(1).max(32),
  duration: z.number().positive(),
  segments: z
    .array(
      z.object({
        start: z.number().nonnegative(),
        end: z.number().nonnegative(),
        text: z.string().max(20000),
      }),
    )
    .min(1)
    .max(3000),
});

export function getPcmDuration(bytes: Uint8Array, mimeType: string) {
  const wav = Buffer.from(bytes);
  const invalid = () => new Error('PRODUCTION_RECORDING_REQUIRES_PCM_WAV');
  if (
    mimeType !== 'audio/wav' ||
    wav.length <= 44 ||
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt32LE(4) + 8 !== wav.length ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.toString('ascii', 36, 40) !== 'data' ||
    wav.readUInt32LE(40) + 44 !== wav.length
  )
    throw invalid();
  const channels = wav.readUInt16LE(22);
  const rate = wav.readUInt32LE(24);
  const bits = wav.readUInt16LE(34);
  const block = (channels * bits) / 8;
  if (
    ![1, 2].includes(channels) ||
    ![8, 16, 24, 32].includes(bits) ||
    rate < 8000 ||
    rate > 48000 ||
    wav.readUInt16LE(32) !== block ||
    wav.readUInt32LE(28) !== rate * block ||
    (wav.length - 44) % block
  )
    throw invalid();
  const seconds = Math.ceil((wav.length - 44) / (rate * block));
  if (seconds > 1800) throw new Error('RECORDING_DURATION_LIMIT');
  return seconds;
}

@Injectable()
export class WhisperTranscriptionProvider implements TranscriptionProvider {
  readonly providerName = 'openai';

  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {}

  async transcribe(
    _reference: string,
    options?: TranscriptionOptions,
  ): Promise<TranscriptionResult> {
    const { audio } = options ?? {};
    if (!audio || !this.env.LLM_API_KEY) throw new Error('MEETING_PROVIDER_UNAVAILABLE');
    const duration = getPcmDuration(audio.bytes, audio.mimeType);
    const form = new FormData();
    form.set('model', WHISPER_MODEL);
    form.set('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    form.set(
      'file',
      new Blob([Uint8Array.from(audio.bytes)], { type: audio.mimeType }),
      'recording.wav',
    );
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${this.env.LLM_API_KEY}` },
      signal: AbortSignal.timeout(options?.timeoutMs ?? 60000),
      body: form,
    });
    if (!response.ok) throw new Error('TRANSCRIPTION_PROVIDER_FAILED');
    const data = reply.parse(await response.json());
    if (
      Math.ceil(data.duration) > duration + 1 ||
      data.segments.some(({ start, end }) => end < start || end > duration + 1)
    )
      throw new Error('INVALID_TRANSCRIPT_TIMESTAMPS');
    return {
      rawText: data.text,
      language: data.language,
      durationSeconds: Math.ceil(data.duration),
      wordCount: data.text.trim().split(/\s+/).length,
      segments: data.segments.map(({ start, end, text }, segmentIndex) => ({
        segmentIndex,
        startTime: start,
        endTime: end,
        text: text.trim(),
      })),
    };
  }
}
