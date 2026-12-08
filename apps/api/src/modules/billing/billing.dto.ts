import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import type { PaidPlan } from './billing-provider';

export const paidPlans = ['PRO', 'ENTERPRISE'] as const;
export const simulationActions = [
  'ACTIVATE',
  'CHANGE_PLAN',
  'PAYMENT_FAILED',
  'PAYMENT_RECOVERED',
  'SCHEDULE_CANCEL',
  'CANCEL',
  'RENEW',
] as const;

export class CheckoutDto {
  @ApiProperty({ enum: paidPlans })
  @IsIn(paidPlans)
  plan!: PaidPlan;
}

export class SimulateBillingDto {
  @ApiProperty({ enum: simulationActions })
  @IsIn(simulationActions)
  action!: (typeof simulationActions)[number];

  @ApiPropertyOptional({ enum: paidPlans })
  @IsOptional()
  @IsIn(paidPlans)
  plan?: PaidPlan;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  checkoutId?: string;
}
export class BillingPlanDto {
  @ApiProperty({ enum: ['FREE', ...paidPlans] })
  plan!: string;

  @ApiProperty({ enum: ['AI', 'AGENTS', 'INTEGRATIONS', 'DOCUMENTS'], isArray: true })
  features!: string[];

  @ApiProperty()
  members!: number;

  @ApiProperty()
  projects!: number;

  @ApiProperty()
  documentBytes!: number;

  @ApiProperty({ description: 'Per UTC calendar month' })
  aiTokens!: number;

  @ApiProperty({ description: 'Per UTC calendar month' })
  agentRuns!: number;

  @ApiProperty()
  integrations!: number;
}

export class SubscriptionDto {
  @ApiProperty({ enum: ['local', 'stripe'], nullable: true })
  provider!: string | null;

  @ApiProperty({ enum: ['FREE', ...paidPlans] })
  plan!: string;

  @ApiProperty({ enum: ['FREE', ...paidPlans] })
  effectivePlan!: string;

  @ApiProperty({
    enum: ['INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE', 'UNPAID', 'PAUSED', 'CANCELED'],
    nullable: true,
  })
  status!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  periodStart!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  periodEnd!: Date | null;

  @ApiProperty()
  cancelAtPeriodEnd!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  graceEndsAt!: Date | null;
}

export class BillingSessionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, format: 'uri', nullable: true })
  url!: string | null;

  @ApiProperty({ enum: ['local', 'stripe'] })
  provider!: string;
}

export class InvoiceMetadataDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  number!: string | null;

  @ApiProperty({ type: String, nullable: true })
  status!: string | null;

  @ApiProperty()
  currency!: string;

  @ApiProperty({ description: 'Amount due in the currency’s smallest unit' })
  amountDue!: number;

  @ApiProperty({ description: 'Amount paid in the currency’s smallest unit' })
  amountPaid!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: Date;
}

class UsageMetricDto {
  @ApiProperty({ type: String, pattern: '^\\d+$' })
  used!: string;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  overLimit!: boolean;
}

class UsagePeriodDto {
  @ApiProperty({ format: 'date-time' })
  start!: Date;

  @ApiProperty({ format: 'date-time' })
  end!: Date;
}

class UsageMetricsDto {
  @ApiProperty({ type: UsageMetricDto })
  members!: UsageMetricDto;

  @ApiProperty({ type: UsageMetricDto })
  projects!: UsageMetricDto;

  @ApiProperty({ type: UsageMetricDto })
  documentBytes!: UsageMetricDto;

  @ApiProperty({ type: UsageMetricDto })
  aiTokens!: UsageMetricDto;

  @ApiProperty({ type: UsageMetricDto })
  agentRuns!: UsageMetricDto;

  @ApiProperty({ type: UsageMetricDto })
  integrations!: UsageMetricDto;
}

export class BillingUsageDto {
  @ApiProperty({ enum: ['FREE', ...paidPlans] })
  plan!: string;

  @ApiProperty({ type: UsagePeriodDto })
  period!: UsagePeriodDto;

  @ApiProperty({ type: UsageMetricsDto })
  metrics!: UsageMetricsDto;
}
