import { createConnection } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';

const pdf = Buffer.from('%PDF-');
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Buffer.from([255, 216, 255]);
const zip = Buffer.from([80, 75, 3, 4]);
const binarySignatures: Record<string, Buffer> = {
  'application/pdf': pdf,
  'image/png': png,
  'image/jpeg': jpeg,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': zip,
};

@Injectable()
export class DocumentScanService {
  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {}

  async inspect(content: Buffer, mimeType: string) {
    const binary = binarySignatures[mimeType];
    if (binary && !binary.equals(content.subarray(0, binary.length)))
      throw new Error('FILE_TYPE_MISMATCH');
    if (!binary) {
      if (!['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(mimeType))
        throw new Error('UNSUPPORTED_FILE_TYPE');
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(content);
        if (text.includes('\0')) throw new Error();
      } catch {
        throw new Error('INVALID_TEXT_ENCODING');
      }
    }
    await this.inspectMalware(content);
  }

  async inspectRecording(content: Buffer, mimeType: string) {
    const prefix = content.toString('ascii', 0, 12);
    const valid =
      mimeType === 'audio/wav'
        ? prefix.startsWith('RIFF') && prefix.endsWith('WAVE')
        : mimeType === 'audio/mpeg'
          ? prefix.startsWith('ID3') ||
            (content.length > 2 && content[0] === 0xff && (content[1]! & 0xe0) === 0xe0)
          : mimeType === 'audio/mp4'
            ? prefix.slice(4, 8) === 'ftyp'
            : mimeType === 'audio/ogg'
              ? prefix.startsWith('OggS')
              : mimeType === 'audio/webm' &&
                content.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    if (!valid) throw new Error('RECORDING_TYPE_MISMATCH');
    await this.inspectMalware(content);
  }

  private async inspectMalware(content: Buffer) {
    if (!this.env.MALWARE_SCANNER_HOST) {
      if (['development', 'test'].includes(this.env.NODE_ENV)) return;
      throw new Error('MALWARE_SCAN_UNAVAILABLE');
    }
    await this.scan(content, this.env.MALWARE_SCANNER_HOST);
  }

  private scan(content: Buffer, host: string) {
    return new Promise<void>((resolve, reject) => {
      const socket = createConnection({ host, port: this.env.MALWARE_SCANNER_PORT });
      const timer = setTimeout(() => socket.destroy(new Error('MALWARE_SCAN_UNAVAILABLE')), 12000);
      let reply = '';
      socket.on('error', () => reject(new Error('MALWARE_SCAN_UNAVAILABLE')));
      socket.on('close', () => {
        clearTimeout(timer);
        reject(new Error('MALWARE_SCAN_UNAVAILABLE'));
      });
      socket.on('data', (data: Buffer) => {
        reply += data.toString('utf8');
        if (reply.length > 1024) socket.destroy(new Error('MALWARE_SCAN_UNAVAILABLE'));
        if (!reply.includes('\0')) return;
        if (reply === 'stream: OK\0') resolve();
        else
          reject(
            new Error(reply.endsWith(' FOUND\0') ? 'MALWARE_DETECTED' : 'MALWARE_SCAN_UNAVAILABLE'),
          );
        socket.destroy();
      });
      socket.once('connect', () => {
        socket.write('zINSTREAM\0');
        const size = Buffer.alloc(4);
        size.writeUInt32BE(content.length);
        socket.write(size);
        socket.write(content);
        socket.write(Buffer.alloc(4));
      });
    });
  }
}
