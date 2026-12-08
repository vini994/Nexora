/** A bounded snapshot page. Null means there are no more records. */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface MoneyAmount {
  /** Decimal string in major currency units. */
  amount: string;
  currency: 'USD';
}

export const DashboardProjectStatuses = [
  'PLANNING',
  'ACTIVE',
  'ON_HOLD',
  'COMPLETED',
  'ARCHIVED',
] as const;
export const DashboardTaskStatuses = [
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'DONE',
  'CANCELLED',
] as const;
export const DashboardRunStatuses = [
  'QUEUED',
  'PLANNING',
  'WAITING_FOR_APPROVAL',
  'EXECUTING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
] as const;
export const DashboardSortOrders = ['newest', 'oldest'] as const;

export interface DashboardTask {
  id: string;
  projectId: string;
  title: string;
  status: (typeof DashboardTaskStatuses)[number];
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  version: number;
  dueAt: string | null;
  assigneeId: string | null;
  parentTaskId: string | null;
  isMilestone: boolean;
}

export interface TaskCounts {
  total: number;
  done: number;
  cancelled: number;
  blocked: number;
  overdue: number;
}

export interface DashboardHealth {
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  score: number;
  analyzedAt: string;
}
