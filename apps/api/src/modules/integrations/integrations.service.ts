import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import {
  INTEGRATION_EVENT_TYPES,
  type IntegrationProviderType,
  type IntegrationStatusType,
} from '@nexora/contracts';
import { Prisma, PrismaService } from '@nexora/database';
import {
  IntegrationCryptoService,
  IntegrationProviderRegistry,
  OAuthStateService,
} from '@nexora/integrations';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import type {
  AuthorizeQueryDto,
  IntegrationResponseDto,
  OAuthCallbackBodyDto,
  SyncIntegrationBodyDto,
} from './integrations.dto';

interface SyncedCalendarEventPayload {
  externalId: string;
  title: string;
  description?: string;
  location?: string;
  startTime: string;
  endTime: string;
  status?: string;
  attendees?: unknown[];
  metadata?: Record<string, unknown>;
}

@Injectable()
export class IntegrationsService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-api-integrations',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly providerRegistry: IntegrationProviderRegistry,
    private readonly cryptoService: IntegrationCryptoService,
    private readonly oauthStateService: OAuthStateService,
  ) {}

  async list(tenant: TenantContext): Promise<IntegrationResponseDto[]> {
    const records = await this.prisma.integration.findMany({
      where: { tenantId: tenant.tenantId },
      orderBy: { createdAt: 'desc' },
    });

    return records.map((r) => this.toResponseDto(r));
  }

  async getById(tenant: TenantContext, id: string): Promise<IntegrationResponseDto> {
    const record = await this.prisma.integration.findFirst({
      where: { id, tenantId: tenant.tenantId },
    });

    if (!record) {
      throw new NotFoundException(`Integration with ID ${id} not found`);
    }

    return this.toResponseDto(record);
  }

  async getAuthorizationUrl(
    tenant: TenantContext,
    provider: IntegrationProviderType,
    query: AuthorizeQueryDto,
  ): Promise<{ authorizationUrl: string; state: string }> {
    const prov = this.providerRegistry.getProvider(provider);
    const { url, state } = await prov.getAuthorizationUrl(tenant.tenantId, query.redirectUri);
    return { authorizationUrl: url, state };
  }

  async handleOAuthCallback(
    actor: ActorContext,
    tenant: TenantContext,
    provider: IntegrationProviderType,
    body: OAuthCallbackBodyDto,
  ): Promise<IntegrationResponseDto> {
    // 1. Cryptographic state validation (verifies signature, expiry, tenantId, and provider)
    try {
      this.oauthStateService.validateState(body.state, tenant.tenantId, provider);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`OAuth state validation rejected for tenant ${tenant.tenantId}: ${message}`);
      throw new BadRequestException(`OAuth state validation failed: ${message}`);
    }

    // 2. Exchange code for credentials
    const prov = this.providerRegistry.getProvider(provider);
    const exchange = await prov.exchangeOAuthCode(body.code, body.redirectUri, tenant.tenantId);

    // 3. Encrypt credentials at rest (AES-256-GCM with tenant-bound AAD)
    const encryptedCredentials = this.cryptoService.encrypt(exchange.credentials, tenant.tenantId);

    // 4. Upsert integration record within transaction
    const integration = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.integration.findFirst({
        where: {
          tenantId: tenant.tenantId,
          provider,
          externalAccountId: exchange.externalAccountId,
        },
      });

      const metadataJson = (exchange.metadata ?? {}) as Prisma.InputJsonValue;
      let saved;
      if (existing) {
        saved = await tx.integration.update({
          where: { id: existing.id },
          data: {
            status: 'CONNECTED',
            encryptedCredentials,
            metadata: metadataJson,
          },
        });
      } else {
        saved = await tx.integration.create({
          data: {
            tenantId: tenant.tenantId,
            provider,
            status: 'CONNECTED',
            externalAccountId: exchange.externalAccountId,
            encryptedCredentials,
            metadata: metadataJson,
          },
        });
      }

      // 5. Emit transactional outbox event
      const eventId = randomUUID();
      await tx.outboxEvent.create({
        data: {
          eventId,
          tenantId: tenant.tenantId,
          eventType: INTEGRATION_EVENT_TYPES.INTEGRATION_STATUS_CHANGED,
          aggregateType: 'INTEGRATION',
          aggregateId: saved.id,
          occurredAt: new Date(),
          payload: {
            integrationId: saved.id,
            provider: saved.provider,
            status: saved.status,
            externalAccountId: saved.externalAccountId,
            connectedAt: new Date().toISOString(),
          },
        },
      });

      // 6. Record searchable integration activity
      await tx.activity.create({
        data: {
          tenantId: tenant.tenantId,
          actorType: 'INTEGRATION',
          actorId: saved.id,
          action: 'integration.connected',
          entityType: 'integration',
          entityId: saved.id,
          metadata: {
            provider: saved.provider,
            externalAccountId: saved.externalAccountId,
            initiatedBy: actor.userId,
          },
        },
      });

      // 7. Append-only Audit Log
      await tx.auditLog.create({
        data: {
          tenantId: tenant.tenantId,
          actorUserId: actor.userId,
          action: 'integration.connected',
          targetType: 'Integration',
          targetId: saved.id,
          metadata: {
            provider: saved.provider,
            externalAccountId: saved.externalAccountId,
          },
        },
      });

      return saved;
    });

    return this.toResponseDto(integration);
  }

  async handleWebhook(
    provider: IntegrationProviderType,
    headers: Record<string, string | string[] | undefined>,
    rawBody: string | Buffer,
    body: unknown,
  ): Promise<{ status: string; deliveryId?: string; eventsProcessed?: number }> {
    const prov = this.providerRegistry.getProvider(provider);

    // 1. Signature Verification
    const isValid = prov.verifyWebhookSignature(headers, rawBody);
    if (!isValid) {
      this.logger.warn(`Webhook signature verification failed for provider ${provider}`);
      throw new UnauthorizedException(`Invalid webhook signature for ${provider}`);
    }

    // 2. Extract Delivery Identifier
    const deliveryId = this.extractDeliveryId(provider, headers, rawBody);

    // 3. Idempotency & Replay Prevention check
    const payloadHash = createHash('sha256')
      .update(typeof rawBody === 'string' ? rawBody : rawBody)
      .digest('hex');

    const redisKey = `webhook:delivery:${provider}:${deliveryId}`;
    if (this.redis.isReady()) {
      const isSet = await this.redis.getClient().set(redisKey, '1', 'EX', 86400 * 7, 'NX');
      if (!isSet) {
        this.logger.log(`Duplicate webhook delivery detected (Redis): ${provider} [${deliveryId}]`);
        return { status: 'duplicate_ignored', deliveryId, eventsProcessed: 0 };
      }
    }

    const existingDelivery = await this.prisma.integrationWebhookDelivery.findUnique({
      where: {
        provider_deliveryId: {
          provider,
          deliveryId,
        },
      },
    });

    if (existingDelivery) {
      this.logger.log(`Duplicate webhook delivery detected (DB): ${provider} [${deliveryId}]`);
      return { status: 'duplicate_ignored', deliveryId, eventsProcessed: 0 };
    }

    // 4. Find matching integration record for tenant context
    const eventType = this.extractEventType(provider, headers, body);
    const integration = await this.findIntegrationForWebhook(provider, body);

    if (!integration) {
      this.logger.warn(
        `Received webhook for ${provider} [${deliveryId}] but no active integration found`,
      );
      // Persist delivery record for audit even if unmapped
      await this.prisma.integrationWebhookDelivery.create({
        data: {
          tenantId: '00000000-0000-0000-0000-000000000000',
          provider,
          deliveryId,
          eventType,
          payloadHash,
          status: 'UNMAPPED_INTEGRATION',
          receivedAt: new Date(),
        },
      });
      return { status: 'unmapped_integration', deliveryId, eventsProcessed: 0 };
    }

    // 5. Normalize webhook payload into canonical internal events
    const normalizedEvents = await prov.normalizeWebhookEvent(
      eventType,
      body,
      integration.tenantId,
      integration.id,
    );

    // 6. Execute atomic persistence: Delivery log, Outbox event, Calendar events, and Integration Activity
    await this.prisma.$transaction(async (tx) => {
      // Create webhook delivery record
      await tx.integrationWebhookDelivery.create({
        data: {
          tenantId: integration.tenantId,
          integrationId: integration.id,
          provider,
          deliveryId,
          eventType,
          payloadHash,
          status: 'PROCESSED',
          receivedAt: new Date(),
          processedAt: new Date(),
        },
      });

      for (const ev of normalizedEvents) {
        // Publish to transactional outbox
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            tenantId: ev.tenantId,
            eventType: ev.eventType,
            aggregateType: 'INTEGRATION',
            aggregateId: ev.integrationId,
            occurredAt: new Date(ev.occurredAt),
            payload: ev.payload as Prisma.InputJsonObject,
          },
        });

        // If calendar event, upsert into calendar_events table
        if (
          ev.eventType === INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_UPSERTED &&
          ev.payload &&
          typeof ev.payload === 'object'
        ) {
          const cal = ev.payload as unknown as SyncedCalendarEventPayload;
          await tx.calendarEvent.upsert({
            where: {
              integrationId_externalId: {
                integrationId: ev.integrationId,
                externalId: cal.externalId,
              },
            },
            create: {
              tenantId: ev.tenantId,
              integrationId: ev.integrationId,
              externalId: cal.externalId,
              title: cal.title,
              description: cal.description,
              location: cal.location,
              startTime: new Date(cal.startTime),
              endTime: new Date(cal.endTime),
              status: cal.status ?? 'confirmed',
              attendees: (cal.attendees ?? []) as Prisma.InputJsonValue,
              metadata: (cal.metadata ?? {}) as Prisma.InputJsonValue,
            },
            update: {
              title: cal.title,
              description: cal.description,
              location: cal.location,
              startTime: new Date(cal.startTime),
              endTime: new Date(cal.endTime),
              status: cal.status ?? 'confirmed',
              attendees: (cal.attendees ?? []) as Prisma.InputJsonValue,
              metadata: (cal.metadata ?? {}) as Prisma.InputJsonValue,
            },
          });
        }

        // Record integration activity (for unified search and audit trails)
        await tx.activity.create({
          data: {
            tenantId: ev.tenantId,
            actorType: 'INTEGRATION',
            actorId: ev.integrationId,
            action: ev.eventType,
            entityType: 'integration_resource',
            entityId: ev.integrationId,
            metadata: {
              externalResourceId: ev.externalResourceId,
              provider: ev.provider,
              occurredAt: ev.occurredAt,
            },
          },
        });
      }
    });

    return {
      status: 'accepted',
      deliveryId,
      eventsProcessed: normalizedEvents.length,
    };
  }

  async sync(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
    body: SyncIntegrationBodyDto,
  ): Promise<{ syncedCount: number; nextCursor?: string; hasMore: boolean }> {
    const integration = await this.prisma.integration.findFirst({
      where: { id, tenantId: tenant.tenantId },
    });

    if (!integration) {
      throw new NotFoundException(`Integration ${id} not found`);
    }

    if (integration.status === 'DISCONNECTED') {
      throw new ConflictException(`Cannot sync disconnected integration ${id}`);
    }

    const prov = this.providerRegistry.getProvider(integration.provider);

    // Decrypt credentials bound to tenant
    const credentials = this.cryptoService.decrypt(
      integration.encryptedCredentials,
      tenant.tenantId,
    );

    const existingMetadata = (integration.metadata ?? {}) as Record<string, unknown>;
    const syncToken =
      typeof existingMetadata.syncToken === 'string' ? existingMetadata.syncToken : undefined;
    const nextCursor =
      typeof existingMetadata.nextCursor === 'string' ? existingMetadata.nextCursor : undefined;
    const cursor = body.fullResync ? undefined : (syncToken ?? nextCursor);

    // Execute synchronization
    const syncResult = await prov.syncResources(
      integration.id,
      tenant.tenantId,
      credentials,
      cursor,
    );

    // Persist synced resources within transaction
    await this.prisma.$transaction(async (tx) => {
      // Update integration metadata
      const updatedMetadata = {
        ...existingMetadata,
        ...(syncResult.metadataUpdates ?? {}),
        nextCursor: syncResult.nextCursor,
        lastSyncedAt: new Date().toISOString(),
      };

      await tx.integration.update({
        where: { id: integration.id },
        data: {
          metadata: updatedMetadata,
          status: 'CONNECTED',
        },
      });

      for (const ev of syncResult.events) {
        // Transactional outbox
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            tenantId: tenant.tenantId,
            eventType: ev.eventType,
            aggregateType: 'INTEGRATION',
            aggregateId: integration.id,
            occurredAt: new Date(ev.occurredAt),
            payload: ev.payload as Prisma.InputJsonObject,
          },
        });

        // Calendar event persistence
        if (
          ev.eventType === INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_UPSERTED &&
          ev.payload &&
          typeof ev.payload === 'object'
        ) {
          const cal = ev.payload as unknown as SyncedCalendarEventPayload;
          await tx.calendarEvent.upsert({
            where: {
              integrationId_externalId: {
                integrationId: integration.id,
                externalId: cal.externalId,
              },
            },
            create: {
              tenantId: tenant.tenantId,
              integrationId: integration.id,
              externalId: cal.externalId,
              title: cal.title,
              description: cal.description,
              location: cal.location,
              startTime: new Date(cal.startTime),
              endTime: new Date(cal.endTime),
              status: cal.status ?? 'confirmed',
              attendees: (cal.attendees ?? []) as Prisma.InputJsonValue,
              metadata: (cal.metadata ?? {}) as Prisma.InputJsonValue,
            },
            update: {
              title: cal.title,
              description: cal.description,
              location: cal.location,
              startTime: new Date(cal.startTime),
              endTime: new Date(cal.endTime),
              status: cal.status ?? 'confirmed',
              attendees: (cal.attendees ?? []) as Prisma.InputJsonValue,
              metadata: (cal.metadata ?? {}) as Prisma.InputJsonValue,
            },
          });
        }

        // Activity log
        await tx.activity.create({
          data: {
            tenantId: tenant.tenantId,
            actorType: 'INTEGRATION',
            actorId: integration.id,
            action: `${ev.eventType}.synced`,
            entityType: 'integration_resource',
            entityId: integration.id,
            metadata: {
              externalResourceId: ev.externalResourceId,
              syncedBy: actor.userId,
            },
          },
        });
      }
    });

    return {
      syncedCount: syncResult.events.length,
      nextCursor: syncResult.nextCursor,
      hasMore: syncResult.hasMore,
    };
  }

  async disconnect(tenant: TenantContext, id: string): Promise<{ success: boolean }> {
    const integration = await this.prisma.integration.findFirst({
      where: { id, tenantId: tenant.tenantId },
    });

    if (!integration) {
      throw new NotFoundException(`Integration ${id} not found`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.integration.update({
        where: { id: integration.id },
        data: { status: 'DISCONNECTED' },
      });

      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          tenantId: tenant.tenantId,
          eventType: INTEGRATION_EVENT_TYPES.INTEGRATION_STATUS_CHANGED,
          aggregateType: 'INTEGRATION',
          aggregateId: integration.id,
          occurredAt: new Date(),
          payload: {
            integrationId: integration.id,
            provider: integration.provider,
            status: 'DISCONNECTED',
            disconnectedAt: new Date().toISOString(),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.tenantId,
          action: 'integration.disconnected',
          targetType: 'Integration',
          targetId: integration.id,
          metadata: {
            provider: integration.provider,
            status: 'DISCONNECTED',
          },
        },
      });
    });

    return { success: true };
  }

  private extractDeliveryId(
    provider: IntegrationProviderType,
    headers: Record<string, string | string[] | undefined>,
    rawBody: string | Buffer,
  ): string {
    if (provider === 'GITHUB') {
      const headerVal =
        headers['x-github-delivery'] ?? headers['X-GitHub-Delivery'] ?? headers['x-delivery'];
      if (typeof headerVal === 'string') return headerVal;
    }

    if (provider === 'GOOGLE_CALENDAR') {
      const msgNum =
        headers['x-goog-message-number'] ??
        headers['X-Goog-Message-Number'] ??
        headers['x-goog-channel-id'];
      if (typeof msgNum === 'string') return msgNum;
    }

    // Fallback: SHA-256 of payload
    return createHash('sha256')
      .update(typeof rawBody === 'string' ? rawBody : rawBody)
      .digest('hex')
      .slice(0, 32);
  }

  private extractEventType(
    provider: IntegrationProviderType,
    headers: Record<string, string | string[] | undefined>,
    body: unknown,
  ): string {
    if (provider === 'GITHUB') {
      const eventHeader = headers['x-github-event'] ?? headers['X-GitHub-Event'];
      if (typeof eventHeader === 'string') return eventHeader;
    }

    if (provider === 'GOOGLE_CALENDAR') {
      const stateHeader = headers['x-goog-resource-state'] ?? headers['X-Goog-Resource-State'];
      if (typeof stateHeader === 'string') return stateHeader;
    }

    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const action = typeof b.action === 'string' ? b.action : undefined;
    const evtType = typeof b.eventType === 'string' ? b.eventType : undefined;
    return action ?? evtType ?? 'sync';
  }

  private async findIntegrationForWebhook(
    provider: IntegrationProviderType,
    body: unknown,
  ): Promise<{ id: string; tenantId: string } | null> {
    const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

    // 1. Try matching external account ID (e.g. GitHub repo owner id or installation)
    const repo = raw.repository as { owner?: { id?: number | string } } | undefined;
    const externalAccountId = repo?.owner?.id ? String(repo.owner.id) : undefined;

    if (externalAccountId) {
      const found = await this.prisma.integration.findFirst({
        where: {
          provider,
          externalAccountId,
          status: 'CONNECTED',
        },
        select: { id: true, tenantId: true },
      });
      if (found) return found;
    }

    // 2. Default to the most recently updated active integration for provider
    return this.prisma.integration.findFirst({
      where: {
        provider,
        status: 'CONNECTED',
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, tenantId: true },
    });
  }

  private toResponseDto(record: {
    id: string;
    tenantId: string;
    provider: IntegrationProviderType;
    status: IntegrationStatusType;
    externalAccountId: string | null;
    metadata: unknown;
    createdAt: Date;
    updatedAt: Date;
  }): IntegrationResponseDto {
    return {
      id: record.id,
      tenantId: record.tenantId,
      provider: record.provider,
      status: record.status,
      externalAccountId: record.externalAccountId,
      metadata: (record.metadata as Record<string, unknown>) ?? {},
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
