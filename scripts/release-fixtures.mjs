import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

export const fromApi = createRequire(resolve('apps/api/package.json'));
export const { PrismaClient } = fromApi('@prisma/client');
export const epoch = new Date('2026-12-08T00:00:00Z');
export const profiles = {
  benchmark: { tenants: 4, projects: 20, tasks: 900, comments: 320, documents: 60, meetings: 25 },
  demo: { tenants: 2, projects: 3, tasks: 24, comments: 12, documents: 8, meetings: 4 },
};
export const roles = ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER'];
const subjects = [
  'authentication rollout',
  'billing reconciliation',
  'notification delivery',
  'search relevance',
  'release observability',
  'calendar synchronization',
  'document governance',
  'deployment readiness',
];
const milestones = ['Design', 'Implementation', 'Verification', 'Rollout'];
export const tenantSlug = (tenant) => `release21-workspace-${tenant}`;
export const emailFor = (tenant, role) => `phase21-${tenant}-${role.toLowerCase()}@example.test`;
export function fixtureId(...components) {
  const id = createHash('sha256')
    .update(JSON.stringify(['nexora-phase21-v1', ...components]))
    .digest('hex');
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-a${id.slice(17, 20)}-${id.slice(20, 32)}`;
}
export function probeFor(tenant, project) {
  return `Release runbook marker ${tenant} ${project} ${subjects[project % subjects.length]}`;
}

export { localApi, releaseDatabase, releasePassword } from './release-environment.mjs';

export async function seedWorkspace(db, profile, password) {
  const { hashPassword } = fromApi('@nexora/auth');
  const { DeterministicEmbeddingProvider } = fromApi('@nexora/search');
  const digest = await hashPassword(password);
  const embedding = new DeterministicEmbeddingProvider(1536);
  for (let t = 0; t < profile.tenants; t++) {
    const tenantId = fixtureId('tenant', t);
    await db.tenant.createMany({
      data: [
        { id: tenantId, name: `Launch workspace ${t + 1}`, slug: tenantSlug(t), createdAt: epoch },
      ],
      skipDuplicates: true,
    });
    for (const role of roles) {
      const userId = fixtureId('user', t, role);
      const details = { passwordHash: digest, emailVerifiedAt: epoch };
      await db.user.upsert({
        where: { id: userId },
        update: details,
        create: {
          id: userId,
          email: emailFor(t, role),
          name: `Release ${role} ${t + 1}`,
          ...details,
        },
      });
      await db.membership.createMany({
        skipDuplicates: true,
        data: [{ tenantId, userId, role, status: 'ACTIVE' }],
      });
    }
    const owner = fixtureId('user', t, 'OWNER');
    for (let p = 0; p < profile.projects; p++) {
      const projectId = fixtureId('project', t, p);
      const subject = subjects[p % subjects.length];
      const scope = { tenantId, projectId };
      const tasks = Array.from({ length: profile.tasks }, (_, i) => ({
        ...scope,
        id: fixtureId('task', t, p, i),
        title: i < 4 ? `${milestones[i]} ${subject}` : `${subject} work item ${p}-${i}`,
        description: `Validate ${subject} with regression checklist, owner handoff and rollout evidence. Track item ${i}.`,
        createdBy: owner,
        assigneeId: fixtureId('user', t, roles[i % roles.length]),
        status: ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE'][i % 4],
        priority: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'][i % 4],
        estimatedHours: 1 + (i % 24),
        isMilestone: i < 4,
        dueDate: new Date(epoch.getTime() + ((i % 60) - 30) * 86_400_000),
        createdAt: new Date(epoch.getTime() + i * 1000),
      }));
      const documents = Array.from({ length: profile.documents }, (_, i) => {
        const id = fixtureId('document', t, p, i);
        const content =
          i === 0
            ? probeFor(t, p)
            : `${subject} playbook ${t}-${p}-${i}. Verify handoff, test results and acceptance criteria before rollout.`;
        return {
          id,
          content,
          row: {
            ...scope,
            id,
            name: `${subject} playbook ${i}.txt`,
            mimeType: 'text/plain',
            sizeBytes: Buffer.byteLength(content),
            storageKey: `release21/${tenantId}/${projectId}/${id}`,
            uploadedBy: owner,
            status: 'PROCESSED',
            scannedAt: epoch,
            createdAt: epoch,
          },
        };
      });
      const vectors = await embedding.generateEmbeddings(documents.map((doc) => doc.content));
      await db.$transaction(
        async (tx) => {
          await tx.project.createMany({
            skipDuplicates: true,
            data: [
              {
                ...scope,
                id: projectId,
                name: `${subject} wave ${p + 1}`,
                slug: `launch-${p}`,
                ownerId: owner,
                createdBy: owner,
                status: 'ACTIVE',
                createdAt: epoch,
              },
            ].map(({ projectId: _, ...row }) => row),
          });
          const projectRoles = [
            ['OWNER', 'OWNER'],
            ['MANAGER', 'EDITOR'],
            ['MEMBER', 'EDITOR'],
            ['VIEWER', 'VIEWER'],
          ];
          await tx.projectMember.createMany({
            skipDuplicates: true,
            data: projectRoles
              .filter(([role]) => role === 'OWNER' || (role === 'VIEWER' ? p === 0 : p % 2 === 0))
              .map(([user, role]) => ({ projectId, userId: fixtureId('user', t, user), role })),
          });
          await tx.task.createMany({ data: tasks, skipDuplicates: true });
          const edges = tasks.flatMap((task, i) =>
            [1, 5]
              .filter(
                (step) => i + step < tasks.length && (step === 1 ? i % 20 < 19 : i % 11 === 0),
              )
              .map((step) => ({
                tenantId,
                id: fixtureId('edge', t, p, i, step),
                sourceTaskId: task.id,
                targetTaskId: tasks[i + step].id,
                dependencyType: 'BLOCKS',
                createdBy: owner,
              })),
          );
          await tx.taskDependency.createMany({ data: edges, skipDuplicates: true });
          await tx.comment.createMany({
            skipDuplicates: true,
            data: Array.from({ length: profile.comments }, (_, i) => ({
              tenantId,
              id: fixtureId('comment', t, p, i),
              entityType: 'TASK',
              entityId: tasks[i % tasks.length].id,
              authorId: fixtureId('user', t, roles[i % roles.length]),
              content: `Review ${subject} checklist and update rollout evidence for item ${i}.`,
              createdAt: new Date(epoch.getTime() + i * 1000),
            })),
          });
          await tx.document.createMany({
            data: documents.map((doc) => doc.row),
            skipDuplicates: true,
          });
          await tx.documentChunk.createMany({
            skipDuplicates: true,
            data: documents.map((doc, i) => ({
              tenantId,
              id: fixtureId('chunk', t, p, i),
              documentId: doc.id,
              chunkIndex: 0,
              content: doc.content,
              tokenCount: Math.ceil(doc.content.length / 4),
            })),
          });
          await tx.$executeRaw`
          UPDATE document_chunks chunk SET embedding_vector = row.embedding::vector
          FROM unnest(${documents.map((_, i) => fixtureId('chunk', t, p, i))}::uuid[],
                      ${vectors.map((vector) => '[' + vector.join(',') + ']')}::text[]) AS row(id, embedding)
          WHERE chunk.tenant_id = ${tenantId}::uuid AND chunk.id = row.id AND chunk.embedding_vector IS NULL
        `;
          await tx.meeting.createMany({
            skipDuplicates: true,
            data: Array.from({ length: profile.meetings }, (_, i) => ({
              ...scope,
              id: fixtureId('meeting', t, p, i),
              title: `${subject} stakeholder review ${i + 1}`,
              description: 'Discuss rollout dependencies, open risks and owner commitments.',
              scheduledAt: new Date(epoch.getTime() + (i + 1) * 86_400_000),
              durationSeconds: 1800,
              createdBy: owner,
            })),
          });
          for (const [i, status] of ['COMPLETED', 'WAITING_FOR_APPROVAL'].entries()) {
            const agentRunId = fixtureId('run', t, p, i);
            const actionId = fixtureId('action', t, p, i);
            const input = { taskId: tasks[4].id, status: 'IN_PROGRESS' };
            const toolName = i ? 'update_task' : 'get_task';
            await tx.agentRun.createMany({
              skipDuplicates: true,
              data: [
                {
                  ...scope,
                  id: agentRunId,
                  userId: owner,
                  title: `Review ${subject}`,
                  prompt: `Verify ${subject} readiness`,
                  status,
                  totalSteps: 1,
                  currentStep: 1,
                  createdAt: epoch,
                },
              ],
            });
            await tx.agentAction.createMany({
              skipDuplicates: true,
              data: [
                {
                  id: actionId,
                  agentRunId,
                  tenantId,
                  stepIndex: 0,
                  toolName,
                  input: i ? input : { taskId: input.taskId },
                  status: i ? 'WAITING_APPROVAL' : 'COMPLETED',
                  idempotencyKey: actionId,
                  requiresApproval: Boolean(i),
                  riskLevel: i ? 'HIGH' : 'LOW',
                },
              ],
            });
            if (i)
              await tx.agentApproval.createMany({
                skipDuplicates: true,
                data: [
                  {
                    id: fixtureId('approval', t, p, i),
                    tenantId,
                    agentRunId,
                    actionId,
                    toolName,
                    input,
                    inputHash: createHash('sha256')
                      .update(JSON.stringify({ status: input.status, taskId: input.taskId }))
                      .digest('hex'),
                    riskLevel: 'HIGH',
                    expiresAt: new Date(epoch.getTime() + 30 * 86_400_000),
                  },
                ],
              });
          }
        },
        { timeout: 90_000 },
      );
    }
    process.stdout.write(`Seeded ${tenantSlug(t)}\n`);
  }
}
