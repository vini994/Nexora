import { randomUUID } from 'node:crypto';
import { RequestContext } from '@nexora/common';
import type { DependencyCheck, DomainEventEnvelope, EventEnvelope } from '@nexora/contracts';

export const EVENT_BUS_TOKEN = Symbol('EVENT_BUS_TOKEN');

export interface EventSubscriptionOptions {
  topic: string;
  groupId?: string;
  fromBeginning?: boolean;
  maxRetries?: number;
  enableDeadLetter?: boolean;
}

export type DomainEventHandler<TPayload = unknown> = (
  event: DomainEventEnvelope<TPayload>,
) => Promise<void> | void;

export type EventEnvelopeHandler<TPayload = unknown> = (
  envelope: EventEnvelope<TPayload>,
) => Promise<void> | void;

export interface EventSubscriptionHandle {
  stop(): Promise<void>;
}

export interface EventBus {
  publish<TPayload>(topic: string, event: DomainEventEnvelope<TPayload>): Promise<void>;
  publishEnvelope<TPayload>(topic: string, envelope: EventEnvelope<TPayload>): Promise<void>;
  subscribe<TPayload = unknown>(
    options: EventSubscriptionOptions,
    handler: DomainEventHandler<TPayload>,
  ): Promise<EventSubscriptionHandle>;
  subscribeEnvelope<TPayload = unknown>(
    options: EventSubscriptionOptions,
    handler: EventEnvelopeHandler<TPayload>,
  ): Promise<EventSubscriptionHandle>;
  checkHealth(): Promise<DependencyCheck>;
}

export interface CreateDomainEventInput<TPayload> {
  eventType: string;
  producer: string;
  payload: TPayload;
  tenantId?: string;
  eventVersion?: number;
  correlationId?: string;
  causationId?: string;
}

export function createDomainEvent<TPayload>(
  input: CreateDomainEventInput<TPayload>,
): DomainEventEnvelope<TPayload> {
  const ctx = RequestContext.get();
  return {
    metadata: {
      eventId: randomUUID(),
      eventType: input.eventType,
      eventVersion: input.eventVersion ?? 1,
      occurredAt: new Date().toISOString(),
      producer: input.producer,
      tenantId: input.tenantId ?? ctx?.tenantId,
      correlationId: input.correlationId ?? ctx?.correlationId ?? ctx?.requestId,
      causationId: input.causationId ?? ctx?.causationId,
    },
    payload: input.payload,
  };
}

export interface CreateEventEnvelopeInput<TPayload> {
  eventId?: string;
  eventType: string;
  version?: number;
  tenantId?: string;
  aggregateType: string;
  aggregateId: string;
  payload: TPayload;
  occurredAt?: Date | string;
  correlationId?: string;
  causationId?: string;
}

export function createEventEnvelope<TPayload>(
  input: CreateEventEnvelopeInput<TPayload>,
): EventEnvelope<TPayload> {
  const ctx = RequestContext.get();
  const occurredAt =
    input.occurredAt instanceof Date
      ? input.occurredAt.toISOString()
      : typeof input.occurredAt === 'string'
        ? input.occurredAt
        : new Date().toISOString();

  return {
    eventId: input.eventId ?? randomUUID(),
    eventType: input.eventType,
    version: input.version ?? 1,
    tenantId: input.tenantId ?? ctx?.tenantId ?? 'system',
    aggregateType: input.aggregateType.toUpperCase(),
    aggregateId: input.aggregateId,
    occurredAt,
    correlationId: input.correlationId ?? ctx?.correlationId ?? ctx?.requestId,
    causationId: input.causationId ?? ctx?.causationId,
    payload: input.payload,
  };
}
