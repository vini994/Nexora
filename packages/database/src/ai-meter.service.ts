import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { Prisma } from '@prisma/client';
import { EntitlementService } from './entitlement.service';
import { PrismaService } from './prisma.service';

export interface AiUsageInput {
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

type AiOperation = Pick<AiUsageInput, 'tenantId' | 'provider' | 'model'>;

export function textTokenCeiling(...parts: string[]) {
  // Byte count bounds tokens for byte-based OpenAI tokenizers. Include chat framing.
  return parts.reduce((total, part) => total + Buffer.byteLength(part) + 32, 64);
}

@Injectable()
export class AiMeterService {
  constructor(
    private readonly db: PrismaService,
    private readonly entitlements: EntitlementService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
  ) {}

  async run<T>(
    operation: AiOperation,
    inputCeiling: number,
    outputCeiling: number,
    invoke: () => Promise<T>,
    usage: (result: T) => Omit<AiUsageInput, 'tenantId'>,
  ) {
    const { tenantId } = operation;
    const bound = this.cost(operation, inputCeiling, outputCeiling);
    const reservation = await this.db.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenantId);
      await this.entitlements.requireFeature(tenantId, 'AI', tx);
      const tokens = inputCeiling + outputCeiling;
      const budget = await this.budget(tx, tenantId);
      const now = new Date();
      await this.entitlements.assertCapacity(tx, tenantId, 'aiTokens', BigInt(tokens), now);
      const pending = await tx.aiQuotaReservation.aggregate({
        where: { tenantId, createdAt: { gte: budget.resetAt } },
        _sum: { tokens: true, estimatedCost: true },
      });
      this.checkBudget(
        budget,
        BigInt(tokens + (pending._sum.tokens ?? 0)),
        this.budgetCost(bound).add(pending._sum.estimatedCost ?? 0),
      );
      return tx.aiQuotaReservation.create({
        data: { tenantId, tokens, estimatedCost: this.budgetCost(bound), createdAt: now },
      });
    });

    // A failed or interrupted provider call can still incur usage. Retain its reservation
    // for the current window. A reported success replaces it atomically with one ledger row.
    const result = await invoke();
    await this.record({ ...usage(result), tenantId }, reservation.id);
    return result;
  }

  async record(input: AiUsageInput, reservationId?: string) {
    if (
      ![input.inputTokens, input.outputTokens].every(
        (tokens) => Number.isSafeInteger(tokens) && tokens >= 0,
      )
    )
      throw new Error('AI provider usage is unavailable');
    const totalTokens = input.inputTokens + input.outputTokens;
    const estimatedCost = this.cost(input, input.inputTokens, input.outputTokens);
    return this.db.$transaction(async (tx) => {
      await this.entitlements.lock(tx, input.tenantId);
      const budget = await this.budget(tx, input.tenantId);
      const now = new Date();
      const reservation = reservationId
        ? await tx.aiQuotaReservation.findFirstOrThrow({
            where: { id: reservationId, tenantId: input.tenantId },
          })
        : null;
      if (!reservation && totalTokens > 0) {
        await this.entitlements.requireFeature(input.tenantId, 'AI', tx);
        await this.entitlements.assertCapacity(
          tx,
          input.tenantId,
          'aiTokens',
          BigInt(totalTokens),
          now,
        );
        const pending = await tx.aiQuotaReservation.aggregate({
          where: { tenantId: input.tenantId, createdAt: { gte: budget.resetAt } },
          _sum: { tokens: true, estimatedCost: true },
        });
        this.checkBudget(
          budget,
          BigInt(totalTokens + (pending._sum.tokens ?? 0)),
          this.budgetCost(estimatedCost).add(pending._sum.estimatedCost ?? 0),
        );
      }
      const entry = await tx.aiUsageRecord.create({
        data: {
          ...input,
          totalTokens,
          estimatedCost,
          metadata: (input.metadata ?? {}) as Prisma.InputJsonObject,
          createdAt: reservation?.createdAt ?? now,
        },
      });
      if (!reservation || reservation.createdAt >= budget.resetAt) {
        await tx.tenantAiBudget.update({
          where: { tenantId: input.tenantId },
          data: {
            currentMonthTokens: { increment: totalTokens },
            currentMonthCost: { increment: this.budgetCost(estimatedCost) },
          },
        });
      }
      if (reservation) await tx.aiQuotaReservation.delete({ where: { id: reservation.id } });
      return entry;
    });
  }

  async budget(tx: Prisma.TransactionClient, tenantId: string) {
    const budget = await tx.tenantAiBudget.upsert({
      where: { tenantId },
      create: { tenantId, monthlyTokenBudget: 2_000_000n, monthlyCostBudget: 50 },
      update: {},
    });
    const now = new Date();
    if (now.getTime() - budget.resetAt.getTime() <= 30 * 86400000) return budget;
    return tx.tenantAiBudget.update({
      where: { tenantId },
      data: { currentMonthTokens: 0n, currentMonthCost: 0, resetAt: now },
    });
  }

  private checkBudget(
    budget: {
      hardLimitEnabled: boolean;
      currentMonthTokens: bigint;
      monthlyTokenBudget: bigint;
      currentMonthCost: Prisma.Decimal;
      monthlyCostBudget: Prisma.Decimal;
    },
    tokens: bigint,
    cost: Prisma.Decimal,
  ) {
    if (
      budget.hardLimitEnabled &&
      (budget.currentMonthTokens + tokens > budget.monthlyTokenBudget ||
        budget.currentMonthCost.add(cost).gt(budget.monthlyCostBudget))
    )
      throw new ForbiddenException('Monthly AI budget exceeded');
  }

  private budgetCost(cost: Prisma.Decimal) {
    return cost.toDecimalPlaces(4, Prisma.Decimal.ROUND_UP);
  }

  private cost(operation: AiOperation, input: number, output: number) {
    if (
      operation.provider.startsWith('deterministic') ||
      operation.provider === 'agent-orchestrator'
    )
      return new Prisma.Decimal(0);
    const model = this.env.AI_MODEL_RATES?.[`${operation.provider}/${operation.model}`];
    if (!model)
      throw new Error(`Configure AI_MODEL_RATES for ${operation.provider}/${operation.model}`);
    return new Prisma.Decimal(model.input)
      .mul(input)
      .add(new Prisma.Decimal(model.output).mul(output))
      .div(1_000_000)
      .toDecimalPlaces(6, Prisma.Decimal.ROUND_UP);
  }
}
