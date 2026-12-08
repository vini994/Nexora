import { readPage, sortDirection, type PageOptions } from '../../read-pagination';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantAiBudgetDto, UpdateTenantAiBudgetDto } from '@nexora/contracts';
import {
  AiMeterService,
  EntitlementService,
  PrismaService,
  type AiUsageInput,
} from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

@Injectable()
export class AiUsageService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-ai-usage',
    level: 'info',
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly meter: AiMeterService,
    private readonly entitlements: EntitlementService,
  ) {}

  /**
   * Pre-check tenant budget limit before executing LLM / embedding queries.
   * Throws ForbiddenException if hard limit is enabled and monthly quota is exhausted.
   */
  async checkBudgetLimit(tenantId: string): Promise<void> {
    await this.entitlements.requireFeature(tenantId, 'AI');
    const budget = await this.getOrCreateBudget(tenantId);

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
  recordUsage(options: AiUsageInput) {
    return this.meter.record(options);
  }

  async getOrCreateBudget(tenantId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      return this.meter.budget(tx, tenantId);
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
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      await this.meter.budget(tx, tenantId);
      return tx.tenantAiBudget.update({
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
    options: Partial<PageOptions> & { provider?: string; q?: string } = {},
  ) {
    const limit = Math.min(options.limit ?? 50, 100);
    const offset = options.offset ?? 0;

    const where: Prisma.AiUsageRecordWhereInput = {
      tenantId,
      ...(options.q?.trim() ? { model: { contains: options.q.trim(), mode: 'insensitive' } } : {}),
      ...(options.provider ? { provider: options.provider } : {}),
    };

    const [page, total] = await this.prisma.$transaction(
      async (tx) => {
        const direction = sortDirection(options);
        return Promise.all([
          readPage(
            { ...options, limit, offset },
            (id) => tx.aiUsageRecord.findFirst({ where: { ...where, id }, select: { id: true } }),
            (paging) =>
              tx.aiUsageRecord.findMany({
                where,
                ...paging,
                orderBy: [{ createdAt: direction }, { id: direction }],
              }),
          ),
          tx.aiUsageRecord.count({ where }),
        ]);
      },
      { isolationLevel: 'RepeatableRead' },
    );

    return {
      nextCursor: page.nextCursor,
      records: page.items.map((r) => ({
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
}
