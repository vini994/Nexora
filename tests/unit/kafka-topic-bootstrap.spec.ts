import { createRequire } from 'node:module';
import { join } from 'node:path';
import { retryKafkaStartup } from '../../packages/events/src/kafka-event-bus';

const fromEvents = createRequire(join(process.cwd(), 'packages/events/package.json'));
const { KafkaJSError, KafkaJSNonRetriableError } = fromEvents('kafkajs') as {
  KafkaJSError: new (message: string) => Error;
  KafkaJSNonRetriableError: new (message: string) => Error;
};

describe('Kafka topic bootstrap', () => {
  it('retries temporary broker errors and stops when provisioning succeeds', async () => {
    const provision = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new KafkaJSError('Leader is unavailable'))
      .mockResolvedValue(undefined);
    const delay = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);
    await retryKafkaStartup(provision, delay);
    expect(provision).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledTimes(1);
  });

  it('does not retry a non-retriable error and bounds transient retries', async () => {
    const delay = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);
    const denied = new KafkaJSNonRetriableError('Topic authorization failed');
    const provision = jest.fn<Promise<void>, []>().mockRejectedValue(denied);
    await expect(retryKafkaStartup(provision, delay)).rejects.toBe(denied);
    expect(provision).toHaveBeenCalledTimes(1);
    expect(delay).not.toHaveBeenCalled();
    provision.mockClear().mockRejectedValue(new KafkaJSError('Broker not connected'));
    await expect(retryKafkaStartup(provision, delay)).rejects.toThrow('Broker not connected');
    expect(provision).toHaveBeenCalledTimes(4);
    expect(delay).toHaveBeenCalledTimes(3);
  });
});
