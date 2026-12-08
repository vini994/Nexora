import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import {
  BadRequestException,
  ConflictException,
  Inject,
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
import { EntitlementService, Prisma, PrismaService } from '@nexora/database';
import {
  IntegrationCryptoService,
  IntegrationProviderRegistry,
  OAuthStateService,
} from '@nexora/integrations';
import { StructuredLoggerService } from '@nexora/observability';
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
    private readonly providerRegistry: IntegrationProviderRegistry,
    private readonly cryptoService: IntegrationCryptoService,
    private readonly oauthStateService: OAuthStateService,
    private readonly entitlements: EntitlementService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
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
    actor: ActorContext,
    tenant: TenantContext,
    provider: IntegrationProviderType,
    query: AuthorizeQueryDto,
  ): Promise<{ authorizationUrl: string; state: string }> {
    await this.entitlements.requireFeature(tenant.tenantId, 'INTEGRATIONS');
    this.assertRedirect(query.redirectUri);
    const prov = this.providerRegistry.getProvider(provider);
    const { url, state } = await prov.getAuthorizationUrl(tenant.tenantId, query.redirectUri);
    await this.prisma.oAuthAttempt.create({
      data: {
        digest: createHash('sha256').update(state).digest('hex'),
        tenantId: tenant.tenantId,
        userId: actor.userId,
        expiresAt: new Date(Date.now() + 10 * 60000),
      },
    });
    return { authorizationUrl: url, state };
  }

  async handleOAuthCallback(
    actor: ActorContext,
    tenant: TenantContext,
    provider: IntegrationProviderType,
    body: OAuthCallbackBodyDto,
  ): Promise<IntegrationResponseDto> {
    this.assertRedirect(body.redirectUri);
    // 1. Cryptographic state validation (verifies signature, expiry, tenantId, and provider)
    try {
      const state = this.oauthStateService.validateState(body.state, tenant.tenantId, provider);
      if (state.redirectUri !== body.redirectUri) throw new Error('OAuth redirect mismatch');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`OAuth state validation rejected for tenant ${tenant.tenantId}: ${message}`);
      throw new BadRequestException(`OAuth state validation failed: ${message}`);
    }

    await this.entitlements.requireFeature(tenant.tenantId, 'INTEGRATIONS');

    // 2. Exchange code for credentials
    const prov = this.providerRegistry.getProvider(provider);
    const used = await this.prisma.oAuthAttempt.updateMany({
      where: {
        digest: createHash('sha256').update(body.state).digest('hex'),
        tenantId: tenant.tenantId,
        userId: actor.userId,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { consumedAt: new Date() },
    });
    if (!used.count)
      throw new BadRequestException('OAuth attempt is expired, used, or unavailable');
    const exchange = await prov.exchangeOAuthCode(body.code, body.redirectUri, tenant.tenantId);

    // 3. Encrypt credentials at rest (AES-256-GCM with tenant-bound AAD)
    const encryptedCredentials = this.cryptoService.encrypt(exchange.credentials, tenant.tenantId);

    // 4. Upsert integration record within transaction
    const integration = await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenant.tenantId);
      await this.entitlements.requireFeature(tenant.tenantId, 'INTEGRATIONS', tx);
      const existing = await tx.integration.findFirst({
        where: {
          tenantId: tenant.tenantId,
          provider,
          externalAccountId: exchange.externalAccountId,
        },
      });

      const metadataJson = (exchange.metadata ?? {}) as Prisma.InputJsonValue;
      if (!existing || existing.status === 'DISCONNECTED')
        await this.entitlements.reserveResource(tx, tenant.tenantId, 'integrations');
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

    // 4. Find matching integration record for tenant context
    const eventType = this.extractEventType(provider, headers, body);
    const integration = await this.findIntegrationForWebhook(provider, headers, body);

    if (!integration) {
      this.logger.warn(
        `Received webhook for ${provider} [${deliveryId}] but no active integration found`,
      );
      return { status: 'unmapped_integration', deliveryId, eventsProcessed: 0 };
    }

    await this.entitlements.requireFeature(integration.tenantId, 'INTEGRATIONS');

    // 5. Normalize webhook payload into canonical internal events
    const normalizedEvents = await prov.normalizeWebhookEvent(
      eventType,
      body,
      integration.tenantId,
      integration.id,
    );

    // 6. Execute atomic persistence: Delivery log, Outbox event, Calendar events, and Integration Activity
    const inserted = await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, integration.tenantId);
      await this.entitlements.requireFeature(integration.tenantId, 'INTEGRATIONS', tx);
      const claim = await tx.integrationWebhookDelivery.createMany({
        skipDuplicates: true,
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

      if (!claim.count) return false;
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
      return true;
    });

    return {
      status: inserted ? 'accepted' : 'duplicate_ignored',
      deliveryId,
      eventsProcessed: inserted ? normalizedEvents.length : 0,
    };
  }

  async sync(
    actor: ActorContext,
    tenant: TenantContext,
    id: string,
    body: SyncIntegrationBodyDto,
  ): Promise<{ syncedCount: number; nextCursor?: string; hasMore: boolean }> {
    return this.syncForTenant(tenant.tenantId, id, body, actor.userId);
  }

  async syncForTenant(
    tenantId: string,
    id: string,
    body: SyncIntegrationBodyDto,
    userId?: string,
    commit: (
      effect: (tx: Prisma.TransactionClient) => Promise<{ syncedCount: number; hasMore: boolean }>,
    ) => Promise<unknown> = (effect) => this.prisma.$transaction(effect),
  ) {
    const integration = await this.prisma.integration.findFirst({
      where: { id, tenantId: tenantId },
    });

    if (!integration) {
      throw new NotFoundException(`Integration ${id} not found`);
    }

    if (integration.status === 'DISCONNECTED') {
      throw new ConflictException(`Cannot sync disconnected integration ${id}`);
    }

    await this.entitlements.requireFeature(tenantId, 'INTEGRATIONS');
    const prov = this.providerRegistry.getProvider(integration.provider);

    // Decrypt credentials bound to tenant
    const credentials = this.cryptoService.decrypt(integration.encryptedCredentials, tenantId);

    const existingMetadata = (integration.metadata ?? {}) as Record<string, unknown>;
    const syncToken =
      typeof existingMetadata.syncToken === 'string' ? existingMetadata.syncToken : undefined;
    const nextCursor =
      typeof existingMetadata.nextCursor === 'string' ? existingMetadata.nextCursor : undefined;
    const cursor = body.fullResync ? undefined : (syncToken ?? nextCursor);

    // Execute synchronization
    const syncResult = await prov.syncResources(integration.id, tenantId, credentials, cursor);

    // Persist synced resources within transaction
    await commit(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      await this.entitlements.requireFeature(tenantId, 'INTEGRATIONS', tx);
      // Update integration metadata
      const updatedMetadata = {
        ...existingMetadata,
        ...(syncResult.metadataUpdates ?? {}),
        nextCursor: syncResult.nextCursor,
        lastSyncedAt: new Date().toISOString(),
      };

      const updated = await tx.integration.updateMany({
        where: {
          id: integration.id,
          tenantId,
          updatedAt: integration.updatedAt,
          status: { not: 'DISCONNECTED' },
        },
        data: {
          metadata: updatedMetadata,
          status: 'CONNECTED',
        },
      });

      if (!updated.count) throw new ConflictException('Integration changed during sync');

      for (const ev of syncResult.events) {
        // Transactional outbox
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            tenantId: tenantId,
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
              tenantId: tenantId,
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
            tenantId: tenantId,
            actorType: 'INTEGRATION',
            actorId: integration.id,
            action: `${ev.eventType}.synced`,
            entityType: 'integration_resource',
            entityId: integration.id,
            metadata: {
              externalResourceId: ev.externalResourceId,
              ...(userId ? { syncedBy: userId } : { scheduled: true }),
            },
          },
        });
      }
      return { syncedCount: syncResult.events.length, hasMore: syncResult.hasMore };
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
        where: { id: integration.id, tenantId: tenant.tenantId, updatedAt: integration.updatedAt },
        data: { status: 'DISCONNECTED', encryptedCredentials: '' },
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

    const metadata = integration.metadata as { connectedVia?: string } | null;
    if (integration.encryptedCredentials && metadata?.connectedVia !== 'mock_provider') {
      let result = false;
      try {
        const credentials = this.cryptoService.decrypt<{
          accessToken?: string;
          refreshToken?: string;
        }>(integration.encryptedCredentials, tenant.tenantId);
        if (
          integration.provider === 'GITHUB' &&
          credentials.accessToken &&
          this.env.OAUTH_GITHUB_CLIENT_ID &&
          this.env.OAUTH_GITHUB_CLIENT_SECRET
        ) {
          const basic = Buffer.from(
            `${this.env.OAUTH_GITHUB_CLIENT_ID}:${this.env.OAUTH_GITHUB_CLIENT_SECRET}`,
          ).toString('base64');
          const response = await fetch(
            `https://api.github.com/applications/${encodeURIComponent(this.env.OAUTH_GITHUB_CLIENT_ID)}/token`,
            {
              method: 'DELETE',
              redirect: 'error',
              signal: AbortSignal.timeout(8000),
              headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/json',
                Accept: 'application/vnd.github+json',
              },
              body: JSON.stringify({ access_token: credentials.accessToken }),
            },
          );
          result = response.ok;
          await response.body?.cancel();
        } else if (
          integration.provider === 'GOOGLE_CALENDAR' &&
          (credentials.refreshToken || credentials.accessToken)
        ) {
          const response = await fetch('https://oauth2.googleapis.com/revoke', {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
            body: new URLSearchParams({
              token: credentials.refreshToken ?? credentials.accessToken ?? '',
            }),
          });
          result = response.ok;
          await response.body?.cancel();
        }
      } catch {
        // The local credential was erased before attempting remote revocation.
      }
      await this.prisma.auditLog.create({
        data: {
          tenantId: tenant.tenantId,
          action: result
            ? 'integration.remote_revoked'
            : 'integration.remote_revocation_unconfirmed',
          targetType: 'Integration',
          targetId: integration.id,
        },
      });
    }
    return { success: true };
  }

  async rotateEncryption(tenant: TenantContext, id: string) {
    const integration = await this.prisma.integration.findFirst({
      where: { id, tenantId: tenant.tenantId, status: { not: 'DISCONNECTED' } },
    });
    if (!integration) throw new NotFoundException('Active integration unavailable');
    const rotated = this.cryptoService.encrypt(
      this.cryptoService.decrypt(integration.encryptedCredentials, tenant.tenantId),
      tenant.tenantId,
    );
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.integration.updateMany({
        where: {
          id,
          tenantId: tenant.tenantId,
          encryptedCredentials: integration.encryptedCredentials,
        },
        data: { encryptedCredentials: rotated },
      });
      if (!result.count) throw new ConflictException('Integration changed');
      await tx.auditLog.create({
        data: {
          tenantId: tenant.tenantId,
          action: 'integration.encryption_rotated',
          targetType: 'Integration',
          targetId: id,
        },
      });
    });
    return { success: true };
  }

  private assertRedirect(redirectUri?: string) {
    if (!redirectUri) return;
    if (['test', 'development'].includes(this.env.NODE_ENV)) return;
    if (
      !(this.env.OAUTH_REDIRECT_URIS ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .includes(redirectUri)
    )
      throw new BadRequestException('OAuth redirect is not allowed');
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
      const channel = headers['x-goog-channel-id'];
      if (typeof msgNum === 'string' && typeof channel === 'string')
        return createHash('sha256')
          .update(JSON.stringify([channel, msgNum]))
          .digest('hex');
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
    headers: Record<string, string | string[] | undefined>,
    body: unknown,
  ): Promise<{ id: string; tenantId: string } | null> {
    const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

    // 1. Try matching external account ID (e.g. GitHub repo owner id or installation)
    const repo = raw.repository as { owner?: { id?: number | string } } | undefined;
    const externalAccountId = repo?.owner?.id ? String(repo.owner.id) : undefined;

    const channelId = headers['x-goog-channel-id'];
    if (provider === 'GITHUB' && !externalAccountId) return null;
    if (provider === 'GOOGLE_CALENDAR' && typeof channelId !== 'string') return null;
    const matches = await this.prisma.integration.findMany({
      where: {
        provider,
        status: 'CONNECTED',
        ...(provider === 'GITHUB'
          ? { externalAccountId }
          : { metadata: { path: ['channelId'], equals: String(channelId) } }),
      },
      select: { id: true, tenantId: true },
      take: 2,
    });
    return matches.length === 1 ? matches[0]! : null;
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
