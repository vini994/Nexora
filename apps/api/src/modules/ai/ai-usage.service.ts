import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantAiBudgetDto, UpdateTenantAiBudgetDto } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

export interface RecordUsageOptions {
  tenantId: string;
  userId?: string;
  requestId?: string;
  provider: string;
  model: string;
  operation: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AiUsageService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-ai-usage',
    level: 'info',
  });

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pre-check tenant budget limit before executing LLM / embedding queries.
   * Throws ForbiddenException if hard limit is enabled and monthly quota is exhausted.
   */
  async checkBudgetLimit(tenantId: string): Promise<void> {
    const budget = await this.getOrCreateBudget(tenantId);

    // Check if reset period has elapsed (1 month since resetAt)
    const now = new Date();
    const resetDate = new Date(budget.resetAt);
    const oneMonthMs = 30 * 24 * 60 * 60 * 1000;

    if (now.getTime() - resetDate.getTime() > oneMonthMs) {
      await this.prisma.tenantAiBudget.update({
        where: { tenantId },
        data: {
          currentMonthTokens: 0,
          currentMonthCost: new Prisma.Decimal(0),
          resetAt: now,
        },
      });
      return;
    }

    if (budget.hardLimitEnabled) {
      const tokensExceeded = BigInt(budget.currentMonthTokens) >= BigInt(budget.monthlyTokenBudget);
      const costExceeded = Number(budget.currentMonthCost) >= Number(budget.monthlyCostBudget);

      if (tokensExceeded || costExceeded) {
        this.logger.warn(
          `AI budget limit exceeded for tenant ${tenantId}. Tokens: ${Number(budget.currentMonthTokens)}/${Number(budget.monthlyTokenBudget)}, Cost: $${Number(budget.currentMonthCost)}/$${Number(budget.monthlyCostBudget)}`,
          'AiUsageService',
        );
        throw new ForbiddenException(
          `Monthly AI usage quota exceeded for tenant. Token limit: ${budget.monthlyTokenBudget.toString()}, Cost limit: $${budget.monthlyCostBudget.toString()}`,
        );
      }
    }
  }

  /**
   * Records AI usage metrics into the ledger and updates tenant's cumulative budget.
   */
  async recordUsage(options: RecordUsageOptions) {
    const totalTokens = options.inputTokens + options.outputTokens;
    const estimatedCost = this.calculateEstimatedCost(
      options.provider,
      options.model,
      options.inputTokens,
      options.outputTokens,
    );

    // 1. Record usage event in audit ledger
    const record = await this.prisma.aiUsageRecord.create({
      data: {
        tenantId: options.tenantId,
        userId: options.userId,
        requestId: options.requestId,
        provider: options.provider,
        model: options.model,
        operation: options.operation,
        inputTokens: options.inputTokens,
        outputTokens: options.outputTokens,
        totalTokens,
        latencyMs: options.latencyMs,
        estimatedCost: new Prisma.Decimal(estimatedCost.toFixed(6)),
        metadata: options.metadata ? (options.metadata as Prisma.InputJsonValue) : {},
      },
    });

    // 2. Ensure budget exists and increment current month counters
    await this.getOrCreateBudget(options.tenantId);

    await this.prisma.tenantAiBudget.update({
      where: { tenantId: options.tenantId },
      data: {
        currentMonthTokens: {
          increment: BigInt(totalTokens),
        },
        currentMonthCost: {
          increment: new Prisma.Decimal(estimatedCost.toFixed(4)),
        },
      },
    });

    this.logger.debug(
      `AI usage recorded for tenant ${options.tenantId} op=${options.operation} provider=${options.provider} tokens=${totalTokens} cost=$${estimatedCost}`,
      'AiUsageService',
    );

    return record;
  }

  /**
   * Gets or initializes the Tenant AI budget atomically.
   */
  async getOrCreateBudget(tenantId: string) {
    return this.prisma.tenantAiBudget.upsert({
      where: { tenantId },
      create: {
        tenantId,
        monthlyTokenBudget: BigInt(2_000_000),
        monthlyCostBudget: new Prisma.Decimal(50.0),
        currentMonthTokens: BigInt(0),
        currentMonthCost: new Prisma.Decimal(0),
        resetAt: new Date(),
        hardLimitEnabled: true,
      },
      update: {},
    });
  }

  /**
   * Returns tenant budget as DTO.
   */
  async getBudgetDto(tenantId: string): Promise<TenantAiBudgetDto> {
    const budget = await this.getOrCreateBudget(tenantId);
    return {
      tenantId: budget.tenantId,
      monthlyTokenBudget: Number(budget.monthlyTokenBudget),
      monthlyCostBudget: Number(budget.monthlyCostBudget),
      currentMonthTokens: Number(budget.currentMonthTokens),
      currentMonthCost: Number(budget.currentMonthCost),
      hardLimitEnabled: budget.hardLimitEnabled,
      resetAt: budget.resetAt.toISOString(),
    };
  }

  /**
   * Updates tenant budget quotas.
   */
  async updateBudget(tenantId: string, dto: UpdateTenantAiBudgetDto): Promise<TenantAiBudgetDto> {
    await this.getOrCreateBudget(tenantId);

    const updated = await this.prisma.tenantAiBudget.update({
      where: { tenantId },
      data: {
        ...(dto.monthlyTokenBudget !== undefined
          ? { monthlyTokenBudget: BigInt(dto.monthlyTokenBudget) }
          : {}),
        ...(dto.monthlyCostBudget !== undefined
          ? { monthlyCostBudget: new Prisma.Decimal(dto.monthlyCostBudget.toFixed(2)) }
          : {}),
        ...(dto.hardLimitEnabled !== undefined ? { hardLimitEnabled: dto.hardLimitEnabled } : {}),
      },
    });

    return {
      tenantId: updated.tenantId,
      monthlyTokenBudget: Number(updated.monthlyTokenBudget),
      monthlyCostBudget: Number(updated.monthlyCostBudget),
      currentMonthTokens: Number(updated.currentMonthTokens),
      currentMonthCost: Number(updated.currentMonthCost),
      hardLimitEnabled: updated.hardLimitEnabled,
      resetAt: updated.resetAt.toISOString(),
    };
  }

  /**
   * Lists usage history with pagination.
   */
  async getUsageRecords(
    tenantId: string,
    options: { limit?: number; offset?: number; provider?: string } = {},
  ) {
    const limit = Math.min(options.limit ?? 50, 100);
    const offset = options.offset ?? 0;

    const where: Prisma.AiUsageRecordWhereInput = {
      tenantId,
      ...(options.provider ? { provider: options.provider } : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.aiUsageRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.aiUsageRecord.count({ where }),
    ]);

    return {
      records: records.map((r) => ({
        id: r.id,
        tenantId: r.tenantId,
        userId: r.userId,
        requestId: r.requestId,
        provider: r.provider,
        model: r.model,
        operation: r.operation,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        totalTokens: r.totalTokens,
        latencyMs: r.latencyMs,
        estimatedCost: Number(r.estimatedCost),
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      limit,
      offset,
    };
  }

  /**
   * Helper to compute estimated cost in USD based on model pricing tiers.
   */
  private calculateEstimatedCost(
    provider: string,
    model: string,
    inputTokens: number,
    outputTokens: number,
  ): number {
    const p = provider.toLowerCase();
    const m = model.toLowerCase();

    // Rates per 1,000,000 tokens
    let inputRatePerM = 0.15; // default affordable rate
    let outputRatePerM = 0.6;

    if (p.includes('openai') || m.includes('gpt-4o')) {
      inputRatePerM = 5.0;
      outputRatePerM = 15.0;
    } else if (m.includes('gpt-4o-mini') || m.includes('mini')) {
      inputRatePerM = 0.15;
      outputRatePerM = 0.6;
    } else if (p.includes('deterministic')) {
      return 0.0;
    }

    const inputCost = (inputTokens / 1_000_000) * inputRatePerM;
    const outputCost = (outputTokens / 1_000_000) * outputRatePerM;

    return Number((inputCost + outputCost).toFixed(6));
  }
}
