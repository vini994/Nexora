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
  AssignTaskDto: { version: number; assigneeId?: string | null };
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
  ConfirmRecordingDto: { uploadId: string };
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
    parentId?: string;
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
    isMilestone?: boolean;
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
    assigneeId?: string | null;
  };
  RagQueryRequestDto: {
    query: string;
    previousQuestions?: Array<string>;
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
  ReserveRecordingDto: {
    mimeType: 'audio/mpeg' | 'audio/mp4' | 'audio/wav' | 'audio/webm' | 'audio/ogg';
    sizeBytes: number;
  };
  RetentionDto: { deletedDocumentRetentionDays: number | null };
  ReviewInsightDto: {
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    feedback?: string;
  };
  SetAutomationEnabledDto: { enabled: boolean };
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
  UpdateProfileDto: { name?: string; avatarUrl?: string | null };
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
    assigneeId?: string | null;
    startDate?: string;
    dueDate?: string | null;
    estimatedHours?: number;
    actualHours?: number;
  };
  UpdateTenantAiBudgetRequestDto: {
    monthlyTokenBudget?: number;
    monthlyCostBudget?: number;
    hardLimitEnabled?: boolean;
  };
  UpdateTenantDto: { name: string };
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
  Wire100: {
    revision: number;
    appliedRevision: number;
    stale: boolean;
    updatedAt: string;
    insights: Array<Schemas['Wire101']>;
  };
  Wire101: {
    updatedAt: string;
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    id: string;
    kind: string;
    revision: number;
  };
  Wire102: { items: Array<Schemas['Wire87']>; nextCursor: string | null; kind: 'nodes' };
  Wire103: { items: Array<Schemas['Wire99']>; nextCursor: string | null; kind: 'edges' };
  Wire104: {
    generatedAt: string;
    tasks: Schemas['Wire105'];
    deadlines: Array<Schemas['Wire87']>;
    meetings: Array<Schemas['Wire89']>;
    notifications: Array<Schemas['Wire106']>;
    mentions: Array<Schemas['Wire106']>;
  };
  Wire105: { items: Array<Schemas['Wire87']>; nextCursor: string | null };
  Wire106: {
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
  Wire107: { items: Array<Schemas['Wire108']>; nextCursor: string | null };
  Wire108: {
    estimatedCost: Schemas['Wire109'];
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
  Wire109: { amount: string; currency: 'USD' };
  Wire11: {
    stepIndex: number;
    toolName: string;
    description: string;
    input: Schemas['Wire12'];
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    requiresApproval: boolean;
    idempotencyKey: string;
  };
  Wire110: { items: Array<Schemas['Wire111']>; nextCursor: string | null };
  Wire111: {
    projectId: string | null;
    status: 'PENDING';
    requestedAt: string;
    expiresAt: string;
    id: string;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    toolName: string;
    agentRunId: string;
  };
  Wire112: {
    scope: 'TENANT' | 'PERSONAL';
    from: string;
    until: string;
    records: number;
    tokens: number;
    estimatedCost: Schemas['Wire109'];
    byModel: Array<Schemas['Wire113']>;
  };
  Wire113: { provider: string; model: string; tokens: number; estimatedCost: Schemas['Wire109'] };
  Wire114: {
    documentId: string;
    uploadUrl: string;
    requiredHeaders?: Schemas['Wire115'];
    storageKey: string;
    expiresInSeconds: number;
  };
  Wire115: { [key: string]: string };
  Wire116: {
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
  Wire117: {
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
  Wire118: { items: Array<Schemas['Wire119']>; nextCursor: string | null; hasMore: boolean };
  Wire119: {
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
  Wire12: { [key: string]: unknown };
  Wire120: {
    documentId: string;
    downloadUrl: string;
    expiresInSeconds: number;
    fileName: string;
    mimeType: string;
  };
  Wire121: { success: boolean };
  Wire122: {
    id: string;
    documentId: string;
    chunkIndex: number;
    content: string;
    tokenCount: number;
    metadata?: Schemas['Wire12'] | null;
    createdAt: string;
  };
  Wire123: { deletedDocumentRetentionDays: number | null };
  Wire124: { deletedDocumentRetentionDays: number | null };
  Wire125: { deletedDocumentRetentionDays: number | null };
  Wire126: {
    collection: 'memberships' | 'comments' | 'projects' | 'tasks' | 'documents' | 'meetings';
    records:
      | Array<Schemas['Wire127']>
      | Array<Schemas['Wire128']>
      | Array<Schemas['Wire129']>
      | Array<Schemas['Wire130']>
      | Array<Schemas['Wire131']>
      | Array<Schemas['Wire133']>;
    next: string | null;
  };
  Wire127: {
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
  Wire128: {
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
  Wire129: {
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
    parentId: string | null;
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
  Wire130: {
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
    summary: string | null;
    scheduledAt: string | null;
    durationSeconds: number | null;
    transcriptId: string | null;
    errorReason: string | null;
  };
  Wire131: {
    user: Schemas['Wire132'];
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire132: { name: string; email: string };
  Wire133: {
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
  Wire134: { scheduledAt: string };
  Wire135: { slug: string; password: string };
  Wire136: {
    id: string;
    tenantId: string;
    provider: 'GITHUB' | 'GOOGLE_CALENDAR';
    status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR' | 'SYNCING';
    externalAccountId?: string | null;
    metadata: Schemas['Wire12'];
    createdAt: string;
    updatedAt: string;
  };
  Wire137: { authorizationUrl: string; state: string };
  Wire138: { code: string; state: string; redirectUri?: string };
  Wire139: { syncedCount: number; nextCursor?: string; hasMore: boolean };
  Wire14: {
    defer?: boolean;
    prompt: string;
    title?: string;
    projectId?: string;
    options?: Schemas['Wire15'];
  };
  Wire140: { fullResync?: boolean };
  Wire141: { success: boolean };
  Wire142: { success: boolean };
  Wire143: { status: string; deliveryId?: string; eventsProcessed?: number };
  Wire144: {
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
  Wire145: {
    summary?: string | null;
    hasManagedRecording?: boolean;
    recordingUploadId?: string | null;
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
    transcript?: Schemas['Wire146'] | null;
    decisions?: Array<Schemas['Wire148']>;
    actionItems?: Array<Schemas['Wire149']>;
    risks?: Array<Schemas['Wire150']>;
  };
  Wire146: {
    id: string;
    rawText?: string | null;
    language?: string | null;
    durationSeconds?: number | null;
    wordCount?: number | null;
    status: 'COMPLETED' | 'FAILED' | 'PENDING' | 'PROCESSING';
    segments?: Array<Schemas['Wire147']>;
    createdAt: string;
    updatedAt: string;
  };
  Wire147: {
    id: string;
    segmentIndex: number;
    speaker?: string | null;
    startTime: number;
    endTime: number;
    text: string;
    confidence?: number | null;
    createdAt: string;
  };
  Wire148: {
    id: string;
    title: string;
    description?: string | null;
    context?: string | null;
    confidence?: number | null;
    createdAt: string;
  };
  Wire149: {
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
  Wire15: { autoApproveLowRisk?: boolean; maxSteps?: number };
  Wire150: {
    id: string;
    title: string;
    description?: string | null;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    mitigation?: string | null;
    createdAt: string;
  };
  Wire151: {
    title: string;
    description?: string;
    projectId?: string;
    scheduledAt?: string;
    durationSeconds?: number;
  };
  Wire152: { items: Array<Schemas['Wire145']>; total: number; nextCursor: string | null };
  Wire153: {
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
  Wire154: { deleted: boolean };
  Wire155: { recordingUrl: string };
  Wire156: {
    uploadId: string;
    uploadUrl: string;
    requiredHeaders: Schemas['Wire157'];
    expiresInSeconds: number;
  };
  Wire157: {
    'If-None-Match': string;
    'Content-Type': 'audio/mpeg' | 'audio/mp4' | 'audio/wav' | 'audio/webm' | 'audio/ogg';
  };
  Wire158: {
    mimeType: 'audio/mpeg' | 'audio/mp4' | 'audio/wav' | 'audio/webm' | 'audio/ogg';
    sizeBytes: number;
  };
  Wire159: { uploadId: string };
  Wire16: { runs: Array<Schemas['Wire9']>; total: number; nextCursor: string | null };
  Wire160: { url: string; expiresInSeconds: number };
  Wire161: { actionItem: unknown; task: unknown };
  Wire162: { projectId?: string; priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' };
  Wire163: {
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    user: Schemas['Wire164'];
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire164: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    name: string;
    email: string;
    avatarUrl: string | null;
  };
  Wire165: {
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenantId: string;
    createdAt: string;
    userId: string;
    updatedAt: string;
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire166: { email: string; role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' };
  Wire167: { role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER' };
  Wire168: { removed: boolean; id: string };
  Wire169: {
    total: number;
    limit: number;
    offset: number;
    items: Array<Schemas['Wire170']>;
    nextCursor: string | null;
  };
  Wire17: { approved: boolean; rejectionReason?: string };
  Wire170: {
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
  Wire171: { count: number };
  Wire172: { updatedCount: number };
  Wire173: {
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
  Wire174: {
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
  Wire175: {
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
  Wire176: {
    name: string;
    trigger: string;
    conditions?: Schemas['Wire12'];
    action: string;
    actionConfig?: Schemas['Wire12'];
    enabled?: boolean;
  };
  Wire177: { enabled: boolean };
  Wire178: {
    hasContent: boolean;
    subject: string;
    html: string;
    text: string;
    unreadNotificationsCount: number;
    overdueTasksCount: number;
    pendingApprovalsCount: number;
  };
  Wire179: {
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
  Wire18: { approvals: Array<Schemas['Wire19']>; total: number; nextCursor: string | null };
  Wire180: { id: string; version: number; status: 'QUEUED' | 'FAILED' | 'READY' };
  Wire181: {
    id: string;
    currentVersion: number;
    version: number;
    history: Array<Schemas['Wire182']>;
    status: 'QUEUED' | 'FAILED' | 'READY';
    failureCode: string | null;
    approval: Schemas['Wire183'] | null;
    appliedVersion: number | null;
    result: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    content: Schemas['Wire184'] | null;
    evidence: Array<Schemas['Wire189']>;
    preview: Schemas['Wire190'] | null;
    analysis: Schemas['Wire195'] | null;
  };
  Wire182: {
    status: 'QUEUED' | 'FAILED' | 'READY';
    createdAt: string;
    version: number;
    approvedAt: string | null;
    createdBy: string;
  };
  Wire183: { by: string | null; at: string; expiresAt: string | null; stale: boolean };
  Wire184: {
    name: string;
    summary: string;
    requirements: Array<Schemas['Wire185']>;
    ambiguities: Array<string>;
    assumptions: Array<string>;
    constraints: Array<string>;
    deliverables: Array<string>;
    acceptanceCriteria: Array<string>;
    milestones: Array<Schemas['Wire186']>;
    tasks: Array<Schemas['Wire187']>;
    dependencies: Array<Schemas['Wire188']>;
  };
  Wire185: { id: string; description: string; sources: Array<string> };
  Wire186: { id: string; title: string; criteria: Array<string> };
  Wire187: {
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
  Wire188: { before: string; after: string; rationale: string; sources: Array<string> };
  Wire189: {
    id: string;
    kind: 'DOCUMENT' | 'BRIEF' | 'CONTEXT';
    entityId?: string;
    updatedAt?: string;
  };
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
    executionMode?: 'DEFERRED' | 'MANUAL';
    projectId?: string | null;
    approvedBy?: string | null;
    approvedAt?: string | null;
    rejectionReason?: string | null;
  };
  Wire190: {
    project: Schemas['Wire191'];
    ownerId: string;
    milestones: Array<Schemas['Wire192']>;
    tasks: Array<Schemas['Wire193']>;
    dependencies: Array<Schemas['Wire194']>;
  };
  Wire191: { name: string; slug: string; description: string; status: 'PLANNING' };
  Wire192: {
    key: string;
    title: string;
    description: string;
    status: string;
    priority: 'MEDIUM';
    assigneeId: null;
    estimatedHours: number;
  };
  Wire193: {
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
  Wire194: { before: string; after: string; type: string };
  Wire195: {
    creationOrder: Array<string>;
    order: Array<string>;
    criticalPath: Array<string>;
    criticalHours: number;
    totalEffortHours: number;
    impossibleDeadline: boolean;
  };
  Wire196: {
    similar: Array<Schemas['Wire197']>;
    suggestedOwners: Array<Schemas['Wire199']>;
    id: string;
    currentVersion: number;
    version: number;
    history: Array<Schemas['Wire182']>;
    status: 'QUEUED' | 'FAILED' | 'READY';
    failureCode: string | null;
    approval: Schemas['Wire183'] | null;
    appliedVersion: number | null;
    result: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    content: Schemas['Wire184'] | null;
    evidence: Array<Schemas['Wire189']>;
    preview: Schemas['Wire190'] | null;
    analysis: Schemas['Wire195'] | null;
  };
  Wire197: { task: string; matches: Array<Schemas['Wire198']> };
  Wire198: { id: string; title: string; projectId?: string | null; score: number };
  Wire199: {
    task: string;
    userId: string;
    skill: string | null;
    assignedHours: number;
    declaredCapacityHours: number;
    remainingHours: number;
  };
  Wire2: {
    status: 'ready' | 'not_ready';
    service: string;
    timestamp: string;
    checks: Schemas['Wire3'];
  };
  Wire20: { reason?: string };
  Wire200: {
    from: number;
    to: number;
    added: Array<Schemas['Wire187']>;
    removed: Array<Schemas['Wire187']>;
    changed: Array<Schemas['Wire201']>;
    sections: Array<string>;
  };
  Wire201: { before: Schemas['Wire187']; after: Schemas['Wire187'] };
  Wire202: { id: string; version: number; status: string };
  Wire203: { id: string; version: number; approvedAt: string; expiresAt: string };
  Wire204: { projectId: string; taskIds: Schemas['Wire205']; milestoneTaskIds: Schemas['Wire205'] };
  Wire205: { [key: string]: string };
  Wire206: {
    name: string;
    slug?: string;
    description?: string;
    status?: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
  };
  Wire207: { items: Array<Schemas['Wire127']>; nextCursor: string | null; hasMore: boolean };
  Wire208: {
    version: number;
    name?: string;
    description?: string;
    status?: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
  };
  Wire209: { version: number };
  Wire21: { approvalId: string; toolName: string; status: string; output: unknown };
  Wire210: {
    user: Schemas['Wire211'];
    id: string;
    createdAt: string;
    userId: string;
    projectId: string;
    updatedAt: string;
    role: 'OWNER' | 'VIEWER' | 'EDITOR' | 'COMMENTER';
  };
  Wire211: { id: string; name: string; email: string; avatarUrl: string | null };
  Wire212: {
    id: string;
    createdAt: string;
    userId: string;
    projectId: string;
    updatedAt: string;
    role: 'OWNER' | 'VIEWER' | 'EDITOR' | 'COMMENTER';
  };
  Wire213: { userId: string; role: 'OWNER' | 'VIEWER' | 'EDITOR' | 'COMMENTER' };
  Wire214: { removed: boolean; projectId: string; userId: string };
  Wire215: {
    items: Array<Schemas['Wire216']>;
    total: number;
    mode: 'hybrid' | 'keyword' | 'vector';
    nextCursor?: string | null;
    hasMore: boolean;
    tookMs: number;
  };
  Wire216: {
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
  Wire217: {
    projectId: string;
    parentTaskId?: string;
    isMilestone?: boolean;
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
  Wire218: { items: Array<Schemas['Wire128']>; nextCursor: string | null; hasMore: boolean };
  Wire219: { hasCycle: boolean; order: Array<string> };
  Wire22: { input?: Schemas['Wire12'] };
  Wire220: {
    subtasks: Array<Schemas['Wire128']>;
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
  Wire221: {
    version: number;
    title?: string;
    description?: string;
    status?: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assigneeId?: string | null;
    startDate?: string;
    dueDate?: string | null;
    estimatedHours?: number;
    actualHours?: number;
  };
  Wire222: { version: number; assigneeId?: string | null };
  Wire223: {
    version: number;
    status: 'CANCELLED' | 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
  };
  Wire224: { archived: boolean; id: string };
  Wire225: { version: number };
  Wire226: {
    id: string;
    tenantId: string;
    createdAt: string;
    createdBy: string;
    sourceTaskId: string;
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
  Wire227: {
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
  Wire228: { removed: boolean; id: string };
  Wire229: { taskId: string; direct: Array<Schemas['Wire226']>; upstream: Schemas['Wire230'] };
  Wire23: { tools: Array<Schemas['Wire24']> };
  Wire230: { taskIds: Array<string>; depths: Schemas['Wire231'] };
  Wire231: { [key: string]: number };
  Wire232: { taskId: string; direct: Array<Schemas['Wire226']>; downstream: Schemas['Wire233'] };
  Wire233: { taskIds: Array<string>; depths: Schemas['Wire231'] };
  Wire234: {
    taskId: string;
    directBlockedCount: number;
    totalImpactedCount: number;
    maxDepth: number;
    impactedTaskIds: Array<string>;
    depths: Schemas['Wire231'];
    topologicalOrder: Array<string>;
  };
  Wire235: { tenant: Schemas['Wire236']; membership: Schemas['Wire165']; accessToken: string };
  Wire236: {
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
    id: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    slug: string;
    deletionScheduledAt: string | null;
    deletedDocumentRetentionDays: number | null;
  };
  Wire237: { name: string; slug?: string };
  Wire238: {
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
    id: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    slug: string;
  };
  Wire239: { name: string };
  Wire24: {
    name: string;
    description: string;
    requiredPermission: string;
    riskLevel: string;
    requiresApproval: boolean;
  };
  Wire240: { name: string };
  Wire241: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    createdAt: string;
    name: string;
    updatedAt: string;
    emailVerifiedAt: string | null;
    email: string;
    avatarUrl: string | null;
    memberships: Array<Schemas['Wire242']>;
  };
  Wire242: {
    status: 'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'REMOVED';
    id: string;
    tenant: Schemas['Wire243'];
    role: 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  };
  Wire243: { status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED'; id: string; name: string; slug: string };
  Wire244: {
    status: 'ACTIVE' | 'INVITED' | 'DISABLED';
    id: string;
    name: string;
    updatedAt: string;
    email: string;
    avatarUrl: string | null;
  };
  Wire245: { name?: string; avatarUrl?: string | null };
  Wire246: {
    projectId: string;
    stale: boolean;
    snapshot: null;
    insights: Array<unknown>;
    revision?: unknown;
  };
  Wire247: {
    projectId: string;
    revision: number;
    stale: boolean;
    snapshot: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
    insights: Array<Schemas['Wire248']>;
  };
  Wire248: {
    recommendations: Array<Schemas['Wire249']> | Array<Schemas['Wire250'] | Schemas['Wire251']>;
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
  Wire249: { type: string; taskId?: string; reason: string };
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
  Wire250: { type: string; taskId?: string; suggestedPriority: string; steps?: unknown };
  Wire251: { type: string; taskId?: string; steps: Array<string>; suggestedPriority?: unknown };
  Wire252: { taskId: string; stale: boolean; impact: Schemas['Wire253'] | null };
  Wire253: {
    taskId: string;
    affected: Array<string>;
    criticalPath: Array<string>;
    criticalHours: number | null;
    delayHours: number | null;
    milestones: Array<string>;
    confidence: 'LOW' | 'MEDIUM' | 'HIGH';
    assumptions: Array<string>;
  };
  Wire254: { stale: boolean; items: Array<Schemas['Wire248']> };
  Wire255: {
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
  Wire256: {
    status: 'OPEN' | 'ACKNOWLEDGED' | 'DISMISSED' | 'RESOLVED' | 'CONFIRMED';
    feedback?: string;
  };
  Wire257: {
    runId: string;
    approvalId: string;
    status: 'CANCELLED' | 'EXPIRED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXECUTED';
  };
  Wire258: {
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    dueDate?: string;
    assigneeId?: string | null;
  };
  Wire259: { projectId: string; integrationId: string };
  Wire26: {
    entityType: string;
    entityId: string;
    title: string;
    snippet: string;
    projectId?: string;
    url?: string;
  };
  Wire27: { inputTokens: number; outputTokens: number; totalTokens: number; latencyMs: number };
  Wire28: {
    query: string;
    previousQuestions?: Array<string>;
    projectId?: string;
    maxTokens?: number;
    temperature?: number;
  };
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
  Wire70: { selected: boolean };
  Wire71: {
    author: Schemas['Wire72'];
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
    parentId: string | null;
  };
  Wire72: { id: string; name: string; avatarUrl: string | null };
  Wire73: {
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    content: string;
    parentId?: string;
    mentionedUserIds?: Array<string>;
  };
  Wire74: { items: Array<Schemas['Wire75']>; nextCursor: string | null };
  Wire75: {
    content: string;
    reactions: Array<Schemas['Wire76']>;
    author: Schemas['Wire77'];
    id: string;
    tenantId: string;
    entityType: 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
    entityId: string;
    createdAt: string;
    version: number;
    updatedAt: string;
    deletedAt: string | null;
    authorId: string;
    parentId: string | null;
  };
  Wire76: { emoji: string; count: number; selected: boolean };
  Wire77: { id: string; name: string; avatarUrl: string | null };
  Wire78: {
    author: Schemas['Wire79'];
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
    parentId: string | null;
  };
  Wire79: { id: string; name: string; avatarUrl: string | null };
  Wire8: {
    length: number;
    [key: string]: string | number | false | true | Schemas['Wire7'] | Schemas['Wire8'] | null;
  };
  Wire80: { content: string; version: number };
  Wire81: { success: boolean };
  Wire82: {
    generatedAt: string;
    projects: Schemas['Wire83'];
    taskCounts: Schemas['Wire86'];
    overdue: Array<Schemas['Wire87']>;
    highRisk: Array<Schemas['Wire88']> | null;
    meetings: Array<Schemas['Wire89']>;
    activity: Array<Schemas['Wire90']>;
    pendingApprovalCount: number | null;
  };
  Wire83: { nextCursor: string | null; items: Array<Schemas['Wire84']> };
  Wire84: {
    updatedAt: string;
    health: Schemas['Wire85'] | null;
    tasks: Schemas['Wire86'];
    status: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
    id: string;
    name: string;
    version: number;
    slug: string;
  };
  Wire85: { severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; score: number; analyzedAt: string };
  Wire86: { total: number; done: number; cancelled: number; blocked: number; overdue: number };
  Wire87: {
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
  Wire88: { id: string; name: string; health: Schemas['Wire85'] | null };
  Wire89: {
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
    actorType: 'USER' | 'AGENT' | 'SYSTEM' | 'INTEGRATION';
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  };
  Wire91: {
    generatedAt: string;
    project: Schemas['Wire92'];
    completion: Schemas['Wire93'];
    workload: Array<Schemas['Wire94']>;
    milestones: Schemas['Wire95'];
    graph: Schemas['Wire96'];
    healthHistory: Array<Schemas['Wire85']> | null;
    intelligence: Schemas['Wire100'] | null;
  };
  Wire92: {
    id: string;
    name: string;
    slug: string;
    status: 'PLANNING' | 'COMPLETED' | 'ACTIVE' | 'ARCHIVED' | 'ON_HOLD';
    version: number;
    updatedAt: string;
  };
  Wire93: {
    percent: number;
    total: number;
    done: number;
    cancelled: number;
    blocked: number;
    overdue: number;
  };
  Wire94: { assigneeId: string | null; openTasks: number; estimatedHours: number | null };
  Wire95: { items: Array<Schemas['Wire87']>; truncated: boolean };
  Wire96: { nodes: Schemas['Wire97']; edges: Schemas['Wire98'] };
  Wire97: { items: Array<Schemas['Wire87']>; nextCursor: string | null };
  Wire98: { items: Array<Schemas['Wire99']>; nextCursor: string | null };
  Wire99: {
    id: string;
    sourceTaskId: string;
    targetTaskId: string;
    dependencyType: 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';
  };
}
export interface Operations {
  HealthController_getLive_unversioned: { input: Record<string, never>; output: Schemas['Wire1'] };
  HealthController_getReady_unversioned: { input: Record<string, never>; output: Schemas['Wire2'] };
  ActivityController_list: {
    input: {
      query?: {
        projectId?: string;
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
    output: Schemas['Wire74'];
  };
  CommentsController_create: {
    input: { body: Schemas['CreateCommentDto'] };
    output: Schemas['Wire71'];
  };
  CommentsController_update: {
    input: { path: { id: string }; body: Schemas['UpdateCommentDto'] };
    output: Schemas['Wire78'];
  };
  CommentsController_delete: { input: { path: { id: string } }; output: Schemas['Wire81'] };
  CommentsController_addReaction: {
    input: { path: { id: string; emoji: string } };
    output: Schemas['Wire70'];
  };
  CommentsController_removeReaction: {
    input: { path: { id: string; emoji: string } };
    output: Schemas['Wire70'];
  };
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
    output: Schemas['Wire110'];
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
    output: Schemas['Wire107'];
  };
  DashboardController_usage: { input: Record<string, never>; output: Schemas['Wire112'] };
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
    output: Schemas['Wire83'];
  };
  DashboardController_project: {
    input: { path: { projectId: string } };
    output: Schemas['Wire91'];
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
    output: Schemas['Wire102'] | Schemas['Wire103'];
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
    output: Schemas['Wire82'];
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
    output: Schemas['Wire104'];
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
    output: Schemas['Wire105'];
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
    output: Schemas['Wire118'];
  };
  DocumentsController_getById: { input: { path: { id: string } }; output: Schemas['Wire119'] };
  DocumentsController_delete: { input: { path: { id: string } }; output: Schemas['Wire121'] };
  DocumentsController_getChunks: {
    input: { path: { id: string } };
    output: Array<Schemas['Wire122']>;
  };
  DocumentsController_confirmUpload: {
    input: { path: { id: string } };
    output: Schemas['Wire117'];
  };
  DocumentsController_getDownloadUrl: {
    input: { path: { id: string } };
    output: Schemas['Wire120'];
  };
  DocumentsController_createUploadUrl: {
    input: { body: Schemas['CreateUploadUrlDto'] };
    output: Schemas['Wire114'];
  };
  GovernanceController_deleteWorkspace: {
    input: { body: Schemas['DeletionDto'] };
    output: Schemas['Wire134'];
  };
  GovernanceController_export: {
    input: {
      path: {
        collection: 'memberships' | 'comments' | 'projects' | 'tasks' | 'documents' | 'meetings';
      };
      query?: { after?: string };
    };
    output: Schemas['Wire126'];
  };
  GovernanceController_retention: { input: Record<string, never>; output: Schemas['Wire123'] };
  GovernanceController_update: {
    input: { body: Schemas['RetentionDto'] };
    output: Schemas['Wire124'];
  };
  HealthController_getLive: { input: Record<string, never>; output: Schemas['Wire1'] };
  HealthController_getReady: { input: Record<string, never>; output: Schemas['Wire2'] };
  IntegrationsController_list: { input: Record<string, never>; output: Array<Schemas['Wire136']> };
  IntegrationsController_getById: { input: { path: { id: string } }; output: Schemas['Wire136'] };
  IntegrationsController_disconnect: {
    input: { path: { id: string } };
    output: Schemas['Wire142'];
  };
  IntegrationsController_rotateEncryption: {
    input: { path: { id: string } };
    output: Schemas['Wire141'];
  };
  IntegrationsController_sync: {
    input: { path: { id: string }; body: Schemas['SyncIntegrationBodyDto'] };
    output: Schemas['Wire139'];
  };
  IntegrationsController_authorize: {
    input: { path: { provider: 'GITHUB' | 'GOOGLE_CALENDAR' }; query?: { redirectUri?: string } };
    output: Schemas['Wire137'];
  };
  IntegrationsController_callback: {
    input: {
      path: { provider: 'GITHUB' | 'GOOGLE_CALENDAR' };
      body: Schemas['OAuthCallbackBodyDto'];
    };
    output: Schemas['Wire136'];
  };
  IntegrationsController_receiveWebhook: {
    input: { path: { provider: 'GITHUB' | 'GOOGLE_CALENDAR' }; body: unknown };
    output: Schemas['Wire143'];
  };
  JobsController_list: {
    input: { query?: { limit?: number; offset?: number } };
    output: Array<Schemas['Wire144']>;
  };
  JobsController_get: { input: { path: { id: string } }; output: Schemas['Wire144'] };
  JobsController_cancel: { input: { path: { id: string } }; output: Schemas['Wire144'] };
  JobsController_retry: { input: { path: { id: string } }; output: Schemas['Wire144'] };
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
    output: Schemas['Wire152'];
  };
  MeetingsController_create: {
    input: { body: Schemas['CreateMeetingDto'] };
    output: Schemas['Wire145'];
  };
  MeetingsController_findById: { input: { path: { id: string } }; output: Schemas['Wire145'] };
  MeetingsController_update: {
    input: { path: { id: string }; body: Schemas['UpdateMeetingDto'] };
    output: Schemas['Wire145'];
  };
  MeetingsController_delete: { input: { path: { id: string } }; output: Schemas['Wire154'] };
  MeetingsController_convertActionItemToTask: {
    input: { path: { id: string; actionItemId: string }; body: Schemas['ConvertActionItemDto'] };
    output: Schemas['Wire161'];
  };
  MeetingsController_attachRecording: {
    input: { path: { id: string }; body: Schemas['AttachRecordingDto'] };
    output: Schemas['Wire145'];
  };
  MeetingsController_confirmRecording: {
    input: { path: { id: string }; body: Schemas['ConfirmRecordingDto'] };
    output: Schemas['Wire145'];
  };
  MeetingsController_getPlaybackUrl: {
    input: { path: { id: string } };
    output: Schemas['Wire160'];
  };
  MeetingsController_reserveRecording: {
    input: { path: { id: string }; body: Schemas['ReserveRecordingDto'] };
    output: Schemas['Wire156'];
  };
  MembershipsController_list: { input: Record<string, never>; output: Array<Schemas['Wire163']> };
  MembershipsController_addMember: {
    input: { body: Schemas['AddMemberDto'] };
    output: Schemas['Wire165'];
  };
  MembershipsController_removeMember: {
    input: { path: { membershipId: string } };
    output: Schemas['Wire168'];
  };
  MembershipsController_updateRole: {
    input: { path: { membershipId: string }; body: Schemas['UpdateMemberRoleDto'] };
    output: Schemas['Wire165'];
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
    output: Schemas['Wire169'];
  };
  NotificationsController_markAsRead: {
    input: { path: { id: string } };
    output: Schemas['Wire170'];
  };
  NotificationsController_listAutomationRules: {
    input: Record<string, never>;
    output: Array<Schemas['Wire175']>;
  };
  NotificationsController_createAutomationRule: {
    input: { body: Schemas['CreateAutomationRuleRequestDto'] };
    output: Schemas['Wire175'];
  };
  NotificationsController_setAutomationEnabled: {
    input: { path: { id: string }; body: Schemas['SetAutomationEnabledDto'] };
    output: Schemas['Wire175'];
  };
  NotificationsController_deleteAutomationRule: {
    input: { path: { id: string } };
    output: Schemas['Wire175'];
  };
  NotificationsController_getDailyDigest: {
    input: Record<string, never>;
    output: Schemas['Wire178'];
  };
  NotificationsController_getWeeklyProjectHealth: {
    input: { path: { projectId: string } };
    output: Schemas['Wire179'];
  };
  NotificationsController_markAllAsRead: {
    input: Record<string, never>;
    output: Schemas['Wire172'];
  };
  NotificationsController_getPreferences: {
    input: Record<string, never>;
    output: Schemas['Wire173'];
  };
  NotificationsController_updatePreferences: {
    input: { body: Schemas['UpdateNotificationPreferencesDto'] };
    output: Schemas['Wire173'];
  };
  NotificationsController_getUnreadCount: {
    input: Record<string, never>;
    output: Schemas['Wire171'];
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
    output: Schemas['Wire180'];
  };
  PlanningController_get: {
    input: { path: { id: string } };
    output: Schemas['Wire181'] | Schemas['Wire196'];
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
    output: Schemas['Wire202'];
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
      | Schemas['Wire204']
      | null;
  };
  PlanningController_approve: {
    input: { path: { id: string }; body: { version: number } };
    output: Schemas['Wire203'];
  };
  PlanningController_compare: {
    input: { path: { id: string }; query: { from: number; to: number } };
    output: Schemas['Wire200'];
  };
  PlanningController_regenerate: {
    input: { path: { id: string }; body: { version: number } };
    output: Schemas['Wire202'];
  };
  PlanningController_getVersion: {
    input: { path: { id: string; version: number } };
    output: Schemas['Wire181'] | Schemas['Wire196'];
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
    output: Schemas['Wire207'];
  };
  ProjectsController_create: {
    input: { body: Schemas['CreateProjectDto'] };
    output: Schemas['Wire127'];
  };
  ProjectsController_getById: {
    input: { path: { projectId: string } };
    output: Schemas['Wire127'];
  };
  ProjectsController_update: {
    input: { path: { projectId: string }; body: Schemas['UpdateProjectDto'] };
    output: Schemas['Wire127'];
  };
  ProjectsController_archive: {
    input: { path: { projectId: string }; body: Schemas['ProjectVersionDto'] };
    output: Schemas['Wire127'];
  };
  WorkspaceIntelligenceController_get: {
    input: { path: { projectId: string } };
    output: Schemas['Wire246'] | Schemas['Wire247'];
  };
  WorkspaceIntelligenceController_duplicates: {
    input: { path: { projectId: string } };
    output: Schemas['Wire254'];
  };
  WorkspaceIntelligenceController_impact: {
    input: { path: { projectId: string; taskId: string } };
    output: Schemas['Wire252'];
  };
  WorkspaceIntelligenceController_review: {
    input: { path: { projectId: string; id: string }; body: Schemas['ReviewInsightDto'] };
    output: Schemas['Wire255'];
  };
  WorkspaceIntelligenceController_propose: {
    input: { path: { projectId: string; id: string }; body: Schemas['ProposeMitigationDto'] };
    output: Schemas['Wire257'];
  };
  WorkspaceIntelligenceController_bind: {
    input: { path: { projectId: string; integrationId: string } };
    output: Schemas['Wire259'];
  };
  ProjectsController_listMembers: {
    input: { path: { projectId: string } };
    output: Array<Schemas['Wire210']>;
  };
  ProjectsController_upsertMember: {
    input: { path: { projectId: string }; body: Schemas['UpsertProjectMemberDto'] };
    output: Schemas['Wire212'];
  };
  ProjectsController_removeMember: {
    input: { path: { projectId: string; userId: string } };
    output: Schemas['Wire214'];
  };
  ProjectsController_restore: {
    input: { path: { projectId: string }; body: Schemas['ProjectVersionDto'] };
    output: Schemas['Wire127'];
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
    output: Schemas['Wire215'];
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
    output: Schemas['Wire218'];
  };
  TasksController_create: { input: { body: Schemas['CreateTaskDto'] }; output: Schemas['Wire128'] };
  TasksController_getById: { input: { path: { taskId: string } }; output: Schemas['Wire220'] };
  TasksController_update: {
    input: { path: { taskId: string }; body: Schemas['UpdateTaskDto'] };
    output: Schemas['Wire128'];
  };
  TasksController_archive: {
    input: { path: { taskId: string }; body: Schemas['TaskVersionDto'] };
    output: Schemas['Wire224'];
  };
  TasksController_assign: {
    input: { path: { taskId: string }; body: Schemas['AssignTaskDto'] };
    output: Schemas['Wire128'];
  };
  TasksController_listDependencies: {
    input: { path: { taskId: string } };
    output: Schemas['Wire229'];
  };
  TasksController_createDependency: {
    input: { path: { taskId: string }; body: Schemas['CreateDependencyDto'] };
    output: Schemas['Wire226'];
  };
  TasksController_removeDependency: {
    input: { path: { taskId: string; dependencyId: string } };
    output: Schemas['Wire228'];
  };
  TasksController_listDependents: {
    input: { path: { taskId: string } };
    output: Schemas['Wire232'];
  };
  TasksController_getImpact: { input: { path: { taskId: string } }; output: Schemas['Wire234'] };
  TasksController_changeStatus: {
    input: { path: { taskId: string }; body: Schemas['ChangeTaskStatusDto'] };
    output: Schemas['Wire128'];
  };
  TasksController_getProjectOrder: {
    input: { path: { projectId: string } };
    output: Schemas['Wire219'];
  };
  TenantsController_create: {
    input: { body: Schemas['CreateTenantDto'] };
    output: Schemas['Wire235'];
  };
  TenantsController_getById: { input: { path: { tenantId: string } }; output: Schemas['Wire238'] };
  TenantsController_getCurrent: { input: Record<string, never>; output: Schemas['Wire238'] };
  TenantsController_updateCurrent: {
    input: { body: Schemas['UpdateTenantDto'] };
    output: Schemas['Wire239'];
  };
  UsersController_getMe: { input: Record<string, never>; output: Schemas['Wire241'] };
  UsersController_updateProfile: {
    input: { body: Schemas['UpdateProfileDto'] };
    output: Schemas['Wire244'];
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
  CommentsController_addReaction: {
    path: '/v1/comments/{id}/reactions/{emoji}',
    method: 'PUT',
    auth: 'bearer',
    cookie: false,
  },
  CommentsController_removeReaction: {
    path: '/v1/comments/{id}/reactions/{emoji}',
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
  MeetingsController_confirmRecording: {
    path: '/v1/meetings/{id}/recording/confirm',
    method: 'POST',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_getPlaybackUrl: {
    path: '/v1/meetings/{id}/recording/playback-url',
    method: 'GET',
    auth: 'bearer',
    cookie: false,
  },
  MeetingsController_reserveRecording: {
    path: '/v1/meetings/{id}/recording/upload-url',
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
  NotificationsController_setAutomationEnabled: {
    path: '/v1/notifications/automation-rules/{id}',
    method: 'PATCH',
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
  TenantsController_updateCurrent: {
    path: '/v1/tenants/current',
    method: 'PATCH',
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
