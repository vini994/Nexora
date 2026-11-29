import { Injectable } from '@nestjs/common';
import type { Counter, Histogram } from '@opentelemetry/api';
import { TelemetryService } from '@nexora/observability';

@Injectable()
export class EventMetricsService {
  readonly processingLatency: Histogram;
  readonly consumerFailures: Counter;
  readonly retryCount: Counter;
  readonly consumerLag: Histogram;
  readonly deadLetterEvents: Counter;

  constructor(telemetry: TelemetryService) {
    this.processingLatency = telemetry.createHistogram(
      'nexora.event.processing_latency_ms',
      'Event processing latency from occurrence to handler completion in milliseconds',
    );
    this.consumerFailures = telemetry.createCounter(
      'nexora.event.consumer_failures_total',
      'Total number of event consumer execution failures',
    );
    this.retryCount = telemetry.createCounter(
      'nexora.event.retry_count_total',
      'Total number of event processing retries',
    );
    this.consumerLag = telemetry.createHistogram(
      'nexora.event.consumer_lag_ms',
      'Difference between event occurrence time and consumption start time in milliseconds',
    );
    this.deadLetterEvents = telemetry.createCounter(
      'nexora.event.dead_letter_events_total',
      'Total number of events routed to dead-letter storage/topic',
    );
  }

  recordLatency(durationMs: number, attributes?: Record<string, string | number>): void {
    this.processingLatency.record(durationMs, attributes);
  }

  recordLag(lagMs: number, attributes?: Record<string, string | number>): void {
    this.consumerLag.record(lagMs, attributes);
  }

  recordFailure(attributes?: Record<string, string | number>): void {
    this.consumerFailures.add(1, attributes);
  }

  recordRetry(attributes?: Record<string, string | number>): void {
    this.retryCount.add(1, attributes);
  }

  recordDeadLetter(attributes?: Record<string, string | number>): void {
    this.deadLetterEvents.add(1, attributes);
  }
}
