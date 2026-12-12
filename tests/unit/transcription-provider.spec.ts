import { validateEnv } from '../../packages/config/src';
import { DeterministicTranscriptionProvider } from '../../packages/intelligence/src/transcription/deterministic-transcription.provider';
import { WhisperTranscriptionProvider } from '../../packages/intelligence/src/transcription/whisper-transcription.provider';

describe('TranscriptionProvider Unit Tests', () => {
  describe('DeterministicTranscriptionProvider', () => {
    let provider: DeterministicTranscriptionProvider;

    beforeEach(() => {
      provider = new DeterministicTranscriptionProvider();
    });

    it('should transcribe audio and return multi-speaker diarization with timestamps', async () => {
      const result = await provider.transcribe('s3://nexora-dev/recordings/meeting-1.mp4', {
        language: 'en',
        diarization: true,
      });

      expect(result).toBeDefined();
      expect(result.language).toBe('en');
      expect(result.durationSeconds).toBeGreaterThan(0);
      expect(result.wordCount).toBeGreaterThan(0);
      expect(result.segments.length).toBeGreaterThan(1);

      // Verify speaker and timestamp information
      for (const segment of result.segments) {
        expect(segment.speaker).toBeDefined();
        expect(typeof segment.speaker).toBe('string');
        expect(segment.startTime).toBeGreaterThanOrEqual(0);
        expect(segment.endTime).toBeGreaterThan(segment.startTime);
        expect(segment.text.length).toBeGreaterThan(0);
        expect(segment.confidence).toBeGreaterThan(0.9);
      }
    });

    it('should handle simulated provider timeout', async () => {
      await expect(
        provider.transcribe('s3://nexora-dev/recordings/meeting-simulate-timeout.mp4', {
          timeoutMs: 50,
        }),
      ).rejects.toThrow(/timed out/i);
    });

    it('should handle simulated provider failure', async () => {
      await expect(
        provider.transcribe('s3://nexora-dev/recordings/meeting-simulate-failure.mp4'),
      ).rejects.toThrow(/remote service unavailable/i);
    });
  });

  describe('WhisperTranscriptionProvider', () => {
    it('fails closed without managed audio or credentials', async () => {
      const provider = new WhisperTranscriptionProvider(validateEnv({ NODE_ENV: 'test' }));
      await expect(provider.transcribe('https://example.test/recording.wav')).rejects.toThrow(
        'MEETING_PROVIDER_UNAVAILABLE',
      );
    });

    it('submits bounded managed PCM audio and returns timestamped segments', async () => {
      const wav = Buffer.alloc(16044);
      wav.write('RIFF');
      wav.writeUInt32LE(16036, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(8000, 24);
      wav.writeUInt32LE(16000, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(16000, 40);
      const provider = new WhisperTranscriptionProvider(
        validateEnv({ NODE_ENV: 'test', LLM_API_KEY: 'fixture' }),
      );
      const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            text: 'Prepare the checklist.',
            language: 'english',
            duration: 1,
            segments: [{ start: 0, end: 1, text: 'Prepare the checklist.' }],
          }),
        ),
      );
      try {
        await expect(
          provider.transcribe('managed recording', {
            audio: { bytes: Buffer.from('bad'), mimeType: 'audio/wav' },
          }),
        ).rejects.toThrow('PRODUCTION_RECORDING_REQUIRES_PCM_WAV');
        expect(fetchMock).not.toHaveBeenCalled();
        const transcript = await provider.transcribe('managed recording', {
          audio: { bytes: wav, mimeType: 'audio/wav' },
        });
        expect(transcript.segments[0]).toMatchObject({
          startTime: 0,
          endTime: 1,
          text: 'Prepare the checklist.',
        });
        expect(fetchMock).toHaveBeenCalledWith(
          'https://api.openai.com/v1/audio/transcriptions',
          expect.objectContaining({
            method: 'POST',
            redirect: 'error',
            body: expect.any(FormData),
          }),
        );
      } finally {
        fetchMock.mockRestore();
      }
    });
  });
});
