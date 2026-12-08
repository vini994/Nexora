import { DocumentScanService } from '../services/document-scan.service';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  EVENT_BUS_TOKEN,
  type EventBus,
  type EventSubscriptionHandle,
  IdempotencyService,
} from '@nexora/events';
import {
  DOMAIN_TOPICS,
  DOCUMENT_FAILED_EVENT,
  DOCUMENT_PROCESSED_EVENT,
  DOCUMENT_UPLOADED_EVENT,
  type DocumentFailedPayload,
  type DocumentProcessedPayload,
  type DocumentUploadedPayload,
  type EventEnvelope,
} from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import { PrismaService } from '@nexora/database';
import { STORAGE_SERVICE_TOKEN, type StorageService } from '@nexora/storage';
import { DocumentProcessorService } from '../services/document-processor.service';

@Injectable()
export class DocumentEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private subscriptionHandle: EventSubscriptionHandle | null = null;
  readonly consumerGroup = 'nexora-worker-documents';

  constructor(
    @Inject(EVENT_BUS_TOKEN) private readonly eventBus: EventBus,
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
    private readonly processor: DocumentProcessorService,
    private readonly scanner: DocumentScanService,
    private readonly logger: StructuredLoggerService,
    @Inject(STORAGE_SERVICE_TOKEN) private readonly storage: StorageService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscriptionHandle = await this.eventBus.subscribeEnvelope(
      {
        topic: DOMAIN_TOPICS.DOCUMENT_EVENTS,
        groupId: this.consumerGroup,
        fromBeginning: false,
        maxRetries: 3,
        enableDeadLetter: true,
      },
      async (envelope) => {
        await this.handleDocumentEvent(envelope);
      },
    );
    this.logger.log(
      `DocumentEventsConsumer subscribed to ${DOMAIN_TOPICS.DOCUMENT_EVENTS}`,
      DocumentEventsConsumer.name,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriptionHandle) {
      await this.subscriptionHandle.stop();
      this.subscriptionHandle = null;
    }
  }

  async handleDocumentEvent(envelope: EventEnvelope): Promise<void> {
    const { eventId, eventType, tenantId } = envelope;

    const result = await this.idempotency.executeIdempotent(
      eventId,
      this.consumerGroup,
      tenantId,
      async () => {
        this.logger.log(
          `Processing document event ${eventType} (eventId: ${eventId}, aggregateId: ${envelope.aggregateId})`,
          DocumentEventsConsumer.name,
        );

        switch (eventType) {
          case DOCUMENT_UPLOADED_EVENT: {
            const payload = envelope.payload as DocumentUploadedPayload;
            await this.processDocumentUploaded(payload, envelope);
            break;
          }
          default:
            this.logger.debug(
              `Unhandled document event type: ${eventType}`,
              DocumentEventsConsumer.name,
            );
        }
      },
    );

    if (!result.executed) {
      this.logger.debug(
        `Duplicate document event ${eventId} skipped for group ${this.consumerGroup}`,
        DocumentEventsConsumer.name,
      );
    }
  }

  async processDocumentUploaded(
    payload: DocumentUploadedPayload,
    envelope: EventEnvelope,
  ): Promise<void> {
    const { documentId, tenantId, projectId, storageKey, mimeType } = payload;

    if (tenantId !== envelope.tenantId || documentId !== envelope.aggregateId) {
      throw new Error('Document event identity mismatch');
    }
    // Check if document exists and is not soft deleted
    const doc = await this.prisma.document.findUnique({
      where: {
        id: documentId,
        tenantId,
        projectId,
        tenant: { status: 'ACTIVE' },
        project: { tenantId, deletedAt: null },
      },
    });

    if (!doc || doc.deletedAt !== null) {
      this.logger.warn(
        `Document ${documentId} not found or deleted; skipping processing`,
        DocumentEventsConsumer.name,
      );
      return;
    }

    if (doc.storageKey !== storageKey || doc.mimeType !== mimeType)
      throw new Error('Document upload metadata mismatch');
    if (doc.status === 'PROCESSED' && doc.scannedAt) return;

    // Step 1: Update status to PROCESSING
    await this.prisma.document.updateMany({
      where: { id: documentId, tenantId, status: { not: 'PROCESSED' } },
      data: { status: 'PROCESSING', errorReason: null },
    });

    try {
      // Step 2: Download object from storage
      const objectData = await this.storage.getObject(storageKey, Number(doc.sizeBytes));
      if (!objectData || !objectData.data) {
        throw new Error(`Binary object ${storageKey} could not be retrieved from storage`);
      }

      if (BigInt(objectData.data.length) !== doc.sizeBytes) throw new Error('FILE_SIZE_MISMATCH');
      await this.scanner.inspect(objectData.data, mimeType);
      // Step 3: Extraction
      const extractable = ['text/plain', 'text/csv', 'text/markdown', 'application/json'].includes(
        mimeType,
      );
      const rawText = extractable
        ? this.processor.extractText(objectData.data.subarray(0, 100000), mimeType)
        : '';

      // Step 4: Normalization
      const normalized = this.processor.normalizeText(rawText);

      // Step 5: Chunking
      const chunks = this.processor.chunkText(normalized, { chunkSize: 500, overlap: 100 });

      const totalTokens = chunks.reduce((acc, c) => acc + c.tokenCount, 0);

      // Step 9: Publish processed event
      const processedPayload: DocumentProcessedPayload = {
        documentId,
        tenantId,
        projectId,
        chunkCount: chunks.length,
        totalTokens,
      };

      // Step 6 & 7: Embeddings & Indexing Foundation
      await this.prisma.$transaction(async (tx) => {
        const claim = await tx.processedEvent.createMany({
          data: [{ eventId: envelope.eventId, consumerGroup: this.consumerGroup, tenantId }],
          skipDuplicates: true,
        });
        if (!claim.count) return;
        const eligible = await tx.document.updateMany({
          where: { id: documentId, tenantId, deletedAt: null, tenant: { status: 'ACTIVE' } },
          data: { status: 'PROCESSING' },
        });
        if (!eligible.count) return;
        // Clear any previous chunks for idempotency / re-runs
        await tx.documentChunk.deleteMany({
          where: { documentId, tenantId },
        });

        if (chunks.length > 0) {
          const chunkRecords = chunks.map((chunk) => {
            const chunkId = randomUUID();
            const embedding = this.processor.generateEmbeddingFoundation(chunk.content);
            return {
              id: chunkId,
              documentId,
              tenantId,
              chunkIndex: chunk.chunkIndex,
              content: chunk.content,
              tokenCount: chunk.tokenCount,
              metadata: {
                ...chunk.metadata,
                projectId,
                mimeType,
              },
              embedding,
            };
          });

          await tx.documentChunk.createMany({
            data: chunkRecords,
          });

          // Populate pgvector embedding_vector column for native vector similarity search
          for (const chunk of chunkRecords) {
            const vectorString = `[${chunk.embedding.join(',')}]`;
            await tx.$executeRaw`
              UPDATE document_chunks
              SET embedding_vector = ${vectorString}::vector
              WHERE id = ${chunk.id}::uuid
            `;
          }
        }

        // Step 8: Update document to PROCESSED
        await tx.document.update({
          where: { id: documentId },
          data: {
            status: 'PROCESSED',
            scannedAt: new Date(),
            errorReason: null,
          },
        });
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            eventType: DOCUMENT_PROCESSED_EVENT,
            version: 1,
            tenantId,
            aggregateType: 'DOCUMENT',
            aggregateId: documentId,
            occurredAt: new Date().toISOString(),
            correlationId: envelope.correlationId,
            causationId: envelope.eventId,
            payload: { ...processedPayload },
          },
        });
      });

      this.logger.log(
        `Successfully processed document ${documentId}: indexed ${chunks.length} chunks (${totalTokens} tokens)`,
        DocumentEventsConsumer.name,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      const errorReason = /^[A-Z_]{5,50}$/.test(reason) ? reason : 'DOCUMENT_PROCESSING_FAILED';

      this.logger.error(
        `Failed to process document ${documentId}: ${errorReason}`,
        undefined,
        DocumentEventsConsumer.name,
      );

      await this.prisma.$transaction(async (tx) => {
        const failed = await tx.document.updateMany({
          where: { id: documentId, tenantId, status: { not: 'PROCESSED' } },
          data: { status: 'FAILED', errorReason },
        });
        if (!failed.count) return;
        const failedPayload: DocumentFailedPayload = {
          documentId,
          tenantId,
          projectId,
          errorReason,
        };
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            eventType: DOCUMENT_FAILED_EVENT,
            tenantId,
            occurredAt: new Date(),
            aggregateType: 'DOCUMENT',
            aggregateId: documentId,
            causationId: envelope.eventId,
            correlationId: envelope.correlationId,
            payload: { ...failedPayload },
          },
        });
      });

      // Re-throw so Kafka consumer can execute retry policy / DLQ if applicable
      throw error;
    }
  }
}
