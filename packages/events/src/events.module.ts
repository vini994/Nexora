import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { ObservabilityModule } from '@nexora/observability';
import { EVENT_BUS_TOKEN } from './event-bus.interface';
import { KafkaEventBus } from './kafka-event-bus';
import { EventMetricsService } from './event-metrics.service';
import { DeadLetterService } from './dead-letter.service';
import { IdempotencyService } from './idempotency.service';
import { OutboxRelayService } from './outbox-relay.service';

@Global()
@Module({
  imports: [DatabaseModule, ObservabilityModule],
  providers: [
    EventMetricsService,
    DeadLetterService,
    IdempotencyService,
    OutboxRelayService,
    KafkaEventBus,
    {
      provide: EVENT_BUS_TOKEN,
      useExisting: KafkaEventBus,
    },
  ],
  exports: [
    EVENT_BUS_TOKEN,
    KafkaEventBus,
    EventMetricsService,
    DeadLetterService,
    IdempotencyService,
    OutboxRelayService,
  ],
})
export class EventsModule {}
