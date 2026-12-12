import {
  type Activity,
  type Approval,
  type Automation,
  type Comment,
  type Document,
  type Edge,
  type Integration,
  type LoginSession,
  type Meeting,
  type Member,
  type Preferences,
  type Project,
  type Run,
  type Task,
  type Tenant,
  type User,
  type Analysis,
  relativeISO,
  rolePermissions,
} from '@/shared/model';

export const tenants: [Tenant, ...Tenant[]] = [
  { id: 'studio', name: 'Studio North', role: 'OWNER' },
  { id: 'labs', name: 'North Labs', role: 'VIEWER' },
];
const people: [Member, ...Member[]] = [
  { id: 'alex', name: 'Alex Morgan', initials: 'AM', role: 'OWNER', color: 'violet' },
  { id: 'mia', name: 'Mia Chen', initials: 'MC', role: 'ADMIN', color: 'rose' },
  { id: 'jordan', name: 'Jordan Lee', initials: 'JL', role: 'MANAGER', color: 'blue' },
  { id: 'sam', name: 'Sam Rivera', initials: 'SR', role: 'MEMBER', color: 'green' },
  { id: 'taylor', name: 'Taylor Park', initials: 'TP', role: 'VIEWER', color: 'amber' },
];
export const makeUser = (
  tenantId = 'studio',
  name = 'Alex Morgan',
  email = 'alex@studionorth.co',
): User => {
  const tenant = tenants.find((t) => t.id === tenantId) ?? tenants[0];
  return {
    ...people[0],
    name,
    email,
    initials: name
      .split(' ')
      .map((n) => n[0])
      .slice(0, 2)
      .join('')
      .toUpperCase(),
    role: tenant.role,
    tenantId: tenant.id,
    tenants,
    permissions: rolePermissions(tenant.role),
  };
};
const projects: Project[] = [
  {
    id: 'atlas',
    name: 'Project Atlas',
    description: 'Customer onboarding redesign',
    icon: 'layers',
    color: 'violet',
    archived: false,
    memberIds: ['alex', 'mia', 'jordan'],
    dueAt: relativeISO(8),
  },
  {
    id: 'website',
    name: 'Website Refresh',
    description: 'Marketing site v2',
    icon: 'globe',
    color: 'green',
    archived: false,
    memberIds: ['mia', 'sam', 'taylor'],
    dueAt: relativeISO(14),
  },
  {
    id: 'mobile',
    name: 'Mobile App v2',
    description: 'Core mobile experience',
    icon: 'smartphone',
    color: 'amber',
    archived: false,
    memberIds: ['jordan', 'alex', 'sam'],
    dueAt: relativeISO(21),
  },
  {
    id: 'design',
    name: 'Design System',
    description: 'Shared components and design tokens',
    icon: 'boxes',
    color: 'blue',
    archived: false,
    memberIds: ['alex', 'mia', 'taylor'],
    dueAt: relativeISO(30),
  },
];
const seeds: [string, string, Task['status'], Task['severity'], number, string][] = [
  ['atlas', 'Finalize API contract', 'BLOCKED', 'HIGH', -3, 'alex'],
  ['atlas', 'Review onboarding flows', 'IN_PROGRESS', 'MEDIUM', 3, 'mia'],
  ['atlas', 'Map activation milestones', 'DONE', 'LOW', -4, 'jordan'],
  ['atlas', 'Publish onboarding research', 'DONE', 'LOW', -5, 'alex'],
  ['atlas', 'Validate task dependencies', 'DONE', 'LOW', -7, 'alex'],
  ['atlas', 'Review customer interviews', 'DONE', 'LOW', -9, 'mia'],
  ['atlas', 'Refine empty states', 'TO_DO', 'LOW', 6, 'jordan'],
  ['website', 'Approve homepage copy', 'IN_PROGRESS', 'MEDIUM', -1, 'alex'],
  ['website', 'QA marketing pages', 'TO_DO', 'LOW', 9, 'sam'],
  ['website', 'Audit old pages', 'DONE', 'LOW', -4, 'taylor'],
  ['website', 'Build landing page', 'DONE', 'LOW', -5, 'mia'],
  ['mobile', 'Resolve auth edge cases', 'BLOCKED', 'CRITICAL', -2, 'jordan'],
  ['mobile', 'Update offline screen', 'TO_DO', 'LOW', 12, 'alex'],
  ['mobile', 'Explore navigation patterns', 'DONE', 'LOW', -8, 'sam'],
  ['design', 'Document interaction states', 'IN_PROGRESS', 'MEDIUM', -1, 'alex'],
  ['design', 'Publish color tokens', 'DONE', 'LOW', -3, 'mia'],
  ['design', 'Review component inventory', 'DONE', 'LOW', -6, 'taylor'],
  ['design', 'Document typography', 'DONE', 'LOW', -8, 'alex'],
];
const tasks: Task[] = seeds.map(([projectId, title, status, severity, offset, assigneeId], i) => ({
  id: `NX-${104 + i}`,
  projectId,
  title,
  status,
  severity,
  dueAt: relativeISO(offset),
  assigneeId,
  version: 1,
  description:
    i === 0
      ? 'Confirm the response schema with the platform team before onboarding work can continue.'
      : '',
}));
const meetings: Meeting[] = [
  {
    id: 'm-3',
    title: 'Atlas launch sync',
    projectId: 'atlas',
    recordingUrl: '',
    date: relativeISO(0, 14),
    status: 'PENDING',
    transcript: [],
    decisions: [],
    risks: [],
    actions: [],
  },
  {
    id: 'm-2',
    title: 'Design weekly',
    projectId: 'design',
    recordingUrl: '',
    date: relativeISO(1, 11),
    status: 'PROCESSING',
    transcript: [],
    decisions: [],
    risks: [],
    actions: [],
  },
  {
    id: 'm-1',
    title: 'Atlas planning & kickoff',
    projectId: 'atlas',
    recordingUrl: '',
    date: relativeISO(-1),
    status: 'COMPLETED',
    transcript: [
      {
        speaker: 'Mia Chen',
        time: 0,
        text: 'Let’s start by looking at the onboarding milestones.',
      },
      {
        speaker: 'Alex Morgan',
        time: 28,
        text: 'We need the API contract confirmed before design handoff.',
      },
    ],
    decisions: ['Prioritize onboarding changes this sprint.'],
    risks: ['The API contract is still awaiting review.'],
    actions: ['Schedule API contract review'],
  },
];
const docs: Document[] = [
  {
    id: 'doc-2',
    title: 'Atlas launch plan.md',
    projectId: 'atlas',
    size: 12640,
    status: 'READY',
    createdAt: relativeISO(-1),
    chunks: [
      'Launch milestones: confirm the API contract, review onboarding flows, and validate rollout readiness.',
      'Launch owners: Alex Morgan and Mia Chen.',
    ],
  },
  {
    id: 'doc-1',
    title: 'Brand guidelines.pdf',
    projectId: 'website',
    size: 241322,
    status: 'READY',
    createdAt: relativeISO(-4),
    chunks: ['Typography, voice and tone, and brand assets for the marketing site.'],
  },
];
const activity: Activity[] = [
  {
    id: 'a-3',
    title: 'Mia Chen completed a task',
    description: 'Review customer interviews · Project Atlas',
    projectId: 'atlas',
    createdAt: new Date(Date.now() - 25 * 60000).toISOString(),
    unread: true,
    type: 'Task',
  },
  {
    id: 'a-2',
    title: 'Jordan Lee mentioned you',
    description: 'Resolve auth edge cases · Mobile App v2',
    projectId: 'mobile',
    createdAt: new Date(Date.now() - 75 * 60000).toISOString(),
    unread: true,
    type: 'Mention',
  },
  {
    id: 'a-1',
    title: 'Launch plan added',
    description: 'Atlas launch plan.md · Project Atlas',
    projectId: 'atlas',
    createdAt: relativeISO(-1),
    type: 'Document',
  },
];
const runs: Run[] = [
  {
    id: 'run-3',
    prompt: 'Prepare the Atlas release checklist',
    status: 'WAITING_FOR_APPROVAL',
    createdAt: relativeISO(0),
    steps: ['Queued', 'Plan created', 'Tool calls proposed'],
  },
  {
    id: 'run-2',
    prompt: 'Draft a digest for the design team',
    status: 'COMPLETED',
    createdAt: relativeISO(-1),
    steps: ['Queued', 'Plan created', 'Draft generated'],
  },
];
const approvals: Approval[] = [
  {
    id: 'ap-3',
    runId: 'run-3',
    tool: 'task.create',
    severity: 'MEDIUM',
    status: 'PENDING',
    parameters: { projectId: 'atlas', title: 'Review release checklist' },
  },
  {
    id: 'ap-2',
    runId: 'run-3',
    tool: 'notification.send',
    severity: 'HIGH',
    status: 'PENDING',
    parameters: { channel: 'release-team', message: 'Atlas release checklist is ready.' },
  },
  {
    id: 'ap-1',
    runId: 'run-2',
    tool: 'digest.preview',
    severity: 'LOW',
    status: 'APPROVED',
    executed: true,
    parameters: { team: 'design' },
  },
];
const copy = <T>(v: T): T => structuredClone(v);
export const createStore = (seed: boolean) => ({
  projects: copy(seed ? projects : []),
  tasks: copy(seed ? tasks : []),
  meetings: copy(seed ? meetings : []),
  docs: copy(seed ? docs : []),
  activity: copy(seed ? activity : []),
  members: copy(people),
  edges: copy(
    seed
      ? [
          { id: 'edge-1', from: 'NX-104', to: 'NX-105' },
          { id: 'edge-2', from: 'NX-105', to: 'NX-110' },
        ]
      : ([] as Edge[]),
  ),
  comments: copy(
    seed
      ? [
          {
            id: 'c-1',
            taskId: 'NX-104',
            author: 'Mia Chen',
            text: 'Waiting on the final schema from platform.',
            mentionedUserIds: ['alex'],
            createdAt: relativeISO(-1),
          },
        ]
      : ([] as Comment[]),
  ),
  runs: copy(seed ? runs : []),
  approvals: copy(seed ? approvals : []),
  automations: copy(
    seed
      ? [
          {
            id: 'auto-1',
            trigger: 'Task status changes',
            field: 'Status',
            operator: 'Equals',
            value: 'Blocked',
            channel: 'In-app',
            enabled: true,
          },
        ]
      : ([] as Automation[]),
  ),
  integrations: copy([
    { id: 'github', name: 'GitHub', connected: false },
    { id: 'google-calendar', name: 'Google Calendar', connected: false },
  ] as Integration[]),
  preferences: { email: true, inApp: true, muted: [], digest: 'Weekly' } as Preferences,
  sessions: copy([
    {
      id: 'current',
      label: 'Current browser',
      lastActive: new Date().toISOString(),
      current: true,
    },
    { id: 'previous', label: 'Chrome on macOS', lastActive: relativeISO(-5), current: false },
  ] as LoginSession[]),
  budget: { amount: '100.00', currency: 'USD' },
  analyses: new Map<string, Analysis>(),
  uploads: new Map<string, { file?: Blob; confirmed?: number }>(),
});
