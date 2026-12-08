// Generated from the server OpenAPI document by pnpm openapi:generate.
export interface Schemas {
  AccountEmailDto: { email: string };
  AddMemberDto: { email: string; role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' };
  AgentRunOptionsDto: { autoApproveLowRisk?: boolean; maxSteps?: number };
  AnalyzeProjectRiskRequestDto: { includeAiSignals?: boolean };
  ApiErrorResponse: {
    error: {
      code: string;
      message: string;
      details?: unknown;
      validation?: Array<{ field: string; constraints: Array<string> }>;
    };
    meta: { requestId: string; timestamp: string; path: string; statusCode: number };
  };
  ApproveActionRequestDto: { approved: boolean; rejectionReason?: string };
  AssignTaskDto: { version: number; assigneeId?: Record<string, never> | null };
  AttachRecordingDto: { recordingUrl: string };
  BillingPlanDto: {
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
    features: Array<'AI' | 'AGENTS' | 'INTEGRATIONS' | 'DOCUMENTS'>;
    members: number;
    projects: number;
    documentBytes: number;
    aiTokens: number;
    agentRuns: number;
    integrations: number;
  };
  BillingSessionDto: { id: string; url: string | null; provider: 'local' | 'stripe' };
  BillingUsageDto: {
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
    period: Schemas['UsagePeriodDto'];
    metrics: Schemas['UsageMetricsDto'];
  };
  ChangeTaskStatusDto: {
    version: number;
    status: 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
  };
  CheckoutDto: { plan: 'PRO' | 'ENTERPRISE' };
  CompletePasswordResetDto: { password: string; token: string };
  ConvertActionItemDto: { projectId?: string; priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' };
  CreateAgentRunRequestDto: {
    defer?: boolean;
    prompt: string;
    title?: string;
    projectId?: string;
    options?: Schemas['Wire15'];
  };
  CreateAutomationRuleRequestDto: {
    name: string;
    trigger:
      | 'TASK_OVERDUE'
      | 'PROJECT_RISK_HIGH'
      | 'APPROVAL_REQUESTED'
      | 'TASK_BLOCKED'
      | 'TASK_ASSIGNED';
    conditions?: Schemas['Wire12'];
    action: 'NOTIFY_OWNER' | 'NOTIFY_MANAGER' | 'NOTIFY_APPROVER' | 'NOTIFY_ASSIGNEE';
    actionConfig?: Schemas['Wire12'];
    enabled?: boolean;
  };
  CreateCommentDto: {
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    content: string;
    mentionedUserIds?: Array<string>;
  };
  CreateDependencyDto: {
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
  CreateMeetingDto: {
    title: string;
    description?: string;
    projectId?: string;
    scheduledAt?: string;
    durationSeconds?: number;
  };
  CreateProjectDto: {
    name: string;
    slug?: string;
    description?: string;
    status?: 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
  };
  CreateTaskDto: {
    projectId: string;
    parentTaskId?: string;
    title: string;
    description?: string;
    status?: 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId?: string;
    startDate?: string;
    dueDate?: string;
    estimatedHours?: number;
    actualHours?: number;
  };
  CreateTenantDto: { name: string; slug?: string };
  CreateUploadUrlDto: {
    projectId: string;
    name: string;
    mimeType:
      | 'application/pdf'
      | 'text/plain'
      | 'text/markdown'
      | 'application/json'
      | 'text/csv'
      | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      | 'image/png'
      | 'image/jpeg';
    sizeBytes: number;
  };
  DeletionDto: { slug: string; password: string };
  ExecuteApprovedActionRequestDto: { input?: Schemas['Wire12'] };
  IdentityTokenDto: { token: string };
  IntegrationResponseDto: {
    id: string;
    tenantId: string;
    provider: 'GITHUB' | 'GOOGLE_CALENDAR';
    status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR' | 'SYNCING';
    externalAccountId?: Record<string, never> | null;
    metadata: Record<string, never>;
    createdAt: string;
    updatedAt: string;
  };
  InviteMemberDto: { role: 'MANAGER' | 'MEMBER' | 'VIEWER'; email: string };
  InvoiceMetadataDto: {
    id: string;
    number: string | null;
    status: string | null;
    currency: string;
    amountDue: number;
    amountPaid: number;
    createdAt: string;
  };
  LivenessDto: { status: string; service: string; timestamp: string; uptimeSeconds: number };
  LoginDto: { email: string; password: string; tenantId?: string };
  OAuthCallbackBodyDto: { code: string; state: string; redirectUri?: string };
  Object: Record<string, never>;
  ProjectVersionDto: { version: number };
  ProposeMitigationDto: {
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    dueDate?: string;
    assigneeId?: Record<string, never> | null;
  };
  RagQueryRequestDto: {
    query: string;
    projectId?: string;
    maxTokens?: number;
    temperature?: number;
  };
  ReadinessDto: {
    status: 'ready' | 'not_ready';
    service: string;
    timestamp: string;
    checks: Record<string, never>;
  };
  RegisterDto: {
    email: string;
    password: string;
    name: string;
    tenantName?: string;
    tenantSlug?: string;
  };
  RejectApprovalRequestDto: { reason?: string };
  RetentionDto: { deletedDocumentRetentionDays: Record<string, never> | null };
  ReviewInsightDto: {
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    feedback?: string;
  };
  SimulateBillingDto: {
    action:
      | 'ACTIVATE'
      | 'CHANGE_PLAN'
      | 'PAYMENT_FAILED'
      | 'PAYMENT_RECOVERED'
      | 'SCHEDULE_CANCEL'
      | 'CANCEL'
      | 'RENEW';
    plan?: 'PRO' | 'ENTERPRISE';
    checkoutId?: string;
  };
  SubscriptionDto: {
    provider: 'local' | 'stripe' | null;
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
    effectivePlan: 'FREE' | 'PRO' | 'ENTERPRISE';
    status:
      'INCOMPLETE' | 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'UNPAID' | 'PAUSED' | 'CANCELED' | null;
    periodStart: string | null;
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    graceEndsAt: string | null;
  };
  SwitchTenantDto: { tenantId: string };
  SyncIntegrationBodyDto: { fullResync?: boolean };
  TaskVersionDto: { version: number };
  UpdateCommentDto: { content: string; version: number };
  UpdateMeetingDto: {
    title?: string;
    description?: string;
    scheduledAt?: string;
    durationSeconds?: number;
    status?:
      | 'SCHEDULED'
      | 'IN_PROGRESS'
      | 'COMPLETED'
      | 'PROCESSING'
      | 'PROCESSED'
      | 'FAILED'
      | 'CANCELLED';
  };
  UpdateMemberRoleDto: { role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' };
  UpdateNotificationPreferencesDto: {
    emailEnabled?: boolean;
    inAppEnabled?: boolean;
    digestFrequency?: 'DAILY' | 'WEEKLY' | 'NEVER';
    timeZone?: string;
    mutedTypes?: Array<
      | 'TASK_ASSIGNED'
      | 'TASK_DUE_SOON'
      | 'DAILY_DIGEST'
      | 'WEEKLY_PROJECT_HEALTH'
      | 'TASK_OVERDUE'
      | 'TASK_BLOCKED'
      | 'MENTION'
      | 'MEETING_ACTION_ITEM'
      | 'APPROVAL_REQUESTED'
      | 'AGENT_COMPLETED'
      | 'INTEGRATION_ERROR'
      | 'PROJECT_RISK'
      | 'BILLING_UPDATE'
    >;
  };
  UpdateProfileDto: { name?: string; avatarUrl?: string };
  UpdateProjectDto: {
    version: number;
    name?: string;
    description?: string;
    status?: 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
  };
  UpdateTaskDto: {
    version: number;
    title?: string;
    description?: string;
    status?: 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId?: Record<string, never> | null;
    startDate?: string;
    dueDate?: string;
    estimatedHours?: number;
    actualHours?: number;
  };
  UpdateTenantAiBudgetRequestDto: {
    monthlyTokenBudget?: number;
    monthlyCostBudget?: number;
    hardLimitEnabled?: boolean;
  };
  UpsertProjectMemberDto: { userId: string; role: 'OWNER' | 'EDITOR' | 'COMMENTER' | 'VIEWER' };
  UsageMetricDto: { used: string; limit: number; overLimit: boolean };
  UsageMetricsDto: {
    members: Schemas['UsageMetricDto'];
    projects: Schemas['UsageMetricDto'];
    documentBytes: Schemas['UsageMetricDto'];
    aiTokens: Schemas['UsageMetricDto'];
    agentRuns: Schemas['UsageMetricDto'];
    integrations: Schemas['UsageMetricDto'];
  };
  UsagePeriodDto: { start: string; end: string };
  Wire1: { status: 'ok'; service: string; timestamp: string; uptimeSeconds: number };
  Wire10: { goal: string; thought: string; steps: Array<Schemas['Wire11']> };
  Wire100: { items: Array<Schemas['Wire85']>; nextCursor: string | null; kind: 'nodes' };
  Wire101: { items: Array<Schemas['Wire97']>; nextCursor: string | null; kind: 'edges' };
  Wire102: {
    generatedAt: string;
    tasks: Schemas['Wire103'];
    deadlines: Array<Schemas['Wire85']>;
    meetings: Array<Schemas['Wire87']>;
    notifications: Array<Schemas['Wire104']>;
    mentions: Array<Schemas['Wire104']>;
  };
  Wire103: { items: Array<Schemas['Wire85']>; nextCursor: string | null };
  Wire104: {
    projectId: string | null;
    createdAt: string;
    type:
      | 'MENTION'
      | 'TASK_ASSIGNED'
      | 'TASK_OVERDUE'
      | 'TASK_DUE_SOON'
      | 'DAILY_DIGEST'
      | 'WEEKLY_PROJECT_HEALTH'
      | 'TASK_BLOCKED'
      | 'MEETING_ACTION_ITEM'
      | 'APPROVAL_REQUESTED'
      | 'AGENT_COMPLETED'
      | 'INTEGRATION_ERROR'
      | 'PROJECT_RISK'
      | 'BILLING_UPDATE';
    id: string;
    entityType: string;
    entityId: string;
    title: string;
    body: string;
  };
  Wire105: { items: Array<Schemas['Wire106']>; nextCursor: string | null };
  Wire106: {
    estimatedCost: Schemas['Wire107'];
    createdAt: string;
    updatedAt: string;
    status:
      | 'QUEUED'
      | 'PLANNING'
      | 'WAITING_FOR_APPROVAL'
      | 'EXECUTING'
      | 'COMPLETED'
      | 'FAILED'
      | 'CANCELLED'
      | 'EXPIRED';
    id: string;
    userId: string;
    projectId: string | null;
    title: string;
    currentStep: number;
    totalSteps: number;
    totalTokens: number;
  };
  Wire107: { amount: string; currency: 'USD' };
  Wire108: { items: Array<Schemas['Wire109']>; nextCursor: string | null };
  Wire109: {
    projectId: string | null;
    status: 'PENDING';
    requestedAt: string;
    expiresAt: string;
    id: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    toolName: string;
    agentRunId: string;
  };
  Wire11: {
    stepIndex: number;
    toolName: string;
    description: string;
    input: Schemas['Wire12'];
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    requiresApproval: boolean;
    idempotencyKey: string;
  };
  Wire110: {
    scope: 'TENANT' | 'PERSONAL';
    from: string;
    until: string;
    records: number;
    tokens: number;
    estimatedCost: Schemas['Wire107'];
    byModel: Array<Schemas['Wire111']>;
  };
  Wire111: { provider: string; model: string; tokens: number; estimatedCost: Schemas['Wire107'] };
  Wire112: {
    documentId: string;
    uploadUrl: string;
    requiredHeaders?: Schemas['Wire113'];
    storageKey: string;
    expiresInSeconds: number;
  };
  Wire113: { [key: string]: string };
  Wire114: {
    projectId: string;
    name: string;
    mimeType:
      | 'application/pdf'
      | 'text/plain'
      | 'text/markdown'
      | 'application/json'
      | 'text/csv'
      | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      | 'image/png'
      | 'image/jpeg';
    sizeBytes: number;
  };
  Wire115: {
    id: string;
    tenantId: string;
    projectId: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    storageKey: string;
    status: 'FAILED' | 'PROCESSING' | 'PROCESSED' | 'UPLOADING' | 'UPLOADED';
    createdAt: string;
  };
  Wire116: { items: Array<Schemas['Wire117']>; nextCursor: string | null; hasMore: boolean };
  Wire117: {
    id: string;
    tenantId: string;
    projectId: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    storageKey: string;
    uploadedBy: string;
    status: 'FAILED' | 'PROCESSING' | 'PROCESSED' | 'UPLOADING' | 'UPLOADED';
    errorReason?: string | null;
    chunkCount?: number;
    createdAt: string;
    updatedAt: string;
  };
  Wire118: {
    documentId: string;
    downloadUrl: string;
    expiresInSeconds: number;
    fileName: string;
    mimeType: string;
  };
  Wire119: { success: boolean };
  Wire12: { [key: string]: unknown };
  Wire120: {
    id: string;
    documentId: string;
    chunkIndex: number;
    content: string;
    tokenCount: number;
    metadata?: Schemas['Wire12'] | null;
    createdAt: string;
  };
  Wire121: { deletedDocumentRetentionDays: number | null };
  Wire122: { deletedDocumentRetentionDays: number | null };
  Wire123: { deletedDocumentRetentionDays: number | null };
  Wire124: {
    collection: 'memberships' | 'comments' | 'projects' | 'tasks' | 'documents' | 'meetings';
    records:
      | Array<Schemas['Wire125']>
      | Array<Schemas['Wire126']>
      | Array<Schemas['Wire127']>
      | Array<Schemas['Wire128']>
      | Array<Schemas['Wire129']>
      | Array<Schemas['Wire131']>;
    next: string | null;
  };
  Wire125: {
    status: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
    id: string;
    tenantId: string;
    createdAt: string;
    name: string;
    version: number;
    description: string | null;
    updatedAt: string;
    slug: string;
    deletedAt: string | null;
    ownerId: string;
    createdBy: string;
  };
  Wire126: {
    status: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
    id: string;
    tenantId: string;
    createdAt: string;
    version: number;
    projectId: string;
    title: string;
    description: string | null;
    updatedAt: string;
    deletedAt: string | null;
    createdBy: string;
    isMilestone: boolean;
    parentTaskId: string | null;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId: string | null;
    startDate: string | null;
    dueDate: string | null;
    estimatedHours: number | null;
    actualHours: number | null;
  };
  Wire127: {
    id: string;
    tenantId: string;
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    createdAt: string;
    version: number;
    updatedAt: string;
    content: string;
    deletedAt: string | null;
    authorId: string;
  };
  Wire128: {
    status:
      | 'COMPLETED'
      | 'FAILED'
      | 'CANCELLED'
      | 'IN_PROGRESS'
      | 'SCHEDULED'
      | 'PROCESSING'
      | 'PROCESSED';
    id: string;
    tenantId: string;
    createdAt: string;
    projectId: string | null;
    title: string;
    description: string | null;
    updatedAt: string;
    deletedAt: string | null;
    createdBy: string;
    scheduledAt: string | null;
    durationSeconds: number | null;
    transcriptId: string | null;
    errorReason: string | null;
  };
  Wire129: {
    user: Schemas['Wire130'];
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire13: {
    id: string;
    agentRunId: string;
    stepIndex: number;
    toolName: string;
    input: Schemas['Wire12'];
    output: unknown;
    status:
      | 'EXECUTING'
      | 'COMPLETED'
      | 'FAILED'
      | 'PENDING'
      | 'WAITING_APPROVAL'
      | 'APPROVED'
      | 'REJECTED'
      | 'SKIPPED';
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    requiresApproval: boolean;
    idempotencyKey: string;
    approvedBy: string | null;
    approvedAt: string | null;
    rejectionReason: string | null;
    error: string | null;
    latencyMs: number;
    createdAt: string;
    updatedAt: string;
  };
  Wire130: { name: string; email: string };
  Wire131: {
    sizeBytes: string;
    status: 'FAILED' | 'PROCESSING' | 'PROCESSED' | 'UPLOADING' | 'UPLOADED';
    id: string;
    createdAt: string;
    name: string;
    projectId: string;
    deletedAt: string | null;
    mimeType: string;
    uploadedBy: string;
  };
  Wire132: { scheduledAt: string };
  Wire133: { slug: string; password: string };
  Wire134: {
    id: string;
    tenantId: string;
    provider: 'GITHUB' | 'GOOGLE_CALENDAR';
    status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR' | 'SYNCING';
    externalAccountId?: string | null;
    metadata: Schemas['Wire12'];
    createdAt: string;
    updatedAt: string;
  };
  Wire135: { authorizationUrl: string; state: string };
  Wire136: { code: string; state: string; redirectUri?: string };
  Wire137: { syncedCount: number; nextCursor?: string; hasMore: boolean };
  Wire138: { fullResync?: boolean };
  Wire139: { success: boolean };
  Wire14: {
    defer?: boolean;
    prompt: string;
    title?: string;
    projectId?: string;
    options?: Schemas['Wire15'];
  };
  Wire140: { success: boolean };
  Wire141: { status: string; deliveryId?: string; eventsProcessed?: number };
  Wire142: {
    status: 'FAILED' | 'CANCELLED' | 'PENDING' | 'RUNNING' | 'SUCCEEDED';
    result: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    id: string;
    createdAt: string;
    kind: string;
    scheduledAt: string;
    attempts: number;
    maxAttempts: number;
    timeoutMs: number;
    leaseExpiresAt: string | null;
    lastStartedAt: string | null;
    finishedAt: string | null;
    failureCode: string | null;
    failureMessage: string | null;
    manualRetries: number;
  };
  Wire143: {
    id: string;
    tenantId: string;
    projectId?: string | null;
    title: string;
    description?: string | null;
    scheduledAt?: string | null;
    durationSeconds?: number | null;
    status:
      | 'COMPLETED'
      | 'FAILED'
      | 'CANCELLED'
      | 'IN_PROGRESS'
      | 'SCHEDULED'
      | 'PROCESSING'
      | 'PROCESSED';
    recordingUrl?: string | null;
    transcriptId?: string | null;
    errorReason?: string | null;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
    transcript?: Schemas['Wire144'] | null;
    decisions?: Array<Schemas['Wire146']>;
    actionItems?: Array<Schemas['Wire147']>;
    risks?: Array<Schemas['Wire148']>;
  };
  Wire144: {
    id: string;
    rawText?: string | null;
    language?: string | null;
    durationSeconds?: number | null;
    wordCount?: number | null;
    status: 'COMPLETED' | 'FAILED' | 'PENDING' | 'PROCESSING';
    segments?: Array<Schemas['Wire145']>;
    createdAt: string;
    updatedAt: string;
  };
  Wire145: {
    id: string;
    segmentIndex: number;
    speaker?: string | null;
    startTime: number;
    endTime: number;
    text: string;
    confidence?: number | null;
    createdAt: string;
  };
  Wire146: {
    id: string;
    title: string;
    description?: string | null;
    context?: string | null;
    confidence?: number | null;
    createdAt: string;
  };
  Wire147: {
    id: string;
    title: string;
    description?: string | null;
    ownerName?: string | null;
    ownerId?: string | null;
    deadline?: string | null;
    status: 'PENDING' | 'DISMISSED' | 'CONVERTED';
    taskId?: string | null;
    createdAt: string;
  };
  Wire148: {
    id: string;
    title: string;
    description?: string | null;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    mitigation?: string | null;
    createdAt: string;
  };
  Wire149: {
    title: string;
    description?: string;
    projectId?: string;
    scheduledAt?: string;
    durationSeconds?: number;
  };
  Wire15: { autoApproveLowRisk?: boolean; maxSteps?: number };
  Wire150: { items: Array<Schemas['Wire143']>; total: number; nextCursor: string | null };
  Wire151: {
    title?: string;
    description?: string;
    scheduledAt?: string;
    durationSeconds?: number;
    status?:
      | 'COMPLETED'
      | 'FAILED'
      | 'CANCELLED'
      | 'IN_PROGRESS'
      | 'SCHEDULED'
      | 'PROCESSING'
      | 'PROCESSED';
  };
  Wire152: { deleted: boolean };
  Wire153: { recordingUrl: string };
  Wire154: { actionItem: unknown; task: unknown };
  Wire155: { projectId?: string; priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' };
  Wire156: {
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    user: Schemas['Wire157'];
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire157: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    name: string;
    email: string;
    avatarUrl: string | null;
  };
  Wire158: {
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire159: { email: string; role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' };
  Wire16: { runs: Array<Schemas['Wire9']>; total: number; nextCursor: string | null };
  Wire160: { role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' };
  Wire161: { removed: boolean; id: string };
  Wire162: {
    total: number;
    limit: number;
    offset: number;
    items: Array<Schemas['Wire163']>;
    nextCursor: string | null;
  };
  Wire163: {
    type:
      | 'MENTION'
      | 'TASK_ASSIGNED'
      | 'TASK_OVERDUE'
      | 'TASK_DUE_SOON'
      | 'DAILY_DIGEST'
      | 'WEEKLY_PROJECT_HEALTH'
      | 'TASK_BLOCKED'
      | 'MEETING_ACTION_ITEM'
      | 'APPROVAL_REQUESTED'
      | 'AGENT_COMPLETED'
      | 'INTEGRATION_ERROR'
      | 'PROJECT_RISK'
      | 'BILLING_UPDATE';
    id: string;
    tenantId: string;
    entityType: string;
    entityId: string;
    createdAt: string;
    userId: string;
    projectId: string | null;
    title: string;
    body: string;
    inApp: boolean;
    readAt: string | null;
  };
  Wire164: { count: number };
  Wire165: { updatedCount: number };
  Wire166: {
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    emailEnabled: boolean;
    inAppEnabled: boolean;
    timeZone: string;
    digestFrequency: 'DAILY' | 'WEEKLY' | 'NEVER';
    mutedTypes: Array<
      | 'MENTION'
      | 'TASK_ASSIGNED'
      | 'TASK_OVERDUE'
      | 'TASK_DUE_SOON'
      | 'DAILY_DIGEST'
      | 'WEEKLY_PROJECT_HEALTH'
      | 'TASK_BLOCKED'
      | 'MEETING_ACTION_ITEM'
      | 'APPROVAL_REQUESTED'
      | 'AGENT_COMPLETED'
      | 'INTEGRATION_ERROR'
      | 'PROJECT_RISK'
      | 'BILLING_UPDATE'
    >;
  };
  Wire167: {
    emailEnabled?: boolean;
    inAppEnabled?: boolean;
    digestFrequency?: 'DAILY' | 'WEEKLY' | 'NEVER';
    timeZone?: string;
    mutedTypes?: Array<
      | 'MENTION'
      | 'TASK_ASSIGNED'
      | 'TASK_OVERDUE'
      | 'TASK_DUE_SOON'
      | 'DAILY_DIGEST'
      | 'WEEKLY_PROJECT_HEALTH'
      | 'TASK_BLOCKED'
      | 'MEETING_ACTION_ITEM'
      | 'APPROVAL_REQUESTED'
      | 'AGENT_COMPLETED'
      | 'INTEGRATION_ERROR'
      | 'PROJECT_RISK'
      | 'BILLING_UPDATE'
    >;
  };
  Wire168: {
    id: string;
    tenantId: string;
    action: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    createdBy: string;
    trigger: string;
    conditions: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    actionConfig: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    enabled: boolean;
  };
  Wire169: {
    name: string;
    trigger: string;
    conditions?: Schemas['Wire12'];
    action: string;
    actionConfig?: Schemas['Wire12'];
    enabled?: boolean;
  };
  Wire17: { approved: boolean; rejectionReason?: string };
  Wire170: {
    hasContent: boolean;
    subject: string;
    html: string;
    text: string;
    unreadNotificationsCount: number;
    overdueTasksCount: number;
    pendingApprovalsCount: number;
  };
  Wire171: {
    projectId: string;
    projectName: string;
    subject: string;
    html: string;
    text: string;
    healthScore: number;
    totalTasks: number;
    completedTasks: number;
    overdueTasks: number;
    activeRisksCount: number;
  };
  Wire172: { id: string; version: number; status: 'QUEUED' | 'FAILED' | 'READY' };
  Wire173: {
    id: string;
    currentVersion: number;
    version: number;
    history: Array<Schemas['Wire174']>;
    status: 'QUEUED' | 'FAILED' | 'READY';
    failureCode: string | null;
    approval: Schemas['Wire175'] | null;
    appliedVersion: number | null;
    result: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    content: Schemas['Wire176'] | null;
    evidence: Array<Schemas['Wire181']>;
    preview: Schemas['Wire182'] | null;
    analysis: Schemas['Wire187'] | null;
  };
  Wire174: {
    status: 'QUEUED' | 'FAILED' | 'READY';
    createdAt: string;
    version: number;
    approvedAt: string | null;
    createdBy: string;
  };
  Wire175: { by: string | null; at: string; expiresAt: string | null; stale: boolean };
  Wire176: {
    name: string;
    summary: string;
    requirements: Array<Schemas['Wire177']>;
    ambiguities: Array<string>;
    assumptions: Array<string>;
    constraints: Array<string>;
    deliverables: Array<string>;
    acceptanceCriteria: Array<string>;
    milestones: Array<Schemas['Wire178']>;
    tasks: Array<Schemas['Wire179']>;
    dependencies: Array<Schemas['Wire180']>;
  };
  Wire177: { id: string; description: string; sources: Array<string> };
  Wire178: { id: string; title: string; criteria: Array<string> };
  Wire179: {
    id: string;
    milestoneId: string;
    parentId: string | null;
    title: string;
    description: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    effortHours: number;
    skill: string | null;
    requirements: Array<string>;
    rationale: string;
    sources: Array<string>;
    acceptanceCriteria: Array<string>;
  };
  Wire18: { approvals: Array<Schemas['Wire19']>; total: number; nextCursor: string | null };
  Wire180: { before: string; after: string; rationale: string; sources: Array<string> };
  Wire181: {
    id: string;
    kind: 'DOCUMENT' | 'BRIEF' | 'CONTEXT';
    entityId?: string;
    updatedAt?: string;
  };
  Wire182: {
    project: Schemas['Wire183'];
    ownerId: string;
    milestones: Array<Schemas['Wire184']>;
    tasks: Array<Schemas['Wire185']>;
    dependencies: Array<Schemas['Wire186']>;
  };
  Wire183: { name: string; slug: string; description: string; status: 'PLANNING' };
  Wire184: {
    key: string;
    title: string;
    description: string;
    status: string;
    priority: 'MEDIUM';
    assigneeId: null;
    estimatedHours: number;
  };
  Wire185: {
    key: string;
    parentKey: string | null;
    milestoneKey: string;
    title: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    status: string;
    assigneeId: null;
    estimatedHours: number;
    description: string;
  };
  Wire186: { before: string; after: string; type: string };
  Wire187: {
    creationOrder: Array<string>;
    order: Array<string>;
    criticalPath: Array<string>;
    criticalHours: number;
    totalEffortHours: number;
    impossibleDeadline: boolean;
  };
  Wire188: {
    similar: Array<Schemas['Wire189']>;
    suggestedOwners: Array<Schemas['Wire191']>;
    id: string;
    currentVersion: number;
    version: number;
    history: Array<Schemas['Wire174']>;
    status: 'QUEUED' | 'FAILED' | 'READY';
    failureCode: string | null;
    approval: Schemas['Wire175'] | null;
    appliedVersion: number | null;
    result: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    content: Schemas['Wire176'] | null;
    evidence: Array<Schemas['Wire181']>;
    preview: Schemas['Wire182'] | null;
    analysis: Schemas['Wire187'] | null;
  };
  Wire189: { task: string; matches: Array<Schemas['Wire190']> };
  Wire19: {
    id: string;
    tenantId: string;
    agentRunId: string;
    toolName: string;
    input: Schemas['Wire12'];
    inputHash: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    status: 'CANCELLED' | 'EXPIRED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXECUTED';
    requestedAt: string;
    expiresAt: string;
    createdAt: string;
    updatedAt: string;
    actionId?: string | null;
    approvedBy?: string | null;
    approvedAt?: string | null;
    rejectionReason?: string | null;
  };
  Wire190: { id: string; title: string; projectId?: string | null; score: number };
  Wire191: {
    task: string;
    userId: string;
    skill: string | null;
    assignedHours: number;
    declaredCapacityHours: number;
    remainingHours: number;
  };
  Wire192: {
    from: number;
    to: number;
    added: Array<Schemas['Wire179']>;
    removed: Array<Schemas['Wire179']>;
    changed: Array<Schemas['Wire193']>;
    sections: Array<string>;
  };
  Wire193: { before: Schemas['Wire179']; after: Schemas['Wire179'] };
  Wire194: { id: string; version: number; status: string };
  Wire195: { id: string; version: number; approvedAt: string; expiresAt: string };
  Wire196: { projectId: string; taskIds: Schemas['Wire197']; milestoneTaskIds: Schemas['Wire197'] };
  Wire197: { [key: string]: string };
  Wire198: {
    name: string;
    slug?: string;
    description?: string;
    status?: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
  };
  Wire199: { items: Array<Schemas['Wire125']>; nextCursor: string | null; hasMore: boolean };
  Wire2: {
    status: 'ready' | 'not_ready';
    service: string;
    timestamp: string;
    checks: Schemas['Wire3'];
  };
  Wire20: { reason?: string };
  Wire200: {
    version: number;
    name?: string;
    description?: string;
    status?: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
  };
  Wire201: { version: number };
  Wire202: {
    user: Schemas['Wire203'];
    id: string;
    createdAt: string;
    userId: string;
    projectId: string;
    updatedAt: string;
    role: 'OWNER' | 'VIEWER' | 'EDITOR' | 'COMMENTER';
  };
  Wire203: { id: string; name: string; email: string; avatarUrl: string | null };
  Wire204: {
    id: string;
    createdAt: string;
    userId: string;
    projectId: string;
    updatedAt: string;
    role: 'OWNER' | 'VIEWER' | 'EDITOR' | 'COMMENTER';
  };
  Wire205: { userId: string; role: 'OWNER' | 'VIEWER' | 'EDITOR' | 'COMMENTER' };
  Wire206: { removed: boolean; projectId: string; userId: string };
  Wire207: {
    items: Array<Schemas['Wire208']>;
    total: number;
    mode: 'hybrid' | 'keyword' | 'vector';
    nextCursor?: string | null;
    hasMore: boolean;
    tookMs: number;
  };
  Wire208: {
    id: string;
    entityType:
      | 'TASK'
      | 'PROJECT'
      | 'MEETING'
      | 'DOCUMENT'
      | 'COMMENT'
      | 'DECISION'
      | 'ACTION_ITEM'
      | 'INTEGRATION_ACTIVITY';
    title: string;
    content: string;
    snippet?: string;
    projectId?: string | null;
    projectName?: string | null;
    authorId?: string | null;
    authorName?: string | null;
    status?: string | null;
    score: number;
    keywordScore?: number;
    vectorScore?: number;
    createdAt: string;
    updatedAt?: string;
    metadata?: Schemas['Wire12'];
  };
  Wire209: {
    projectId: string;
    parentTaskId?: string;
    title: string;
    description?: string;
    status?: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId?: string;
    startDate?: string;
    dueDate?: string;
    estimatedHours?: number;
    actualHours?: number;
  };
  Wire21: { approvalId: string; toolName: string; status: string; output: unknown };
  Wire210: { items: Array<Schemas['Wire126']>; nextCursor: string | null; hasMore: boolean };
  Wire211: { hasCycle: boolean; order: Array<string> };
  Wire212: {
    subtasks: Array<Schemas['Wire126']>;
    status: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
    id: string;
    tenantId: string;
    createdAt: string;
    version: number;
    projectId: string;
    title: string;
    description: string | null;
    updatedAt: string;
    deletedAt: string | null;
    createdBy: string;
    isMilestone: boolean;
    parentTaskId: string | null;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId: string | null;
    startDate: string | null;
    dueDate: string | null;
    estimatedHours: number | null;
    actualHours: number | null;
  };
  Wire213: {
    version: number;
    title?: string;
    description?: string;
    status?: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId?: string | null;
    startDate?: string;
    dueDate?: string;
    estimatedHours?: number;
    actualHours?: number;
  };
  Wire214: { version: number; assigneeId?: string | null };
  Wire215: {
    version: number;
    status: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
  };
  Wire216: { archived: boolean; id: string };
  Wire217: { version: number };
  Wire218: {
    id: string;
    tenantId: string;
    createdAt: string;
    createdBy: string;
    sourceTaskId: string;
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
  Wire219: {
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
  Wire22: { input?: Schemas['Wire12'] };
  Wire220: { removed: boolean; id: string };
  Wire221: { taskId: string; direct: Array<Schemas['Wire218']>; upstream: Schemas['Wire222'] };
  Wire222: { taskIds: Array<string>; depths: Schemas['Wire223'] };
  Wire223: { [key: string]: number };
  Wire224: { taskId: string; direct: Array<Schemas['Wire218']>; downstream: Schemas['Wire225'] };
  Wire225: { taskIds: Array<string>; depths: Schemas['Wire223'] };
  Wire226: {
    taskId: string;
    directBlockedCount: number;
    totalImpactedCount: number;
    maxDepth: number;
    impactedTaskIds: Array<string>;
    depths: Schemas['Wire223'];
    topologicalOrder: Array<string>;
  };
  Wire227: { tenant: Schemas['Wire228']; membership: Schemas['Wire158']; accessToken: string };
  Wire228: {
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
    id: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    slug: string;
    deletionScheduledAt: string | null;
    deletedDocumentRetentionDays: number | null;
  };
  Wire229: { name: string; slug?: string };
  Wire23: { tools: Array<Schemas['Wire24']> };
  Wire230: {
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
    id: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    slug: string;
  };
  Wire231: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    emailVerifiedAt: string | null;
    email: string;
    avatarUrl: string | null;
    memberships: Array<Schemas['Wire232']>;
  };
  Wire232: {
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenant: Schemas['Wire233'];
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire233: { status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED'; id: string; name: string; slug: string };
  Wire234: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    name: string;
    updatedAt: string;
    email: string;
    avatarUrl: string | null;
  };
  Wire235: { name?: string; avatarUrl?: string };
  Wire236: {
    projectId: string;
    stale: boolean;
    snapshot: null;
    insights: Array<unknown>;
    revision?: unknown;
  };
  Wire237: {
    projectId: string;
    revision: number;
    stale: boolean;
    snapshot: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    insights: Array<Schemas['Wire238']>;
  };
  Wire238: {
    recommendations: Array<Schemas['Wire239']> | Array<Schemas['Wire240'] | Schemas['Wire241']>;
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    id: string;
    tenantId: string;
    projectId: string;
    updatedAt: string;
    kind: string;
    revision: number;
    key: string;
    present: boolean;
    details: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    lastNotifiedAt: string | null;
  };
  Wire239: { type: string; taskId?: string; reason: string };
  Wire24: {
    name: string;
    description: string;
    requiredPermission: string;
    riskLevel: string;
    requiresApproval: boolean;
  };
  Wire240: { type: string; taskId?: string; suggestedPriority: string; steps?: unknown };
  Wire241: { type: string; taskId?: string; steps: Array<string>; suggestedPriority?: unknown };
  Wire242: { taskId: string; stale: boolean; impact: Schemas['Wire243'] | null };
  Wire243: {
    taskId: string;
    affected: Array<string>;
    criticalPath: Array<string>;
    criticalHours: number | null;
    delayHours: number | null;
    milestones: Array<string>;
    confidence: 'LOW' | 'MEDIUM' | 'HIGH';
    assumptions: Array<string>;
  };
  Wire244: { stale: boolean; items: Array<Schemas['Wire238']> };
  Wire245: {
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    id: string;
    tenantId: string;
    projectId: string;
    updatedAt: string;
    kind: string;
    revision: number;
    key: string;
    present: boolean;
    details: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    lastNotifiedAt: string | null;
  };
  Wire246: {
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    feedback?: string;
  };
  Wire247: {
    runId: string;
    approvalId: string;
    status: 'CANCELLED' | 'EXPIRED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXECUTED';
  };
  Wire248: {
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    dueDate?: string;
    assigneeId?: string | null;
  };
  Wire249: { projectId: string; integrationId: string };
  Wire25: {
    answer: string;
    intent:
      | 'PROJECT_STATUS'
      | 'TASK_LOOKUP'
      | 'RISK_ANALYSIS'
      | 'MEETING_SUMMARY'
      | 'DOCUMENT_QA'
      | 'GENERAL';
    rewrittenQuery: string;
    citations: Array<Schemas['Wire26']>;
    contextItemsCount: number;
    usage: Schemas['Wire27'];
  };
  Wire26: { entityType: string; entityId: string; title: string; snippet: string; url?: string };
  Wire27: { inputTokens: number; outputTokens: number; totalTokens: number; latencyMs: number };
  Wire28: { query: string; projectId?: string; maxTokens?: number; temperature?: number };
  Wire29: {
    projectId: string;
    overallScore: number;
    overallSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    deterministicSignals: Schemas['Wire12'];
    aiSignals: Schemas['Wire12'];
    risks: Array<Schemas['Wire30']>;
    recommendedAction: string;
    analyzedAt: string;
    id?: string;
  };
  Wire3: { [key: string]: Schemas['Wire4'] };
  Wire30: {
    risk: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    confidence: number;
    evidence: Array<string>;
    affectedEntities: Array<Schemas['Wire31']>;
    recommendedAction: string;
  };
  Wire31: { entityType: string; entityId: string; name: string };
  Wire32: { includeAiSignals?: boolean };
  Wire33: {
    tenantId: string;
    monthlyTokenBudget: number;
    monthlyCostBudget: number;
    currentMonthTokens: number;
    currentMonthCost: number;
    hardLimitEnabled: boolean;
    resetAt: string;
  };
  Wire34: { monthlyTokenBudget?: number; monthlyCostBudget?: number; hardLimitEnabled?: boolean };
  Wire35: {
    nextCursor: string | null;
    records: Array<Schemas['Wire36']>;
    total: number;
    limit: number;
    offset: number;
  };
  Wire36: {
    id: string;
    tenantId: string;
    userId: string | null;
    requestId: string | null;
    provider: string;
    model: string;
    operation: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    latencyMs: number;
    estimatedCost: number;
    createdAt: string;
  };
  Wire37: {
    metadata: unknown;
    id: string;
    tenantId: string | null;
    action: string;
    createdAt: string;
    requestId: string | null;
    actorUserId: string | null;
    targetType: string | null;
    targetId: string | null;
  };
  Wire38: {
    tenantId: string | null;
    user: Schemas['Wire39'];
    activeTenant: Schemas['Wire40'] | null;
    sessionId: string;
    accessToken: string;
    sessionExpiresAt: string;
  };
  Wire39: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    createdAt: string;
    name: string;
    email: string;
    avatarUrl: string | null;
  };
  Wire4: { status: 'up' | 'down' | 'skipped'; latencyMs?: number; message?: string };
  Wire40: { id: string; name: string; slug: string; role: string };
  Wire41: {
    email: string;
    password: string;
    name: string;
    tenantName?: string;
    tenantSlug?: string;
  };
  Wire42: {
    tenantId: string | null;
    user: Schemas['Wire43'];
    activeTenant: Schemas['Wire44'] | null;
    sessionId: string;
    accessToken: string;
    sessionExpiresAt: string;
  };
  Wire43: { id: string; email: string; name: string; avatarUrl: string | null; status: 'ACTIVE' };
  Wire44: {
    id: string;
    name: string;
    slug: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire45: { email: string; password: string; tenantId?: string };
  Wire46: {
    tenantId: string | null;
    sessionId: string;
    accessToken: string;
    sessionExpiresAt: string;
  };
  Wire47: {
    id: string;
    tenantId: string | null;
    createdAt: string;
    expiresAt: string;
    usedAt: string;
  };
  Wire48: { accessToken: string; activeTenant: Schemas['Wire49'] };
  Wire49: {
    id: string;
    name: string;
    slug: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire5: { items: Array<Schemas['Wire6']>; nextCursor?: string | null };
  Wire50: { tenantId: string };
  Wire51: { accepted: boolean };
  Wire52: { email: string };
  Wire53: { password: string; token: string };
  Wire54: { token: string };
  Wire55: { role: 'MANAGER' | 'MEMBER' | 'VIEWER'; email: string };
  Wire56: { tenantId: string };
  Wire57: {
    members: number;
    projects: number;
    documentBytes: number;
    aiTokens: number;
    agentRuns: number;
    integrations: number;
    features: Array<'AI' | 'AGENTS' | 'INTEGRATIONS' | 'DOCUMENTS'>;
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
  };
  Wire58: {
    features: Array<'AI' | 'AGENTS' | 'INTEGRATIONS' | 'DOCUMENTS'>;
    members: number;
    projects: number;
    documentBytes: number;
    aiTokens: number;
    agentRuns: number;
    integrations: number;
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
  };
  Wire59: {
    provider: string | null;
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
    effectivePlan: 'FREE' | 'PRO' | 'ENTERPRISE';
    status:
      'ACTIVE' | 'INCOMPLETE' | 'TRIALING' | 'PAST_DUE' | 'UNPAID' | 'PAUSED' | 'CANCELED' | null;
    periodStart: string | null;
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    graceEndsAt: string | null;
  };
  Wire6: {
    id: string;
    tenantId: string;
    actorType: 'USER' | 'AGENT' | 'SYSTEM' | 'INTEGRATION';
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    createdAt: string;
  };
  Wire60: {
    plan: 'FREE' | 'PRO' | 'ENTERPRISE';
    period: Schemas['Wire61'];
    metrics: Schemas['Wire62'];
  };
  Wire61: { start: string; end: string };
  Wire62: { [key: string]: Schemas['Wire63'] };
  Wire63: { used: string; limit: number; overLimit: boolean };
  Wire64: {
    id: string;
    number: string | null;
    status: string | null;
    currency: string;
    amountDue: number;
    amountPaid: number;
    createdAt: string;
  };
  Wire65: { provider: 'local' | 'stripe'; id: string; url: string | null };
  Wire66: { plan: 'PRO' | 'ENTERPRISE' };
  Wire67: { provider: 'local' | 'stripe'; id: string; url: string | null };
  Wire68: {
    action:
      | 'ACTIVATE'
      | 'CHANGE_PLAN'
      | 'PAYMENT_FAILED'
      | 'PAYMENT_RECOVERED'
      | 'SCHEDULE_CANCEL'
      | 'CANCEL'
      | 'RENEW';
    plan?: 'PRO' | 'ENTERPRISE';
    checkoutId?: string;
  };
  Wire69: { received: boolean };
  Wire7: {
    [key: string]: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
  };
  Wire70: {
    author: Schemas['Wire71'];
    id: string;
    tenantId: string;
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    createdAt: string;
    version: number;
    updatedAt: string;
    content: string;
    deletedAt: string | null;
    authorId: string;
  };
  Wire71: { id: string; name: string; avatarUrl: string | null };
  Wire72: {
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    content: string;
    mentionedUserIds?: Array<string>;
  };
  Wire73: { items: Array<Schemas['Wire74']>; nextCursor: string | null };
  Wire74: {
    content: string;
    author: Schemas['Wire75'];
    id: string;
    tenantId: string;
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    createdAt: string;
    version: number;
    updatedAt: string;
    deletedAt: string | null;
    authorId: string;
  };
  Wire75: { id: string; name: string; avatarUrl: string | null };
  Wire76: {
    author: Schemas['Wire77'];
    id: string;
    tenantId: string;
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    createdAt: string;
    version: number;
    updatedAt: string;
    content: string;
    deletedAt: string | null;
    authorId: string;
  };
  Wire77: { id: string; name: string; avatarUrl: string | null };
  Wire78: { content: string; version: number };
  Wire79: { success: boolean };
  Wire8: {
    length: number;
    [key: string]: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
  };
  Wire80: {
    generatedAt: string;
    projects: Schemas['Wire81'];
    taskCounts: Schemas['Wire84'];
    overdue: Array<Schemas['Wire85']>;
    highRisk: Array<Schemas['Wire86']> | null;
    meetings: Array<Schemas['Wire87']>;
    activity: Array<Schemas['Wire88']>;
    pendingApprovalCount: number | null;
  };
  Wire81: { nextCursor: string | null; items: Array<Schemas['Wire82']> };
  Wire82: {
    updatedAt: string;
    health: Schemas['Wire83'] | null;
    tasks: Schemas['Wire84'];
    status: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
    id: string;
    name: string;
    version: number;
    slug: string;
  };
  Wire83: { severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; score: number; analyzedAt: string };
  Wire84: { total: number; done: number; cancelled: number; blocked: number; overdue: number };
  Wire85: {
    id: string;
    projectId: string;
    title: string;
    status: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    version: number;
    dueAt: string | null;
    assigneeId: string | null;
    parentTaskId: string | null;
    isMilestone: boolean;
  };
  Wire86: { id: string; name: string; health: Schemas['Wire83'] | null };
  Wire87: {
    scheduledAt: string | null;
    status:
      | 'COMPLETED'
      | 'FAILED'
      | 'CANCELLED'
      | 'IN_PROGRESS'
      | 'SCHEDULED'
      | 'PROCESSING'
      | 'PROCESSED';
    id: string;
    projectId: string | null;
    title: string;
    durationSeconds: number | null;
  };
  Wire88: {
    id: string;
    actorType: 'USER' | 'AGENT' | 'SYSTEM' | 'INTEGRATION';
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  };
  Wire89: {
    generatedAt: string;
    project: Schemas['Wire90'];
    completion: Schemas['Wire91'];
    workload: Array<Schemas['Wire92']>;
    milestones: Schemas['Wire93'];
    graph: Schemas['Wire94'];
    healthHistory: Array<Schemas['Wire83']> | null;
    intelligence: Schemas['Wire98'] | null;
  };
  Wire9: {
    id: string;
    tenantId: string;
    userId: string;
    projectId: string | null;
    title: string;
    prompt: string;
    status:
      | 'QUEUED'
      | 'PLANNING'
      | 'WAITING_FOR_APPROVAL'
      | 'EXECUTING'
      | 'COMPLETED'
      | 'FAILED'
      | 'CANCELLED'
      | 'EXPIRED';
    plan: Schemas['Wire10'] | null;
    currentStep: number;
    totalSteps: number;
    totalTokens: number;
    estimatedCost: number;
    error: string | null;
    createdAt: string;
    updatedAt: string;
    actions?: Array<Schemas['Wire13']>;
  };
  Wire90: {
    id: string;
    name: string;
    slug: string;
    status: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
    version: number;
    updatedAt: string;
  };
  Wire91: {
    percent: number;
    total: number;
    done: number;
    cancelled: number;
    blocked: number;
    overdue: number;
  };
  Wire92: { assigneeId: string | null; openTasks: number; estimatedHours: number | null };
  Wire93: { items: Array<Schemas['Wire85']>; truncated: boolean };
  Wire94: { nodes: Schemas['Wire95']; edges: Schemas['Wire96'] };
  Wire95: { items: Array<Schemas['Wire85']>; nextCursor: string | null };
  Wire96: { items: Array<Schemas['Wire97']>; nextCursor: string | null };
  Wire97: {
    id: string;
    sourceTaskId: string;
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
  Wire98: {
    revision: number;
    appliedRevision: number;
    stale: boolean;
    updatedAt: string;
    insights: Array<Schemas['Wire99']>;
  };
  Wire99: {
    updatedAt: string;
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    id: string;
    kind: string;
    revision: number;
  };
}
export interface Operations {
  HealthController_getLive_unversioned: { input: Record<string, never>; output: Schemas['Wire1'] };
  HealthController_getReady_unversioned: { input: Record<string, never>; output: Schemas['Wire2'] };
  ActivityController_list: {
    input: {
      query?: {
        entityType?: string;
        entityId?: string;
        actorId?: string;
        limit?: number;
        cursor?: string;
      };
    };
    output: Schemas['Wire5'];
  };
  AgentsController_listApprovals: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        limit?: number;
        offset?: number;
        status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED' | 'EXECUTED';
        agentRunId?: string;
      };
    };
    output: Schemas['Wire18'];
  };
  AgentsController_getApproval: { input: { path: { id: string } }; output: Schemas['Wire19'] };
  AgentsController_approve: { input: { path: { id: string } }; output: Schemas['Wire19'] };
  AgentsController_executeApproval: {
    input: { path: { id: string }; body: Schemas['ExecuteApprovedActionRequestDto'] };
    output: Schemas['Wire21'];
  };
  AgentsController_reject: {
    input: { path: { id: string }; body: Schemas['RejectApprovalRequestDto'] };
    output: Schemas['Wire19'];
  };
  AgentsController_listRuns: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        limit?: number;
        offset?: number;
        status?:
          | 'QUEUED'
          | 'PLANNING'
          | 'WAITING_FOR_APPROVAL'
          | 'EXECUTING'
          | 'COMPLETED'
          | 'FAILED'
          | 'CANCELLED'
          | 'EXPIRED';
      };
    };
    output: Schemas['Wire16'];
  };
  AgentsController_createRun: {
    input: { body: Schemas['CreateAgentRunRequestDto'] };
    output: Schemas['Wire9'];
  };
  AgentsController_getRun: { input: { path: { id: string } }; output: Schemas['Wire9'] };
  AgentsController_approveAction: {
    input: { path: { id: string; actionId: string }; body: Schemas['ApproveActionRequestDto'] };
    output: Schemas['Wire9'];
  };
  AgentsController_cancelRun: { input: { path: { id: string } }; output: Schemas['Wire9'] };
  AgentsController_listTools: { input: Record<string, never>; output: Schemas['Wire23'] };
  AiController_getTenantBudget: { input: Record<string, never>; output: Schemas['Wire33'] };
  AiController_updateTenantBudget: {
    input: { body: Schemas['UpdateTenantAiBudgetRequestDto'] };
    output: Schemas['Wire33'];
  };
  AiController_queryRag: {
    input: { body: Schemas['RagQueryRequestDto'] };
    output: Schemas['Wire25'];
  };
  AiController_getRiskAnalysis: {
    input: { path: { projectId: string } };
    output: Schemas['Wire29'];
  };
  AiController_triggerRiskAnalysis: {
    input: { path: { projectId: string }; body: Schemas['AnalyzeProjectRiskRequestDto'] };
    output: Schemas['Wire29'];
  };
  AiController_listUsage: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        limit?: number;
        offset?: number;
        provider?: string;
      };
    };
    output: Schemas['Wire35'];
  };
  AuditController_list: { input: { query?: { limit?: number } }; output: Array<Schemas['Wire37']> };
  IdentityController_verify: { input: { body: Schemas['IdentityTokenDto'] }; output: void };
  IdentityController_sendVerification: { input: Record<string, never>; output: void };
  IdentityController_invite: { input: { body: Schemas['InviteMemberDto'] }; output: void };
  IdentityController_accept: {
    input: { body: Schemas['IdentityTokenDto'] };
    output: Schemas['Wire56'];
  };
  AuthController_login: { input: { body: Schemas['LoginDto'] }; output: Schemas['Wire42'] };
  IdentityController_reset: { input: { body: Schemas['CompletePasswordResetDto'] }; output: void };
  IdentityController_requestReset: {
    input: { body: Schemas['AccountEmailDto'] };
    output: Schemas['Wire51'];
  };
  AuthController_refresh: { input: Record<string, never>; output: Schemas['Wire46'] };
  AuthController_register: { input: { body: Schemas['RegisterDto'] }; output: Schemas['Wire38'] };
  AuthController_list: { input: Record<string, never>; output: Array<Schemas['Wire47']> };
  AuthController_revoke: { input: { path: { id: string } }; output: void };
  AuthController_switchTenant: {
    input: { body: Schemas['SwitchTenantDto'] };
    output: Schemas['Wire48'];
  };
  BillingController_checkout: {
    input: { body: Schemas['CheckoutDto'] };
    output: Schemas['Wire65'];
  };
  BillingController_invoices: { input: Record<string, never>; output: Array<Schemas['Wire64']> };
  BillingController_plans: {
    input: Record<string, never>;
    output: Array<Schemas['Wire57'] | Schemas['Wire58']>;
  };
  BillingController_portal: { input: Record<string, never>; output: Schemas['Wire67'] };
  BillingController_simulate: {
    input: { body: Schemas['SimulateBillingDto'] };
    output: Schemas['Wire59'];
  };
  BillingController_subscription: { input: Record<string, never>; output: Schemas['Wire59'] };
  BillingController_usage: { input: Record<string, never>; output: Schemas['Wire60'] };
  BillingWebhookController_stripeWebhook: {
    input: { headers: { 'stripe-signature': string }; body: { [key: string]: unknown } };
    output: Schemas['Wire69'];
  };
  CommentsController_list: {
    input: {
      query: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
        entityId: string;
        limit?: number;
      };
    };
    output: Schemas['Wire73'];
  };
  CommentsController_create: {
    input: { body: Schemas['CreateCommentDto'] };
    output: Schemas['Wire70'];
  };
  CommentsController_update: {
    input: { path: { id: string }; body: Schemas['UpdateCommentDto'] };
    output: Schemas['Wire76'];
  };
  CommentsController_delete: { input: { path: { id: string } }; output: Schemas['Wire79'] };
  DashboardController_approvals: {
    input: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        projectId?: string;
      };
    };
    output: Schemas['Wire108'];
  };
  DashboardController_runs: {
    input: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        status?:
          | 'QUEUED'
          | 'PLANNING'
          | 'WAITING_FOR_APPROVAL'
          | 'EXECUTING'
          | 'COMPLETED'
          | 'FAILED'
          | 'CANCELLED'
          | 'EXPIRED';
        projectId?: string;
      };
    };
    output: Schemas['Wire105'];
  };
  DashboardController_usage: { input: Record<string, never>; output: Schemas['Wire110'] };
  DashboardController_projects: {
    input: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        status?: 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
      };
    };
    output: Schemas['Wire81'];
  };
  DashboardController_project: {
    input: { path: { projectId: string } };
    output: Schemas['Wire89'];
  };
  DashboardController_graph: {
    input: {
      path: { projectId: string };
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        kind?: 'nodes' | 'edges';
      };
    };
    output: Schemas['Wire100'] | Schemas['Wire101'];
  };
  DashboardController_tenant: {
    input: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        status?: 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
      };
    };
    output: Schemas['Wire80'];
  };
  DashboardController_work: {
    input: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        status?:
          'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
        projectId?: string;
      };
    };
    output: Schemas['Wire102'];
  };
  DashboardController_tasks: {
    input: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        status?:
          'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
        projectId?: string;
      };
    };
    output: Schemas['Wire103'];
  };
  DocumentsController_list: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        projectId?: string;
        status?: 'UPLOADING' | 'UPLOADED' | 'PROCESSING' | 'PROCESSED' | 'FAILED';
        limit?: number;
      };
    };
    output: Schemas['Wire116'];
  };
  DocumentsController_getById: { input: { path: { id: string } }; output: Schemas['Wire117'] };
  DocumentsController_delete: { input: { path: { id: string } }; output: Schemas['Wire119'] };
  DocumentsController_getChunks: {
    input: { path: { id: string } };
    output: Array<Schemas['Wire120']>;
  };
  DocumentsController_confirmUpload: {
    input: { path: { id: string } };
    output: Schemas['Wire115'];
  };
  DocumentsController_getDownloadUrl: {
    input: { path: { id: string } };
    output: Schemas['Wire118'];
  };
  DocumentsController_createUploadUrl: {
    input: { body: Schemas['CreateUploadUrlDto'] };
    output: Schemas['Wire112'];
  };
  GovernanceController_deleteWorkspace: {
    input: { body: Schemas['DeletionDto'] };
    output: Schemas['Wire132'];
  };
  GovernanceController_export: {
    input: {
      path: {
        collection: 'memberships' | 'comments' | 'projects' | 'tasks' | 'documents' | 'meetings';
      };
      query?: { after?: string };
    };
    output: Schemas['Wire124'];
  };
  GovernanceController_retention: { input: Record<string, never>; output: Schemas['Wire121'] };
  GovernanceController_update: {
    input: { body: Schemas['RetentionDto'] };
    output: Schemas['Wire122'];
  };
  HealthController_getLive: { input: Record<string, never>; output: Schemas['Wire1'] };
  HealthController_getReady: { input: Record<string, never>; output: Schemas['Wire2'] };
  IntegrationsController_list: { input: Record<string, never>; output: Array<Schemas['Wire134']> };
  IntegrationsController_getById: { input: { path: { id: string } }; output: Schemas['Wire134'] };
  IntegrationsController_disconnect: {
    input: { path: { id: string } };
    output: Schemas['Wire140'];
  };
  IntegrationsController_rotateEncryption: {
    input: { path: { id: string } };
    output: Schemas['Wire139'];
  };
  IntegrationsController_sync: {
    input: { path: { id: string }; body: Schemas['SyncIntegrationBodyDto'] };
    output: Schemas['Wire137'];
  };
  IntegrationsController_authorize: {
    input: { path: { provider: 'GITHUB' | 'GOOGLE_CALENDAR' }; query?: { redirectUri?: string } };
    output: Schemas['Wire135'];
  };
  IntegrationsController_callback: {
    input: {
      path: { provider: 'GITHUB' | 'GOOGLE_CALENDAR' };
      body: Schemas['OAuthCallbackBodyDto'];
    };
    output: Schemas['Wire134'];
  };
  IntegrationsController_receiveWebhook: {
    input: { path: { provider: 'GITHUB' | 'GOOGLE_CALENDAR' }; body: unknown };
    output: Schemas['Wire141'];
  };
  JobsController_list: {
    input: { query?: { limit?: number; offset?: number } };
    output: Array<Schemas['Wire142']>;
  };
  JobsController_get: { input: { path: { id: string } }; output: Schemas['Wire142'] };
  JobsController_cancel: { input: { path: { id: string } }; output: Schemas['Wire142'] };
  JobsController_retry: { input: { path: { id: string } }; output: Schemas['Wire142'] };
  MeetingsController_list: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        projectId?: string;
        status?:
          | 'SCHEDULED'
          | 'IN_PROGRESS'
          | 'COMPLETED'
          | 'PROCESSING'
          | 'PROCESSED'
          | 'FAILED'
          | 'CANCELLED';
        limit?: number;
        offset?: number;
      };
    };
    output: Schemas['Wire150'];
  };
  MeetingsController_create: {
    input: { body: Schemas['CreateMeetingDto'] };
    output: Schemas['Wire143'];
  };
  MeetingsController_findById: { input: { path: { id: string } }; output: Schemas['Wire143'] };
  MeetingsController_update: {
    input: { path: { id: string }; body: Schemas['UpdateMeetingDto'] };
    output: Schemas['Wire143'];
  };
  MeetingsController_delete: { input: { path: { id: string } }; output: Schemas['Wire152'] };
  MeetingsController_convertActionItemToTask: {
    input: { path: { id: string; actionItemId: string }; body: Schemas['ConvertActionItemDto'] };
    output: Schemas['Wire154'];
  };
  MeetingsController_attachRecording: {
    input: { path: { id: string }; body: Schemas['AttachRecordingDto'] };
    output: Schemas['Wire143'];
  };
  MembershipsController_list: { input: Record<string, never>; output: Array<Schemas['Wire156']> };
  MembershipsController_addMember: {
    input: { body: Schemas['AddMemberDto'] };
    output: Schemas['Wire158'];
  };
  MembershipsController_removeMember: {
    input: { path: { membershipId: string } };
    output: Schemas['Wire161'];
  };
  MembershipsController_updateRole: {
    input: { path: { membershipId: string }; body: Schemas['UpdateMemberRoleDto'] };
    output: Schemas['Wire158'];
  };
  NotificationsController_listNotifications: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        unreadOnly?: boolean;
        limit?: number;
        offset?: number;
      };
    };
    output: Schemas['Wire162'];
  };
  NotificationsController_markAsRead: {
    input: { path: { id: string } };
    output: Schemas['Wire163'];
  };
  NotificationsController_listAutomationRules: {
    input: Record<string, never>;
    output: Array<Schemas['Wire168']>;
  };
  NotificationsController_createAutomationRule: {
    input: { body: Schemas['CreateAutomationRuleRequestDto'] };
    output: Schemas['Wire168'];
  };
  NotificationsController_deleteAutomationRule: {
    input: { path: { id: string } };
    output: Schemas['Wire168'];
  };
  NotificationsController_getDailyDigest: {
    input: Record<string, never>;
    output: Schemas['Wire170'];
  };
  NotificationsController_getWeeklyProjectHealth: {
    input: { path: { projectId: string } };
    output: Schemas['Wire171'];
  };
  NotificationsController_markAllAsRead: {
    input: Record<string, never>;
    output: Schemas['Wire165'];
  };
  NotificationsController_getPreferences: {
    input: Record<string, never>;
    output: Schemas['Wire166'];
  };
  NotificationsController_updatePreferences: {
    input: { body: Schemas['UpdateNotificationPreferencesDto'] };
    output: Schemas['Wire166'];
  };
  NotificationsController_getUnreadCount: {
    input: Record<string, never>;
    output: Schemas['Wire164'];
  };
  PlanningController_submit: {
    input: {
      body: {
        brief?: string;
        documentIds?: Array<string>;
        contextProjectId?: string;
        deadline?: string;
        candidates?: Array<{ userId: string; skills: Array<string>; capacityHours: number }>;
      };
    };
    output: Schemas['Wire172'];
  };
  PlanningController_get: {
    input: { path: { id: string } };
    output: Schemas['Wire173'] | Schemas['Wire188'];
  };
  PlanningController_edit: {
    input: {
      path: { id: string };
      body: {
        version: number;
        content: {
          name: string;
          summary: string;
          requirements: Array<{ id: string; description: string; sources: Array<string> }>;
          ambiguities: Array<string>;
          assumptions: Array<string>;
          constraints: Array<string>;
          deliverables: Array<string>;
          acceptanceCriteria: Array<string>;
          milestones: Array<{ id: string; title: string; criteria: Array<string> }>;
          tasks: Array<{
            id: string;
            milestoneId: string;
            parentId: string | null;
            title: string;
            description: string;
            priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
            effortHours: number;
            skill: string | null;
            requirements: Array<string>;
            rationale: string;
            sources: Array<string>;
            acceptanceCriteria: Array<string>;
          }>;
          dependencies: Array<{
            before: string;
            after: string;
            rationale: string;
            sources: Array<string>;
          }>;
        };
      };
    };
    output: Schemas['Wire194'];
  };
  PlanningController_apply: {
    input: { path: { id: string }; body: { version: number } };
    output:
      | string
      | number
      | false
      | true
      | Schemas['Wire7']
      | Schemas['Wire8']
      | Schemas['Wire196']
      | null;
  };
  PlanningController_approve: {
    input: { path: { id: string }; body: { version: number } };
    output: Schemas['Wire195'];
  };
  PlanningController_compare: {
    input: { path: { id: string }; query: { from: number; to: number } };
    output: Schemas['Wire192'];
  };
  PlanningController_regenerate: {
    input: { path: { id: string }; body: { version: number } };
    output: Schemas['Wire194'];
  };
  PlanningController_getVersion: {
    input: { path: { id: string; version: number } };
    output: Schemas['Wire173'] | Schemas['Wire188'];
  };
  ProjectsController_list: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        limit?: number;
        status?: 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
        includeArchived?: boolean;
      };
    };
    output: Schemas['Wire199'];
  };
  ProjectsController_create: {
    input: { body: Schemas['CreateProjectDto'] };
    output: Schemas['Wire125'];
  };
  ProjectsController_getById: {
    input: { path: { projectId: string } };
    output: Schemas['Wire125'];
  };
  ProjectsController_update: {
    input: { path: { projectId: string }; body: Schemas['UpdateProjectDto'] };
    output: Schemas['Wire125'];
  };
  ProjectsController_archive: {
    input: { path: { projectId: string }; body: Schemas['ProjectVersionDto'] };
    output: Schemas['Wire125'];
  };
  WorkspaceIntelligenceController_get: {
    input: { path: { projectId: string } };
    output: Schemas['Wire236'] | Schemas['Wire237'];
  };
  WorkspaceIntelligenceController_duplicates: {
    input: { path: { projectId: string } };
    output: Schemas['Wire244'];
  };
  WorkspaceIntelligenceController_impact: {
    input: { path: { projectId: string; taskId: string } };
    output: Schemas['Wire242'];
  };
  WorkspaceIntelligenceController_review: {
    input: { path: { projectId: string; id: string }; body: Schemas['ReviewInsightDto'] };
    output: Schemas['Wire245'];
  };
  WorkspaceIntelligenceController_propose: {
    input: { path: { projectId: string; id: string }; body: Schemas['ProposeMitigationDto'] };
    output: Schemas['Wire247'];
  };
  WorkspaceIntelligenceController_bind: {
    input: { path: { projectId: string; integrationId: string } };
    output: Schemas['Wire249'];
  };
  ProjectsController_listMembers: {
    input: { path: { projectId: string } };
    output: Array<Schemas['Wire202']>;
  };
  ProjectsController_upsertMember: {
    input: { path: { projectId: string }; body: Schemas['UpsertProjectMemberDto'] };
    output: Schemas['Wire204'];
  };
  ProjectsController_removeMember: {
    input: { path: { projectId: string; userId: string } };
    output: Schemas['Wire206'];
  };
  ProjectsController_restore: {
    input: { path: { projectId: string }; body: Schemas['ProjectVersionDto'] };
    output: Schemas['Wire125'];
  };
  SearchController_search: {
    input: {
      query?: {
        query?: string;
        entityType?:
          | 'PROJECT'
          | 'TASK'
          | 'COMMENT'
          | 'MEETING'
          | 'DOCUMENT'
          | 'DECISION'
          | 'ACTION_ITEM'
          | 'INTEGRATION_ACTIVITY'
          | 'ALL';
        projectId?: string;
        startDate?: string;
        endDate?: string;
        authorId?: string;
        status?: string;
        mode?: 'hybrid' | 'keyword' | 'vector';
        limit?: number;
        offset?: number;
      };
    };
    output: Schemas['Wire207'];
  };
  TasksController_list: {
    input: {
      query?: {
        cursor?: string;
        sort?: 'newest' | 'oldest';
        q?: string;
        limit?: number;
        projectId?: string;
        status?:
          'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED';
        priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
        assigneeId?: string;
        parentTaskId?: string;
      };
    };
    output: Schemas['Wire210'];
  };
  TasksController_create: { input: { body: Schemas['CreateTaskDto'] }; output: Schemas['Wire126'] };
  TasksController_getById: { input: { path: { taskId: string } }; output: Schemas['Wire212'] };
  TasksController_update: {
    input: { path: { taskId: string }; body: Schemas['UpdateTaskDto'] };
    output: Schemas['Wire126'];
  };
  TasksController_archive: {
    input: { path: { taskId: string }; body: Schemas['TaskVersionDto'] };
    output: Schemas['Wire216'];
  };
  TasksController_assign: {
    input: { path: { taskId: string }; body: Schemas['AssignTaskDto'] };
    output: Schemas['Wire126'];
  };
  TasksController_listDependencies: {
    input: { path: { taskId: string } };
    output: Schemas['Wire221'];
  };
  TasksController_createDependency: {
    input: { path: { taskId: string }; body: Schemas['CreateDependencyDto'] };
    output: Schemas['Wire218'];
  };
  TasksController_removeDependency: {
    input: { path: { taskId: string; dependencyId: string } };
    output: Schemas['Wire220'];
  };
  TasksController_listDependents: {
    input: { path: { taskId: string } };
    output: Schemas['Wire224'];
  };
  TasksController_getImpact: { input: { path: { taskId: string } }; output: Schemas['Wire226'] };
  TasksController_changeStatus: {
    input: { path: { taskId: string }; body: Schemas['ChangeTaskStatusDto'] };
    output: Schemas['Wire126'];
  };
  TasksController_getProjectOrder: {
    input: { path: { projectId: string } };
    output: Schemas['Wire211'];
  };
  TenantsController_create: {
    input: { body: Schemas['CreateTenantDto'] };
    output: Schemas['Wire227'];
  };
  TenantsController_getById: { input: { path: { tenantId: string } }; output: Schemas['Wire230'] };
  TenantsController_getCurrent: { input: Record<string, never>; output: Schemas['Wire230'] };
  UsersController_getMe: { input: Record<string, never>; output: Schemas['Wire231'] };
  UsersController_updateProfile: {
    input: { body: Schemas['UpdateProfileDto'] };
    output: Schemas['Wire234'];
  };
}
export const routes = {
  HealthController_getLive_unversioned: {
    path: '/health/live',
    method: 'GET',
    auth: 'public',
    cookie: false,
  },
  HealthController_getReady_unversioned: {
    path: '/health/ready',
    method: 'GET',
    auth: 'public',
    cookie: false,
  },
  ActivityController_list: {
    path: '/v1/activities',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_listApprovals: {
    path: '/v1/agents/approvals',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_getApproval: {
    path: '/v1/agents/approvals/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_approve: {
    path: '/v1/agents/approvals/{id}/approve',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_executeApproval: {
    path: '/v1/agents/approvals/{id}/execute',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_reject: {
    path: '/v1/agents/approvals/{id}/reject',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_listRuns: {
    path: '/v1/agents/runs',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_createRun: {
    path: '/v1/agents/runs',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_getRun: {
    path: '/v1/agents/runs/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_approveAction: {
    path: '/v1/agents/runs/{id}/actions/{actionId}/approve',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_cancelRun: {
    path: '/v1/agents/runs/{id}/cancel',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AgentsController_listTools: {
    path: '/v1/agents/tools',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AiController_getTenantBudget: {
    path: '/v1/ai/budget',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AiController_updateTenantBudget: {
    path: '/v1/ai/budget',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  AiController_queryRag: {
    path: '/v1/ai/rag',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AiController_getRiskAnalysis: {
    path: '/v1/ai/risk-analysis/{projectId}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AiController_triggerRiskAnalysis: {
    path: '/v1/ai/risk-analysis/{projectId}',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AiController_listUsage: {
    path: '/v1/ai/usage',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AuditController_list: {
    path: '/v1/audit-logs',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  IdentityController_verify: {
    path: '/v1/auth/email-verification/complete',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  IdentityController_sendVerification: {
    path: '/v1/auth/email-verification/request',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  IdentityController_invite: {
    path: '/v1/auth/invitations',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  IdentityController_accept: {
    path: '/v1/auth/invitations/accept',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  AuthController_login: {
    path: '/v1/auth/login',
    method: 'POST',
    auth: 'public',
    cookie: true,
  },
  IdentityController_reset: {
    path: '/v1/auth/password-reset/complete',
    method: 'POST',
    auth: 'public',
    cookie: false,
  },
  IdentityController_requestReset: {
    path: '/v1/auth/password-reset/request',
    method: 'POST',
    auth: 'public',
    cookie: false,
  },
  AuthController_refresh: {
    path: '/v1/auth/refresh',
    method: 'POST',
    auth: 'public',
    cookie: true,
  },
  AuthController_register: {
    path: '/v1/auth/register',
    method: 'POST',
    auth: 'public',
    cookie: true,
  },
  AuthController_list: {
    path: '/v1/auth/sessions',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  AuthController_revoke: {
    path: '/v1/auth/sessions/{id}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  AuthController_switchTenant: {
    path: '/v1/auth/switch-tenant',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_checkout: {
    path: '/v1/billing/checkout',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_invoices: {
    path: '/v1/billing/invoices',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_plans: {
    path: '/v1/billing/plans',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_portal: {
    path: '/v1/billing/portal',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_simulate: {
    path: '/v1/billing/simulate',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_subscription: {
    path: '/v1/billing/subscription',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  BillingController_usage: {
    path: '/v1/billing/usage',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  BillingWebhookController_stripeWebhook: {
    path: '/v1/billing/webhooks/stripe',
    method: 'POST',
    auth: 'public',
    cookie: false,
  },
  CommentsController_list: {
    path: '/v1/comments',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  CommentsController_create: {
    path: '/v1/comments',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  CommentsController_update: {
    path: '/v1/comments/{id}',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  CommentsController_delete: {
    path: '/v1/comments/{id}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_approvals: {
    path: '/v1/dashboards/agents/approvals',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_runs: {
    path: '/v1/dashboards/agents/runs',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_usage: {
    path: '/v1/dashboards/ai/usage',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_projects: {
    path: '/v1/dashboards/projects',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_project: {
    path: '/v1/dashboards/projects/{projectId}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_graph: {
    path: '/v1/dashboards/projects/{projectId}/graph',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_tenant: {
    path: '/v1/dashboards/tenant',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_work: {
    path: '/v1/dashboards/work',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DashboardController_tasks: {
    path: '/v1/dashboards/work/tasks',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_list: {
    path: '/v1/documents',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_getById: {
    path: '/v1/documents/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_delete: {
    path: '/v1/documents/{id}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_getChunks: {
    path: '/v1/documents/{id}/chunks',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_confirmUpload: {
    path: '/v1/documents/{id}/confirm',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_getDownloadUrl: {
    path: '/v1/documents/{id}/download-url',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  DocumentsController_createUploadUrl: {
    path: '/v1/documents/upload-url',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  GovernanceController_deleteWorkspace: {
    path: '/v1/governance/deletion',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  GovernanceController_export: {
    path: '/v1/governance/export/{collection}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  GovernanceController_retention: {
    path: '/v1/governance/retention',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  GovernanceController_update: {
    path: '/v1/governance/retention',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  HealthController_getLive: {
    path: '/v1/health/live',
    method: 'GET',
    auth: 'public',
    cookie: false,
  },
  HealthController_getReady: {
    path: '/v1/health/ready',
    method: 'GET',
    auth: 'public',
    cookie: false,
  },
  IntegrationsController_list: {
    path: '/v1/integrations',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_getById: {
    path: '/v1/integrations/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_disconnect: {
    path: '/v1/integrations/{id}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_rotateEncryption: {
    path: '/v1/integrations/{id}/rotate-encryption',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_sync: {
    path: '/v1/integrations/{id}/sync',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_authorize: {
    path: '/v1/integrations/{provider}/authorize',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_callback: {
    path: '/v1/integrations/{provider}/callback',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  IntegrationsController_receiveWebhook: {
    path: '/v1/integrations/{provider}/webhooks',
    method: 'POST',
    auth: 'public',
    cookie: false,
  },
  JobsController_list: {
    path: '/v1/jobs',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  JobsController_get: {
    path: '/v1/jobs/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  JobsController_cancel: {
    path: '/v1/jobs/{id}/cancel',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  JobsController_retry: {
    path: '/v1/jobs/{id}/retry',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_list: {
    path: '/v1/meetings',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_create: {
    path: '/v1/meetings',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_findById: {
    path: '/v1/meetings/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_update: {
    path: '/v1/meetings/{id}',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_delete: {
    path: '/v1/meetings/{id}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_convertActionItemToTask: {
    path: '/v1/meetings/{id}/action-items/{actionItemId}/convert-to-task',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_attachRecording: {
    path: '/v1/meetings/{id}/recording',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  MembershipsController_list: {
    path: '/v1/memberships',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  MembershipsController_addMember: {
    path: '/v1/memberships',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  MembershipsController_removeMember: {
    path: '/v1/memberships/{membershipId}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  MembershipsController_updateRole: {
    path: '/v1/memberships/{membershipId}/role',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_listNotifications: {
    path: '/v1/notifications',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_markAsRead: {
    path: '/v1/notifications/{id}/read',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_listAutomationRules: {
    path: '/v1/notifications/automation-rules',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_createAutomationRule: {
    path: '/v1/notifications/automation-rules',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_deleteAutomationRule: {
    path: '/v1/notifications/automation-rules/{id}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_getDailyDigest: {
    path: '/v1/notifications/digests/daily',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_getWeeklyProjectHealth: {
    path: '/v1/notifications/digests/weekly-health/{projectId}',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_markAllAsRead: {
    path: '/v1/notifications/mark-all-read',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_getPreferences: {
    path: '/v1/notifications/preferences',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_updatePreferences: {
    path: '/v1/notifications/preferences',
    method: 'PUT',
    auth: 'bearer',
    cookie: false,
  },
  NotificationsController_getUnreadCount: {
    path: '/v1/notifications/unread-count',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_submit: {
    path: '/v1/project-plans',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_get: {
    path: '/v1/project-plans/{id}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_edit: {
    path: '/v1/project-plans/{id}',
    method: 'PUT',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_apply: {
    path: '/v1/project-plans/{id}/apply',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_approve: {
    path: '/v1/project-plans/{id}/approve',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_compare: {
    path: '/v1/project-plans/{id}/compare',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_regenerate: {
    path: '/v1/project-plans/{id}/regenerate',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  PlanningController_getVersion: {
    path: '/v1/project-plans/{id}/versions/{version}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_list: {
    path: '/v1/projects',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_create: {
    path: '/v1/projects',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_getById: {
    path: '/v1/projects/{projectId}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_update: {
    path: '/v1/projects/{projectId}',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_archive: {
    path: '/v1/projects/{projectId}/archive',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  WorkspaceIntelligenceController_get: {
    path: '/v1/projects/{projectId}/intelligence',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  WorkspaceIntelligenceController_duplicates: {
    path: '/v1/projects/{projectId}/intelligence/duplicates',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  WorkspaceIntelligenceController_impact: {
    path: '/v1/projects/{projectId}/intelligence/impact/{taskId}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  WorkspaceIntelligenceController_review: {
    path: '/v1/projects/{projectId}/intelligence/insights/{id}',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  WorkspaceIntelligenceController_propose: {
    path: '/v1/projects/{projectId}/intelligence/insights/{id}/mitigation',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  WorkspaceIntelligenceController_bind: {
    path: '/v1/projects/{projectId}/intelligence/integrations/{integrationId}',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_listMembers: {
    path: '/v1/projects/{projectId}/members',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_upsertMember: {
    path: '/v1/projects/{projectId}/members',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_removeMember: {
    path: '/v1/projects/{projectId}/members/{userId}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  ProjectsController_restore: {
    path: '/v1/projects/{projectId}/restore',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  SearchController_search: {
    path: '/v1/search',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_list: {
    path: '/v1/tasks',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_create: {
    path: '/v1/tasks',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_getById: {
    path: '/v1/tasks/{taskId}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_update: {
    path: '/v1/tasks/{taskId}',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_archive: {
    path: '/v1/tasks/{taskId}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_assign: {
    path: '/v1/tasks/{taskId}/assign',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_listDependencies: {
    path: '/v1/tasks/{taskId}/dependencies',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_createDependency: {
    path: '/v1/tasks/{taskId}/dependencies',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_removeDependency: {
    path: '/v1/tasks/{taskId}/dependencies/{dependencyId}',
    method: 'DELETE',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_listDependents: {
    path: '/v1/tasks/{taskId}/dependents',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_getImpact: {
    path: '/v1/tasks/{taskId}/impact',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_changeStatus: {
    path: '/v1/tasks/{taskId}/status',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
  TasksController_getProjectOrder: {
    path: '/v1/tasks/project/{projectId}/topological-order',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TenantsController_create: {
    path: '/v1/tenants',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  TenantsController_getById: {
    path: '/v1/tenants/{tenantId}',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  TenantsController_getCurrent: {
    path: '/v1/tenants/current',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  UsersController_getMe: {
    path: '/v1/users/me',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  UsersController_updateProfile: {
    path: '/v1/users/me',
    method: 'PATCH',
    auth: 'bearer',
    cookie: false,
  },
} as const;
