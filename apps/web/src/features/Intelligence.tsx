import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { aiApi, projectApi } from '@/client/runtime';
import type { Insight } from '@/client/ai-api';
import { formText } from '@/shared/forms';
import { human, stamp } from '@/shared/model';
import { Guard } from '@/shared/query-states';
import { useRead, useRefresh, useWorkspace } from '@/shared/state';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  SectionTitle,
} from '@/shared/ui';

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const label = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function Intelligence({
  projectId,
  open,
}: {
  projectId: string;
  open: (id: string) => void;
}) {
  const { has, setCopilot } = useWorkspace();
  const enabled = (
    ['project.read', 'task.read', 'comment.read', 'meeting.read', 'document.read'] as const
  ).every(has);
  const query = useRead(
    'project-intelligence',
    (signal) => aiApi.intelligence(projectId, signal),
    projectId,
    enabled,
    (value) => (value?.stale ? 4000 : 15000),
  );
  const overview = useRead(
    'intelligence-overview',
    (signal) => aiApi.project(projectId, signal),
    projectId,
    enabled,
  );
  const [mode, setMode] = useState('All insights');
  const [selected, setSelected] = useState<Insight>();
  const [task, setTask] = useState('');
  const impact = useRead(
    'intelligence-impact',
    (signal) => aiApi.impact(projectId, task, signal),
    { projectId, task },
    enabled && Boolean(task),
    (value) => (value?.stale ? 4000 : false),
  );
  const current = query.data;
  const insights = (current?.insights ?? []).filter((item): item is Insight =>
    Boolean(item && typeof item === 'object' && 'id' in item && 'recommendations' in item),
  );
  const snapshot = object(current?.snapshot);
  const names = new Map(
    overview.data?.graph.nodes.items.map((node) => [node.id, node.title]) ?? [],
  );
  const blockers = list(snapshot.signals)
    .map(object)
    .filter((signal) => ['BLOCKER', 'DELAY'].includes(label(signal.kind)));
  if (!enabled) return null;
  return (
    <>
      <Card className="p-5">
        <SectionTitle
          title="Project health history"
          action={
            has('project.create') &&
            has('task.create') && (
              <Link
                className="button button-secondary"
                to={`/project-plans?project=${encodeURIComponent(projectId)}`}
              >
                Plan from a brief
              </Link>
            )
          }
        />
        <Guard query={overview}>
          {overview.data?.healthHistory?.length ? (
            overview.data.healthHistory.map((point) => (
              <div className="timeline-row" key={point.analyzedAt}>
                <strong>Risk score {point.score}</strong>
                <Badge>{human(point.severity)}</Badge>
                <span>{stamp(point.analyzedAt)}</span>
              </div>
            ))
          ) : (
            <p className="text-muted">No health history available.</p>
          )}
        </Guard>
      </Card>
      <Card className="p-5">
        <SectionTitle
          title="Proactive intelligence"
          action={
            has('agent.execute') && (
              <Link
                className="button button-secondary"
                to={`/agents?projectId=${encodeURIComponent(projectId)}`}
              >
                Run project agent
              </Link>
            )
          }
        />
        <Guard query={query}>
          {current?.stale ? (
            <EmptyState title="Intelligence is being recomputed" />
          ) : (
            <>
              {blockers.length > 0 && (
                <details className="mb-4">
                  <summary>Reported blockers and delays ({blockers.length})</summary>
                  {blockers.map((signal, index) => (
                    <article className="approval-row" key={index}>
                      <Badge>{human(label(signal.classification))}</Badge>{' '}
                      <strong>{human(label(signal.kind))}</strong>
                      <p>{label(signal.text)}</p>
                      {label(signal.taskId) && (
                        <Button variant="ghost" onClick={() => open(label(signal.taskId))}>
                          {names.get(label(signal.taskId)) ?? 'Open linked task'}
                        </Button>
                      )}
                    </article>
                  ))}
                </details>
              )}
              <div className="segmented mb-4" aria-label="Insight type">
                {['All insights', 'Duplicate work'].map((type) => (
                  <button key={type} aria-pressed={mode === type} onClick={() => setMode(type)}>
                    {type}
                  </button>
                ))}
              </div>
              {snapshot.incomplete === true && (
                <p className="text-muted">The analysis covers a limited set of project records.</p>
              )}
              {insights
                .filter((item) => mode === 'All insights' || item.kind === 'DUPLICATE_WORK')
                .map((item) => {
                  const detail = object(item.details);
                  const evidence = object(detail.evidence);
                  const explanation = object(detail.explanation);
                  const taskId = label(detail.taskId);
                  const evidenceType = label(evidence.entityType);
                  const evidenceId = label(evidence.entityId);
                  return (
                    <article className="approval-row" key={item.id}>
                      <div className="flex flex-wrap items-center gap-2">
                        <strong>{human(item.kind)}</strong>
                        <Badge>{human(item.status)}</Badge>
                      </div>
                      {typeof explanation.score === 'number' && (
                        <p>
                          Similarity {Math.round(explanation.score * 100)}% ? Lexical{' '}
                          {Math.round(Number(explanation.lexical ?? 0) * 100)}% ? Semantic{' '}
                          {Math.round(Number(explanation.semantic ?? 0) * 100)}%
                        </p>
                      )}
                      {list(explanation.sharedTerms).length > 0 && (
                        <p>Shared terms {list(explanation.sharedTerms).map(label).join(', ')}</p>
                      )}
                      {list(detail.endpoints).map((endpoint, index) => {
                        const source = object(endpoint);
                        return (
                          <p key={index}>
                            {label(source.type) === 'TASK' && label(source.id) ? (
                              <Button variant="ghost" onClick={() => open(label(source.id))}>
                                {label(source.title) || label(source.id)}
                              </Button>
                            ) : (
                              label(source.title)
                            )}
                          </p>
                        );
                      })}
                      {evidenceType && (
                        <p>
                          {human(label(evidence.classification))} · {human(evidenceType)} ·{' '}
                          {evidenceId}
                        </p>
                      )}
                      {evidenceType === 'TASK' && evidenceId && (
                        <Button variant="ghost" onClick={() => open(evidenceId)}>
                          Open evidence task
                        </Button>
                      )}
                      {evidenceType === 'COMMENT' &&
                        (taskId ? (
                          <Button variant="ghost" onClick={() => open(taskId)}>
                            Open task discussion
                          </Button>
                        ) : (
                          <Link
                            className="text-link"
                            to={`/projects/${encodeURIComponent(projectId)}/activity`}
                          >
                            Open project activity
                          </Link>
                        ))}
                      {['DOCUMENT', 'MEETING'].includes(evidenceType) && evidenceId && (
                        <Link
                          className="text-link"
                          to={`/${evidenceType.toLowerCase()}s/${encodeURIComponent(evidenceId)}`}
                        >
                          Open evidence
                        </Link>
                      )}
                      {label(detail.mitigation) && <p>{label(detail.mitigation)}</p>}
                      {item.recommendations.map((recommendation, index) => (
                        <div key={index}>
                          <strong>{human(recommendation.type)}</strong>
                          {'reason' in recommendation && <p>{recommendation.reason}</p>}
                          {'steps' in recommendation &&
                            list(recommendation.steps).map((step, i) => (
                              <p key={i}>{label(step)}</p>
                            ))}
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        {taskId && (
                          <Button variant="ghost" onClick={() => open(taskId)}>
                            Open affected task
                          </Button>
                        )}
                        {taskId &&
                          ['RELEASE_RISK', 'DEPENDENCY_BOTTLENECK'].includes(item.kind) && (
                            <Button variant="secondary" onClick={() => setTask(taskId)}>
                              View downstream impact
                            </Button>
                          )}
                        {has('ai.query') && overview.data?.project && taskId && (
                          <Button
                            variant="ghost"
                            onClick={() =>
                              setCopilot({
                                id: projectId,
                                name: overview.data.project.name,
                                prompt: `Using authorized evidence for this project, suggest mitigation options for ${human(item.kind).toLowerCase()} on task ${names.get(taskId) ?? taskId}. Include tradeoffs and list what still needs confirmation.`,
                              })
                            }
                          >
                            Draft mitigation with Copilot
                          </Button>
                        )}
                        {has('task.update') && (
                          <Button variant="secondary" onClick={() => setSelected(item)}>
                            Review insight
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
              {!insights.some(
                (item) => mode === 'All insights' || item.kind === 'DUPLICATE_WORK',
              ) && (
                <EmptyState
                  title={
                    mode === 'All insights' ? 'No current insights' : 'No duplicate suggestions'
                  }
                />
              )}
            </>
          )}
        </Guard>
      </Card>
      {selected && (
        <ReviewInsight
          projectId={projectId}
          item={selected}
          onClose={() => setSelected(undefined)}
        />
      )}
      {task && (
        <Modal title="Downstream impact" onClose={() => setTask('')}>
          <Guard query={impact}>
            {impact.data?.stale ? (
              <p>Impact is being recomputed.</p>
            ) : impact.data?.impact ? (
              <>
                <p>
                  Confidence {human(impact.data.impact.confidence)} · Estimated delay{' '}
                  {impact.data.impact.delayHours ?? 'unknown'} hours
                </p>
                <p>Critical path estimate {impact.data.impact.criticalHours ?? 'unknown'} hours</p>
                {(['affected', 'criticalPath', 'milestones'] as const).map((key) => (
                  <div key={key}>
                    <SectionTitle
                      title={
                        key === 'affected'
                          ? 'Affected tasks'
                          : key === 'criticalPath'
                            ? 'Critical path'
                            : 'Affected milestones'
                      }
                    />
                    {impact.data?.impact?.[key].map((id) => (
                      <Button
                        key={id}
                        variant="ghost"
                        onClick={() => {
                          setTask('');
                          open(id);
                        }}
                      >
                        {names.get(id) ?? id}
                      </Button>
                    ))}
                  </div>
                ))}
                {impact.data.impact.assumptions.map((value) => (
                  <p key={value}>{value}</p>
                ))}
              </>
            ) : (
              <EmptyState title="No impact estimate available" />
            )}
          </Guard>
        </Modal>
      )}
    </>
  );
}

function ReviewInsight({
  projectId,
  item,
  onClose,
}: {
  projectId: string;
  item: Insight;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const { has } = useWorkspace();
  const [feedback, setFeedback] = useState('');
  const taskId = label(object(item.details).taskId);
  const canPropose =
    has('agent.execute') && Boolean(taskId) && !['DISMISSED', 'RESOLVED'].includes(item.status);
  const members = useRead(
    'project-members',
    (signal) => projectApi.members(projectId, signal),
    projectId,
    canPropose,
  );
  const review = useMutation({
    mutationFn: (status: Insight['status']) =>
      aiApi.review(projectId, item.id, { status, feedback: feedback.trim() || undefined }),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const mitigation = useMutation({
    mutationFn: (form: FormData) => {
      const priority = formText(form, 'priority');
      const due = formText(form, 'due-date');
      const assignment = formText(form, 'assignee');
      if (
        priority !== '' &&
        priority !== 'HIGH' &&
        priority !== 'URGENT' &&
        priority !== 'MEDIUM' &&
        priority !== 'LOW'
      )
        throw new Error('Choose a priority from the list.');
      if (!priority && !due && !assignment)
        throw new Error('Choose a priority, deadline or assignee.');
      return aiApi.mitigate(projectId, item.id, {
        priority: priority || undefined,
        dueDate: due ? new Date(due).toISOString() : undefined,
        assigneeId: assignment === 'unassigned' ? null : assignment || undefined,
      });
    },
    onSuccess: refresh,
  });
  return (
    <Modal title="Review insight" onClose={onClose}>
      <p>
        {human(item.kind)} · {human(item.status)}
      </p>
      <Field label="Feedback (optional)" name="insight-feedback">
        <textarea
          id="insight-feedback"
          maxLength={1000}
          value={feedback}
          onChange={(event) => setFeedback(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        {(
          [
            'ACKNOWLEDGED',
            'DISMISSED',
            'RESOLVED',
            ...(item.kind === 'DUPLICATE_WORK' ? ['CONFIRMED' as const] : []),
          ] as const
        ).map((status) => (
          <Button
            key={status}
            variant="secondary"
            disabled={review.isPending || status === item.status}
            onClick={() => review.mutate(status)}
          >
            {
              {
                ACKNOWLEDGED: 'Acknowledge',
                DISMISSED: 'Dismiss',
                RESOLVED: 'Resolve',
                CONFIRMED: 'Confirm duplicate',
              }[status]
            }
          </Button>
        ))}
      </div>
      {review.isError && (
        <ErrorState
          error={review.error}
          retry={() => {
            void refresh();
            onClose();
          }}
        />
      )}
      {canPropose && (
        <form
          className="form-stack mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            mitigation.mutate(new FormData(event.currentTarget));
          }}
        >
          <SectionTitle title="Propose a task change" description={taskId} />
          <Guard query={members}>
            <Field label="Proposed assignee" name="assignee">
              <select id="assignee" name="assignee">
                <option value="">Keep current assignee</option>
                <option value="unassigned">Unassign</option>
                {members.data?.map((member) => (
                  <option value={member.userId} key={member.userId}>
                    {member.user.name}
                  </option>
                ))}
              </select>
            </Field>
          </Guard>
          <Field label="Priority" name="priority">
            <select id="priority" name="priority">
              <option value="">Keep current priority</option>
              {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((value) => (
                <option key={value} value={value}>
                  {human(value)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Proposed due date" name="due-date">
            <input id="due-date" type="datetime-local" name="due-date" />
          </Field>
          <Button type="submit" disabled={mitigation.isPending || Boolean(mitigation.data)}>
            Request approval
          </Button>
          {mitigation.data &&
            (has('agent.approve') ? (
              <Link
                className="text-link"
                to={`/agents?view=approvals&approval=${mitigation.data.approvalId}`}
              >
                Open approval request
              </Link>
            ) : (
              <p role="status">Approval requested.</p>
            ))}
          {mitigation.isError && (
            <ErrorState
              error={mitigation.error}
              retry={() => {
                void refresh();
                onClose();
              }}
            />
          )}
        </form>
      )}
    </Modal>
  );
}
