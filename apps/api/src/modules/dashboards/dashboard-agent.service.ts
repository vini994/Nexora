import { Injectable } from '@nestjs/common';
import {
  roleHasPermission,
  type ActorContext,
  type MoneyAmount,
  type TenantContext,
} from '@nexora/contracts';
import { Prisma, PrismaService, usageWindow } from '@nexora/database';
import type { DashboardApprovalQuery, DashboardRunQuery } from './dashboard.dto';
import { readPage, sortDirection } from '../../read-pagination';
import { canSeeAllProjects, dashboardProjectScope } from './dashboard-scope';

const dateOrder = (query: DashboardRunQuery) => sortDirection(query);
const money = (amount: Prisma.Decimal | null | undefined): MoneyAmount => ({
  amount: (amount ?? new Prisma.Decimal(0)).toFixed(6),
  currency: 'USD',
});

@Injectable()
export class DashboardAgentService {
  constructor(private readonly db: PrismaService) {}

  private visibility(
    actor: ActorContext,
    tenant: TenantContext,
    inbox = false,
  ): Prisma.AgentRunWhereInput {
    return {
      tenantId: tenant.tenantId,
      OR: [
        { project: dashboardProjectScope(actor, tenant) },
        {
          projectId: null,
          projectRestricted: false,
          ...(inbox || canSeeAllProjects(tenant) ? {} : { userId: actor.userId }),
        },
      ],
    };
  }

  async history(actor: ActorContext, tenant: TenantContext, query: DashboardRunQuery) {
    const where: Prisma.AgentRunWhereInput = {
      ...this.visibility(actor, tenant),
      ...(query.status ? { status: query.status } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.q?.trim() ? { title: { contains: query.q.trim(), mode: 'insensitive' } } : {}),
    };
    return this.db.$transaction(
      async (tx) => {
        const direction = dateOrder(query);
        const page = await readPage(
          query,
          (id) => tx.agentRun.findFirst({ where: { ...where, id }, select: { id: true } }),
          (paging) =>
            tx.agentRun.findMany({
              where,
              ...paging,
              orderBy: [{ createdAt: direction }, { id: direction }],
              select: {
                id: true,
                userId: true,
                projectId: true,
                title: true,
                status: true,
                currentStep: true,
                totalSteps: true,
                totalTokens: true,
                estimatedCost: true,
                createdAt: true,
                updatedAt: true,
              },
            }),
        );
        return {
          ...page,
          items: page.items.map(({ estimatedCost, createdAt, updatedAt, ...run }) => ({
            ...run,
            estimatedCost: money(estimatedCost),
            createdAt: createdAt.toISOString(),
            updatedAt: updatedAt.toISOString(),
          })),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async inbox(actor: ActorContext, tenant: TenantContext, query: DashboardApprovalQuery) {
    const where = this.approvalFilter(actor, tenant, new Date(), query);
    return this.db.$transaction(
      async (tx) => {
        const direction = sortDirection(query);
        const page = await readPage(
          query,
          (id) => tx.agentApproval.findFirst({ where: { ...where, id }, select: { id: true } }),
          (paging) =>
            tx.agentApproval.findMany({
              where,
              ...paging,
              orderBy: [{ requestedAt: direction }, { id: direction }],
              select: {
                id: true,
                agentRunId: true,
                agentRun: { select: { projectId: true } },
                toolName: true,
                riskLevel: true,
                requestedAt: true,
                expiresAt: true,
              },
            }),
        );
        return {
          ...page,
          items: page.items.map(({ requestedAt, expiresAt, agentRun, ...approval }) => ({
            ...approval,
            projectId: agentRun.projectId,
            status: 'PENDING' as const,
            requestedAt: requestedAt.toISOString(),
            expiresAt: expiresAt.toISOString(),
          })),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  approvalCount(actor: ActorContext, tenant: TenantContext, now: Date) {
    return this.db.agentApproval.count({ where: this.approvalFilter(actor, tenant, now) });
  }

  async usage(actor: ActorContext, tenant: TenantContext) {
    const { start, end } = usageWindow();
    const tenantWide = roleHasPermission(tenant.role, 'ai.manage_budget');
    const where = {
      tenantId: tenant.tenantId,
      createdAt: { gte: start, lt: end },
      ...(tenantWide ? {} : { userId: actor.userId }),
    };
    const [total, byModel] = await this.db.$transaction(
      [
        this.db.aiUsageRecord.aggregate({
          where,
          _count: { _all: true },
          _sum: { totalTokens: true, estimatedCost: true },
        }),
        this.db.aiUsageRecord.groupBy({
          by: ['provider', 'model'],
          where,
          _sum: { totalTokens: true, estimatedCost: true },
          orderBy: [{ _sum: { totalTokens: 'desc' } }, { provider: 'asc' }, { model: 'asc' }],
          take: 25,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      scope: tenantWide ? ('TENANT' as const) : ('PERSONAL' as const),
      from: start.toISOString(),
      until: end.toISOString(),
      records: total._count._all,
      tokens: total._sum.totalTokens ?? 0,
      estimatedCost: money(total._sum.estimatedCost),
      byModel: byModel.map(({ provider, model, _sum }) => ({
        provider,
        model,
        tokens: _sum?.totalTokens ?? 0,
        estimatedCost: money(_sum?.estimatedCost),
      })),
    };
  }

  private approvalFilter(
    actor: ActorContext,
    tenant: TenantContext,
    now: Date,
    query?: DashboardApprovalQuery,
  ): Prisma.AgentApprovalWhereInput {
    return {
      tenantId: tenant.tenantId,
      status: 'PENDING',
      expiresAt: { gt: now },
      ...(!canSeeAllProjects(tenant) ? { riskLevel: { not: 'CRITICAL' } } : {}),
      agentRun: {
        ...this.visibility(actor, tenant, true),
        status: { notIn: ['COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED'] },
        ...(query?.projectId ? { projectId: query.projectId } : {}),
      },
      ...(query?.q?.trim() ? { toolName: { contains: query.q.trim(), mode: 'insensitive' } } : {}),
    };
  }
}
