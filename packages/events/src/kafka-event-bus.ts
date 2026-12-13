import { Inject, Injectable, type OnModuleDestroy, Optional } from '@nestjs/common';
import { context, propagation, trace, SpanKind } from '@opentelemetry/api';
import {
  Kafka,
  KafkaJSAggregateError,
  KafkaJSError,
  KafkaJSNumberOfRetriesExceeded,
  logLevel,
  type Consumer,
  type Producer,
} from 'kafkajs';
import { APP_ENV_TOKEN, type AppEnv, parseKafkaBrokers } from '@nexora/config';
import { RequestContext } from '@nexora/common';
import type { DependencyCheck, DomainEventEnvelope, EventEnvelope } from '@nexora/contracts';
import { getDeadLetterTopic } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import type {
  DomainEventHandler,
  EventBus,
  EventEnvelopeHandler,
  EventSubscriptionHandle,
  EventSubscriptionOptions,
} from './event-bus.interface';
import { DeadLetterService } from './dead-letter.service';
import { EventMetricsService } from './event-metrics.service';
import { calculateBackoff, DEFAULT_RETRY_CONFIG, isPermanentError } from './retry-policy';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetriableStartupError(error: unknown): boolean {
  if (error instanceof KafkaJSAggregateError)
    return error.errors.length > 0 && error.errors.every(isRetriableStartupError);
  if (error instanceof KafkaJSNumberOfRetriesExceeded) return isRetriableStartupError(error.cause);
  return error instanceof KafkaJSError && error.retriable;
}

export async function retryKafkaStartup(
  provision: () => Promise<void>,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await provision();
    } catch (error) {
      if (attempt >= DEFAULT_RETRY_CONFIG.maxRetries || !isRetriableStartupError(error))
        throw error;
      await wait(calculateBackoff(attempt));
    }
  }
}

@Injectable()
export class KafkaEventBus implements EventBus, OnModuleDestroy {
  private readonly brokers: string[];
  private readonly defaultGroupId: string;
  private readonly kafka: Kafka | null;
  private producer: Producer | null = null;
  private connected = false;
  private readonly consumers = new Set<Consumer>();

  constructor(
    @Inject(APP_ENV_TOKEN) env: AppEnv,
    private readonly logger: StructuredLoggerService,
    @Optional() private readonly deadLetterService?: DeadLetterService,
    @Optional() private readonly metrics?: EventMetricsService,
  ) {
    this.brokers = parseKafkaBrokers(env.KAFKA_BROKERS);
    this.defaultGroupId = env.KAFKA_CONSUMER_GROUP;
    this.kafka =
      this.brokers.length > 0
        ? new Kafka({
            clientId: env.KAFKA_CLIENT_ID,
            brokers: this.brokers,
            connectionTimeout: 3000,
            requestTimeout: 5000,
            logLevel: env.NODE_ENV === 'test' ? logLevel.NOTHING : logLevel.ERROR,
            retry: {
              retries: 3,
              initialRetryTime: 100,
              maxRetryTime: 1000,
            },
          })
        : null;
  }

  async publish<TPayload>(topic: string, event: DomainEventEnvelope<TPayload>): Promise<void> {
    if (!this.kafka) {
      this.logger.debug(
        `KAFKA_BROKERS not configured; skipping publish to ${topic} (${event.metadata.eventType})`,
        KafkaEventBus.name,
      );
      return;
    }

    const traceCarrier: Record<string, string> = {};
    propagation.inject(context.active(), traceCarrier);

    const producer = await this.getConnectedProducer();
    await producer.send({
      topic,
      messages: [
        {
          key: event.metadata.tenantId ?? event.metadata.eventId,
          value: JSON.stringify(event),
          headers: {
            eventType: event.metadata.eventType,
            eventId: event.metadata.eventId,
            ...(event.metadata.correlationId
              ? { correlationId: event.metadata.correlationId }
              : {}),
            ...traceCarrier,
          },
        },
      ],
    });
  }

  async publishEnvelope<TPayload>(topic: string, envelope: EventEnvelope<TPayload>): Promise<void> {
    if (!this.kafka) {
      throw new Error('Kafka is not configured');
    }

    const traceCarrier: Record<string, string> = {};
    propagation.inject(context.active(), traceCarrier);

    const ctx = RequestContext.get();
    const correlationId = envelope.correlationId ?? ctx?.correlationId ?? ctx?.requestId;
    const causationId = envelope.causationId ?? ctx?.causationId;
    const requestId = ctx?.requestId;

    const producer = await this.getConnectedProducer();
    await producer.send({
      topic,
      messages: [
        {
          key: envelope.tenantId || envelope.aggregateId || envelope.eventId,
          value: JSON.stringify(envelope),
          headers: {
            eventType: envelope.eventType,
            eventId: envelope.eventId,
            version: String(envelope.version),
            tenantId: envelope.tenantId,
            aggregateType: envelope.aggregateType,
            aggregateId: envelope.aggregateId,
            occurredAt: envelope.occurredAt,
            ...(correlationId ? { correlationId } : {}),
            ...(causationId ? { causationId } : {}),
            ...(requestId ? { requestId } : {}),
            ...traceCarrier,
          },
        },
      ],
    });
  }

  async subscribe<TPayload = unknown>(
    options: EventSubscriptionOptions,
    handler: DomainEventHandler<TPayload>,
  ): Promise<EventSubscriptionHandle> {
    if (!this.kafka) {
      this.logger.warn(
        `KAFKA_BROKERS not configured; skipping subscribe to ${options.topic}`,
        KafkaEventBus.name,
      );
      return { stop: async () => undefined };
    }

    const groupId = options.groupId ?? this.defaultGroupId;
    await this.ensureTopic(options.topic);
    const consumer = this.kafka.consumer({ groupId });
    await this.startConsumer(consumer, options);
    this.consumers.add(consumer);

    const tracer = trace.getTracer('nexora-kafka');

    await consumer.run({
      eachMessage: async ({ message }) => {
        if (!message.value) return;

        const headerCarrier = this.extractHeaders(message.headers);
        const parentCtx = propagation.extract(context.active(), headerCarrier);

        await context.with(parentCtx, async () => {
          const span = tracer.startSpan(`kafka.consume ${options.topic}`, {
            kind: SpanKind.CONSUMER,
          });
          try {
            const parsed = JSON.parse(
              message.value!.toString('utf8'),
            ) as DomainEventEnvelope<TPayload>;
            await handler(parsed);
          } catch (error) {
            span.recordException(error instanceof Error ? error : new Error(String(error)));
            this.logger.error(
              `Failed processing Kafka message on ${options.topic}: ${error instanceof Error ? error.message : 'unknown error'}`,
              error instanceof Error ? error.stack : undefined,
              KafkaEventBus.name,
            );
            throw error;
          } finally {
            span.end();
          }
        });
      },
    });

    return {
      stop: async () => {
        this.consumers.delete(consumer);
        await consumer.disconnect().catch(() => undefined);
      },
    };
  }

  async subscribeEnvelope<TPayload = unknown>(
    options: EventSubscriptionOptions,
    handler: EventEnvelopeHandler<TPayload>,
  ): Promise<EventSubscriptionHandle> {
    if (!this.kafka) {
      this.logger.warn(
        `KAFKA_BROKERS not configured; skipping subscribeEnvelope to ${options.topic}`,
        KafkaEventBus.name,
      );
      return { stop: async () => undefined };
    }

    const groupId = options.groupId ?? this.defaultGroupId;
    const maxRetries = options.maxRetries ?? 3;
    const enableDeadLetter = options.enableDeadLetter ?? true;

    await this.ensureTopic(options.topic);
    if (enableDeadLetter) {
      await this.ensureTopic(getDeadLetterTopic(options.topic));
    }

    const consumer = this.kafka.consumer({ groupId });
    await this.startConsumer(consumer, options);
    this.consumers.add(consumer);

    const tracer = trace.getTracer('nexora-kafka');

    await consumer.run({
      eachMessage: async ({ message }) => {
        if (!message.value) return;

        const headerCarrier = this.extractHeaders(message.headers);
        const parentCtx = propagation.extract(context.active(), headerCarrier);

        await context.with(parentCtx, async () => {
          const span = tracer.startSpan(`kafka.consumeEnvelope ${options.topic}`, {
            kind: SpanKind.CONSUMER,
          });

          let envelope: EventEnvelope<TPayload>;
          try {
            envelope = JSON.parse(message.value!.toString('utf8')) as EventEnvelope<TPayload>;
          } catch (jsonErr) {
            this.logger.error(
              `Malformed JSON received on ${options.topic}: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`,
              undefined,
              KafkaEventBus.name,
            );
            span.recordException(jsonErr instanceof Error ? jsonErr : new Error(String(jsonErr)));
            span.end();
            return;
          }

          // Observability: record consumer lag
          const occurredTime = new Date(envelope.occurredAt).getTime();
          if (!isNaN(occurredTime)) {
            const lagMs = Math.max(0, Date.now() - occurredTime);
            this.metrics?.recordLag(lagMs, { topic: options.topic, eventType: envelope.eventType });
          }

          const correlationId =
            headerCarrier.correlationId ?? envelope.correlationId ?? headerCarrier.requestId;
          const causationId = headerCarrier.causationId ?? envelope.causationId;
          const requestId = headerCarrier.requestId ?? correlationId ?? envelope.eventId;
          const traceId = span.spanContext().traceId;

          const startTime = performance.now();

          await RequestContext.run(
            {
              requestId,
              correlationId,
              causationId,
              traceId,
              tenantId: envelope.tenantId,
            },
            async () => {
              let attempt = 0;
              while (attempt <= maxRetries) {
                try {
                  await handler(envelope);
                  const durationMs = Math.round(performance.now() - startTime);
                  this.metrics?.recordLatency(durationMs, {
                    topic: options.topic,
                    eventType: envelope.eventType,
                  });
                  break;
                } catch (handlerErr) {
                  const error =
                    handlerErr instanceof Error ? handlerErr : new Error(String(handlerErr));
                  const isFatal = isPermanentError(error) || attempt >= maxRetries;

                  if (isFatal) {
                    this.logger.error(
                      `Processing failed for event ${envelope.eventId} on ${options.topic} after attempt ${attempt + 1}: ${error.message}`,
                      error.stack,
                      KafkaEventBus.name,
                    );
                    this.metrics?.recordFailure({
                      topic: options.topic,
                      eventType: envelope.eventType,
                    });

                    if (enableDeadLetter && this.deadLetterService) {
                      await this.deadLetterService.recordDeadLetter({
                        topic: options.topic,
                        consumerGroup: groupId,
                        envelope,
                        error,
                        retryCount: attempt,
                      });

                      const dlqTopic = getDeadLetterTopic(options.topic);
                      await this.publishEnvelope(dlqTopic, {
                        ...envelope,
                        payload: {
                          originalPayload: envelope.payload,
                          deadLetterMetadata: {
                            originalTopic: options.topic,
                            consumerGroup: groupId,
                            errorMessage: error.message,
                            failedAt: new Date().toISOString(),
                            retryCount: attempt,
                          },
                        } as unknown as TPayload,
                      }).catch((dlqErr) => {
                        this.logger.error(
                          `Failed sending to DLQ topic ${dlqTopic}: ${dlqErr instanceof Error ? dlqErr.message : String(dlqErr)}`,
                          dlqErr instanceof Error ? dlqErr.stack : undefined,
                          KafkaEventBus.name,
                        );
                      });
                    }

                    span.recordException(error);
                    break;
                  } else {
                    attempt++;
                    this.metrics?.recordRetry({
                      topic: options.topic,
                      eventType: envelope.eventType,
                    });
                    const backoffMs = calculateBackoff(attempt);
                    this.logger.warn(
                      `Retrying event ${envelope.eventId} on ${options.topic} (attempt ${attempt}/${maxRetries}) after ${Math.round(backoffMs)}ms: ${error.message}`,
                      KafkaEventBus.name,
                    );
                    await sleep(backoffMs);
                  }
                }
              }
            },
          );

          span.end();
        });
      },
    });

    return {
      stop: async () => {
        this.consumers.delete(consumer);
        await consumer.disconnect().catch(() => undefined);
      },
    };
  }

  async checkHealth(): Promise<DependencyCheck> {
    if (!this.kafka) {
      return {
        status: 'skipped',
        message: 'KAFKA_BROKERS not configured',
      };
    }

    const start = performance.now();
    const admin = this.kafka.admin();
    try {
      await admin.connect();
      await admin.listTopics();
      return {
        status: 'up',
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Math.round(performance.now() - start),
        message: error instanceof Error ? error.message : 'Kafka health check failed',
      };
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const consumer of this.consumers) {
      await consumer.disconnect().catch(() => undefined);
    }
    this.consumers.clear();

    if (this.producer && this.connected) {
      await this.producer.disconnect().catch(() => undefined);
      this.connected = false;
      this.logger.log('Kafka producer disconnected', KafkaEventBus.name);
    }
  }

  private extractHeaders(headers: Record<string, unknown> | undefined): Record<string, string> {
    const carrier: Record<string, string> = {};
    if (!headers) return carrier;

    for (const [k, v] of Object.entries(headers)) {
      if (typeof v === 'string') {
        carrier[k] = v;
      } else if (Buffer.isBuffer(v)) {
        carrier[k] = v.toString('utf8');
      }
    }
    return carrier;
  }

  private async startConsumer(consumer: Consumer, options: EventSubscriptionOptions) {
    await retryKafkaStartup(async () => {
      try {
        await consumer.connect();
        await consumer.subscribe({
          topic: options.topic,
          fromBeginning: options.fromBeginning ?? false,
        });
      } catch (error) {
        await consumer.disconnect().catch(() => undefined);
        throw error;
      }
    });
  }

  private async ensureTopic(topic: string): Promise<void> {
    const kafka = this.kafka;
    if (!kafka) return;
    await retryKafkaStartup(async () => {
      const admin = kafka.admin();
      try {
        await admin.connect();
        await admin.createTopics({
          waitForLeaders: true,
          topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
        });
      } finally {
        await admin.disconnect().catch(() => undefined);
      }
    });
  }

  private async getConnectedProducer(): Promise<Producer> {
    if (!this.kafka) {
      throw new Error('Kafka is not configured');
    }
    if (!this.producer) {
      this.producer = this.kafka.producer({
        idempotent: true,
        maxInFlightRequests: 1,
      });
    }
    if (!this.connected) {
      await this.producer.connect();
      this.connected = true;
    }
    return this.producer;
  }
}
