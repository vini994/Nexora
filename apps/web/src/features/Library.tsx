import { Comments } from './Collaboration';
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Download,
  FileText,
  Plus,
  Search,
  UploadCloud,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, isMock, knowledgeApi } from '@/client/runtime';
import { putSignedFile, type SignedTransfer } from '@/client/knowledge-api';
import { human, stamp, type Meeting } from '@/shared/model';
import { formText } from '@/shared/forms';
import { Guard, More } from '@/shared/query-states';
import { usePage, useRead, useRefresh, useWorkspace } from '@/shared/state';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  NoAccess,
  PageTitle,
  SectionTitle,
  Skeleton,
} from '@/shared/ui';

const tone = (status: string) =>
  ['COMPLETED', 'READY'].includes(status)
    ? 'green'
    : status === 'FAILED'
      ? 'rose'
      : status === 'PROCESSING'
        ? 'violet'
        : 'amber';
export function Meetings() {
  const [q, setQ] = useState(''),
    [create, setCreate] = useState(false),
    { has } = useWorkspace();
  const canCreate = has(isMock ? 'task.write' : 'meeting.create');
  const canRead = isMock || has('meeting.read');
  const list = usePage('meetings', api.meetings, { q }, canRead);
  if (!canRead) return <NoAccess />;
  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE / MEETINGS"
        title="Meetings"
        description="Recordings, decisions, and action items in one place."
        action={
          canCreate && (
            <Button onClick={() => setCreate(true)}>
              <Plus size={18} /> Add meeting
            </Button>
          )
        }
      />
      <div className="toolbar">
        <div className="input-icon">
          <Search size={17} />
          <input
            aria-label="Search meetings"
            placeholder="Search meetings…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <Guard query={list}>
        {list.items.length ? (
          <Card>
            <DataTable
              headers={['Meeting', 'Date', 'Status', '']}
              rows={list.items.map((m) => [
                <Link className="table-task" to={`/meetings/${m.id}`}>
                  <AudioLines size={19} />
                  <strong>{m.title}</strong>
                </Link>,
                stamp(m.date),
                <Badge tone={tone(m.status)}>{human(m.status)}</Badge>,
                <Link
                  className="button button-ghost icon-button"
                  aria-label={`Open ${m.title}`}
                  to={`/meetings/${m.id}`}
                >
                  <ArrowRight size={17} />
                </Link>,
              ])}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState
              title={q ? 'No matching meetings' : 'No meetings yet'}
              description="Add a recording URL to bring meeting notes into your workspace."
              action={
                q ? (
                  <Button variant="secondary" onClick={() => setQ('')}>
                    Clear search
                  </Button>
                ) : canCreate ? (
                  <Button onClick={() => setCreate(true)}>Add meeting</Button>
                ) : (
                  <Link className="button button-secondary" to="/">
                    Back to dashboard
                  </Link>
                )
              }
            />
          </Card>
        )}
        <More query={list} />
      </Guard>
      {create && <MeetingForm onClose={() => setCreate(false)} />}
    </>
  );
}
function MeetingForm({ onClose }: { onClose: () => void }) {
  const projects = usePage('meeting-projects', api.projects, { limit: 50 }),
    refresh = useRefresh(),
    navigate = useNavigate();
  const { has, toast } = useWorkspace();
  const m = useMutation({
    mutationFn: async (input: Pick<Meeting, 'title' | 'projectId' | 'date' | 'recordingUrl'>) => {
      if (isMock) return api.createMeeting(input);
      const saved = await knowledgeApi.createMeeting(
        input.title,
        input.projectId,
        input.date || undefined,
      );
      if (input.recordingUrl) {
        try {
          await knowledgeApi.attachRecording(saved.id, input.recordingUrl);
        } catch {
          toast('Meeting saved. Attach the recording from the meeting page.');
        }
      }
      return saved;
    },
    onSuccess: async (saved) => {
      await refresh();
      onClose();
      void navigate(`/meetings/${saved.id}`);
    },
  });
  return (
    <Modal
      title="Add meeting"
      description={
        isMock
          ? 'Provide a recording URL. Recording file uploads are not supported.'
          : 'Add a meeting and optionally attach a recording.'
      }
      onClose={onClose}
    >
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          m.mutate({
            title: formText(f, 'title'),
            projectId: formText(f, 'projectId'),
            recordingUrl: formText(f, 'recordingUrl'),
            date: f.get('date')
              ? new Date(formText(f, 'date')).toISOString()
              : new Date().toISOString(),
          });
        }}
      >
        <Field name="title" label="Meeting title">
          <input id="title" name="title" required />
        </Field>
        <Field name="projectId" label="Project">
          <select id="projectId" name="projectId">
            <option value="">No project</option>
            {projects.items.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field name="date" label="Meeting date">
          <input id="date" name="date" type="datetime-local" />
        </Field>
        {(isMock || has('meeting.process')) && (
          <Field name="recordingUrl" label="Recording URL" error={m.error}>
            <input
              id="recordingUrl"
              name="recordingUrl"
              type="url"
              placeholder="https://…"
              required={isMock}
            />
          </Field>
        )}
        {m.isError && (
          <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
        )}
        <Button type="submit" disabled={m.isPending}>
          {m.isPending ? 'Adding…' : 'Add meeting'}
        </Button>
      </form>
    </Modal>
  );
}
export function MeetingDetail() {
  const { id = '' } = useParams();
  const { has, toast } = useWorkspace();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const audio = useRef<HTMLAudioElement>(null);
  const [edit, setEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [record, setRecord] = useState(false);
  const [target, setTarget] = useState('');
  const [done, setDone] = useState<string[]>([]);
  const canRead = isMock || has('meeting.read');
  const q = useRead(
    'meeting',
    (signal) => api.meeting(id, signal),
    id,
    canRead,
    (data) =>
      data && (data.status === 'PROCESSING' || (data.status === 'PENDING' && data.recordingUrl))
        ? 3000
        : false,
  );
  const data = q.data;
  const playback = useRead(
    'recording-playback',
    (signal) => knowledgeApi.playback(id, signal),
    { id, uploadId: data?.recordingUploadId },
    Boolean(data?.hasManagedRecording),
    (ticket) => (ticket ? Math.max(1000, (ticket.expiresInSeconds - 30) * 1000) : false),
  );
  const audioSource = playback.data?.url || data?.recordingUrl;
  const actionItems: NonNullable<Meeting['actionItems']> =
    data?.actionItems ??
    data?.actions.map((title) => ({ id: title, title, status: 'PENDING' })) ??
    [];
  const targets = usePage(
    'meeting-action-projects',
    api.projects,
    {},
    Boolean(data && !data.projectId && has('task.create')),
  );
  const m = useMutation({
    mutationFn: async ({
      id: actionId,
      title,
      projectId,
    }: {
      id: string;
      title: string;
      projectId: string;
    }) => {
      if (isMock) await api.saveTask({ title, projectId });
      else await knowledgeApi.convertAction(id, actionId, projectId || undefined);
    },
    onSuccess: async (_, item) => {
      if (isMock) setDone((previous) => [...previous, item.id]);
      await refresh();
      toast('Action item converted to task');
    },
  });
  const remove = useMutation({
    mutationFn: () => knowledgeApi.deleteMeeting(id),
    onSuccess: async () => {
      await refresh();
      void navigate('/meetings');
    },
  });
  const time = (seconds: number) => {
    const whole = isMock ? seconds : Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  };
  if (!canRead) return <NoAccess />;
  return (
    <>
      <Link to="/meetings" className="text-link back-link">
        <ArrowLeft size={17} /> Meetings
      </Link>
      <Guard query={q}>
        {data && (
          <>
            <PageTitle
              title={data.title}
              description={stamp(data.date)}
              action={
                <>
                  <Badge tone={tone(data.status)}>{human(data.status)}</Badge>
                  {!isMock && has('meeting.update') && (
                    <Button variant="secondary" onClick={() => setEdit(true)}>
                      Edit meeting
                    </Button>
                  )}
                  {!isMock && has('meeting.delete') && (
                    <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
                      Delete meeting
                    </Button>
                  )}
                </>
              }
            />
            <div className="dashboard-grid">
              <Card className="p-5">
                <SectionTitle title="Recording & transcript" />
                {!isMock &&
                  has('meeting.process') &&
                  data.errorReason !== 'RECONCILIATION_REQUIRED' &&
                  data.status !== 'PROCESSING' &&
                  data.status !== 'COMPLETED' &&
                  data.status !== 'CANCELLED' && (
                    <Button variant="secondary" onClick={() => setRecord(true)}>
                      {data.status === 'FAILED' ? 'Retry recording' : 'Attach recording'}
                    </Button>
                  )}
                {audioSource ? (
                  <audio
                    ref={audio}
                    controls
                    className="w-full mb-4"
                    src={audioSource}
                    preload="none"
                  />
                ) : playback.isError ? (
                  <ErrorState error={playback.error} retry={() => void playback.refetch()} />
                ) : data.hasManagedRecording ? (
                  <Skeleton rows={1} />
                ) : (
                  <p className="text-muted mb-4">
                    {isMock
                      ? 'No recording URL available.'
                      : 'No recording available for playback.'}
                  </p>
                )}
                {data.status === 'CANCELLED' ? (
                  <EmptyState title="Meeting cancelled" />
                ) : data.status === 'FAILED' ? (
                  <EmptyState
                    title="Transcription failed"
                    description={
                      isMock
                        ? 'The demo cannot transcribe recordings. With a live API, check that the recording URL can be accessed.'
                        : data.errorReason === 'RECONCILIATION_REQUIRED'
                          ? 'Ask a workspace operator to review the provider request before processing again.'
                          : 'The recording could not be processed. Attach it again or choose another recording.'
                    }
                    action={
                      <Button variant="secondary" onClick={() => void q.refetch()}>
                        Check status
                      </Button>
                    }
                  />
                ) : !isMock &&
                  data.status === 'PENDING' &&
                  !data.recordingUrl &&
                  !data.recordingUploadId ? (
                  <EmptyState title="No recording attached" />
                ) : data.status !== 'COMPLETED' ? (
                  <>
                    <p className="text-muted">
                      {human(data.status)} · Transcript will appear here when ready.
                    </p>
                    <Skeleton rows={2} />
                  </>
                ) : data.transcript.length ? (
                  data.transcript.map((t, i) => (
                    <div className="transcript-row" key={i}>
                      <Button
                        variant="ghost"
                        disabled={!audioSource}
                        onClick={() => {
                          if (audio.current) audio.current.currentTime = t.time;
                        }}
                      >
                        {time(t.time)}
                      </Button>
                      <div>
                        <strong>{t.speaker}</strong>
                        <p>{t.text}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState
                    title="No transcript available"
                    action={
                      <Link className="text-link" to="/meetings">
                        Browse meetings
                      </Link>
                    }
                  />
                )}
              </Card>
              <Card className="p-5">
                {(
                  [
                    ['Decisions', data.decisions],
                    ['Risks', data.risks],
                  ] as const
                ).map(([label, items]) => (
                  <div className="mb-5" key={label}>
                    <SectionTitle title={label} />
                    {items.length ? (
                      items.map((t) => (
                        <div key={t} className="comment">
                          <p>{t}</p>
                        </div>
                      ))
                    ) : (
                      <p className="text-muted">None recorded.</p>
                    )}
                  </div>
                ))}
                {data.summary && (
                  <div className="mb-5">
                    <SectionTitle title="Summary" />
                    <p>{data.summary}</p>
                  </div>
                )}
                <div className="mb-5">
                  <SectionTitle title="Action items" />
                  {!data.projectId &&
                    data.actionItems?.some((item) => item.status === 'PENDING') &&
                    has('task.create') && (
                      <Field name="action-project" label="Task project">
                        <select
                          id="action-project"
                          value={target}
                          onChange={(event) => setTarget(event.target.value)}
                        >
                          <option value="">Select project</option>
                          {targets.items.map((project) => (
                            <option value={project.id} key={project.id}>
                              {project.name}
                            </option>
                          ))}
                        </select>
                        <More query={targets} />
                      </Field>
                    )}
                  {actionItems.map((item) => (
                    <div key={item.id} className="comment">
                      {isMock ? <p>{item.title}</p> : <strong>{item.title}</strong>}
                      {'description' in item && <p>{item.description}</p>}
                      {'ownerName' in item && item.ownerName && (
                        <p className="text-muted">{item.ownerName}</p>
                      )}
                      {'deadline' in item && item.deadline && (
                        <p className="text-muted">{stamp(item.deadline)}</p>
                      )}
                      {'taskId' in item && item.taskId ? (
                        <Link
                          className="text-link"
                          to={`/tasks?task=${encodeURIComponent(item.taskId)}`}
                        >
                          Open converted task
                        </Link>
                      ) : item.status !== 'PENDING' ? (
                        <Badge>{human(item.status)}</Badge>
                      ) : (
                        has(isMock ? 'task.write' : 'task.create') &&
                        (data.projectId || target) && (
                          <Button
                            variant="secondary"
                            disabled={m.isPending || done.includes(item.id)}
                            onClick={() =>
                              m.mutate({
                                id: item.id,
                                title: item.title,
                                projectId: data.projectId || target,
                              })
                            }
                          >
                            {done.includes(item.id) ? 'Task created' : 'Convert to task'}
                          </Button>
                        )
                      )}
                    </div>
                  ))}
                  {!actionItems.length && <p className="text-muted">None recorded.</p>}
                </div>
                {m.isError && (
                  <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
                )}
              </Card>
            </div>
            {!isMock && <Comments key={id} entityType="MEETING" entityId={id} />}
            {(edit || record) && (
              <ManageMeeting
                meeting={data}
                recording={record}
                onClose={() => {
                  setEdit(false);
                  setRecord(false);
                }}
              />
            )}
            {confirmDelete && (
              <Modal title="Delete meeting" onClose={() => setConfirmDelete(false)}>
                <p>This meeting will be removed from the workspace library.</p>
                {remove.isError && (
                  <ErrorState error={remove.error} retry={() => remove.mutate()} />
                )}
                <Button disabled={remove.isPending} onClick={() => remove.mutate()}>
                  Delete meeting
                </Button>
              </Modal>
            )}
          </>
        )}
      </Guard>
    </>
  );
}

function ManageMeeting({
  meeting,
  recording,
  onClose,
}: {
  meeting: Meeting;
  recording: boolean;
  onClose: () => void;
}) {
  const refresh = useRefresh();
  const pending = useRef<{
    file: File;
    id: string;
    ticket: SignedTransfer;
    expiresAt: number;
    sent: boolean;
  } | null>(null);
  const transfer = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => () => transfer.current?.abort(), []);
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      if (recording) {
        const url = formText(form, 'recording-url');
        const file = form.get('recording-file');
        if (file instanceof File && file.size) {
          if (url) throw new Error('Choose a file or a recording URL.');
          const controller = new AbortController();
          transfer.current = controller;
          let active = pending.current;
          if (active?.file !== file || (!active.sent && active.expiresAt <= Date.now())) {
            const ticket = await knowledgeApi.reserveRecording(meeting.id, file, controller.signal);
            active = {
              file,
              id: ticket.uploadId,
              ticket,
              expiresAt: Date.now() + ticket.expiresInSeconds * 1000,
              sent: false,
            };
            pending.current = active;
          }
          if (!active.sent) {
            setProgress(0);
            await putSignedFile(
              active.ticket.uploadUrl,
              active.ticket.requiredHeaders ?? {},
              file,
              controller.signal,
              setProgress,
            );
            active.sent = true;
          }
          setProgress(100);
          await knowledgeApi.confirmRecording(meeting.id, active.id, controller.signal);
        } else if (url) await knowledgeApi.attachRecording(meeting.id, url);
        else if (meeting.status === 'FAILED' && meeting.recordingUploadId)
          await knowledgeApi.confirmRecording(meeting.id, meeting.recordingUploadId);
        else throw new Error('Choose a recording file or enter a recording URL.');
      } else {
        const date = formText(form, 'meeting-date');
        await knowledgeApi.updateMeeting(
          meeting.id,
          formText(form, 'meeting-title'),
          date ? new Date(date).toISOString() : undefined,
        );
      }
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const currentDate = meeting.date ? new Date(meeting.date) : null;
  const localDate =
    currentDate &&
    new Date(currentDate.getTime() - currentDate.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  return (
    <Modal title={recording ? 'Attach recording' : 'Edit meeting'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(new FormData(event.currentTarget));
        }}
      >
        {recording ? (
          <>
            <Field name="recording-file" label="Recording file">
              <input
                id="recording-file"
                name="recording-file"
                type="file"
                accept=".mp3,.m4a,.wav,.webm,.ogg,audio/*"
              />
            </Field>
            <Field name="recording-url" label="Recording URL">
              <input
                id="recording-url"
                name="recording-url"
                type="url"
                defaultValue={meeting.status === 'FAILED' ? meeting.recordingUrl : undefined}
              />
            </Field>
            {save.isPending && progress !== null && (
              <progress
                aria-label="Recording upload progress"
                className="w-full"
                value={progress}
                max={100}
              />
            )}
          </>
        ) : (
          <>
            <Field name="meeting-title" label="Meeting title">
              <input
                id="meeting-title"
                name="meeting-title"
                defaultValue={meeting.title}
                maxLength={255}
                required
              />
            </Field>
            <Field name="meeting-date" label="Meeting date">
              <input
                id="meeting-date"
                name="meeting-date"
                type="datetime-local"
                defaultValue={localDate ?? undefined}
              />
            </Field>
          </>
        )}
        {save.isError && (
          <ErrorState
            error={save.error}
            retry={() => save.variables && save.mutate(save.variables)}
          />
        )}
        <Button disabled={save.isPending} type="submit">
          {recording ? 'Queue processing' : 'Save meeting'}
        </Button>
      </form>
    </Modal>
  );
}
export function DocumentLibrary({ projectId }: { projectId?: string }) {
  const { has, toast } = useWorkspace(),
    [q, setQ] = useState(''),
    [drop, setDrop] = useState(false),
    [target, setTarget] = useState(''),
    [progress, setProgress] = useState(0),
    fileRef = useRef<HTMLInputElement>(null),
    refresh = useRefresh();
  const [poll, setPoll] = useState(false);
  const pendingPut = useRef<{
    file: File;
    project: string;
    id: string;
    ticket: SignedTransfer;
    expiresAt: number;
    sent: boolean;
  } | null>(null);
  const transfer = useRef<AbortController | null>(null);
  const list = usePage(
    'documents',
    api.documents,
    { projectId, q },
    has('document.read'),
    poll ? 3000 : undefined,
  );
  const projects = usePage(
    'document-projects',
    api.projects,
    { limit: 50 },
    !projectId && has('document.upload'),
  );
  useEffect(() => () => transfer.current?.abort(), []);
  const uploading = useMutation({
    mutationFn: async ({ file, project }: { file: File; project: string }) => {
      setProgress(0);
      if (isMock) {
        await api.upload(file, project, setProgress);
        return;
      }
      const controller = new AbortController();
      transfer.current = controller;
      let entry = pendingPut.current;
      if (
        entry?.file !== file ||
        entry.project !== project ||
        (!entry.sent && entry.expiresAt <= Date.now())
      ) {
        const ticket = await knowledgeApi.reserveDocument(file, project, controller.signal);
        entry = {
          file,
          project,
          id: ticket.documentId,
          ticket,
          expiresAt: Date.now() + ticket.expiresInSeconds * 1000,
          sent: false,
        };
        pendingPut.current = entry;
      }
      if (!entry.sent) {
        await putSignedFile(
          entry.ticket.uploadUrl,
          entry.ticket.requiredHeaders ?? {},
          file,
          controller.signal,
          setProgress,
        );
        entry.sent = true;
      }
      setProgress(100);
      await knowledgeApi.confirmDocument(entry.id, controller.signal);
      pendingPut.current = null;
    },
    onSuccess: async () => {
      await refresh();
      toast('Document uploaded. Processing queued.');
    },
  });
  const processing = list.items.some((d) => d.status === 'SCANNING' || d.status === 'PROCESSING');
  useEffect(() => {
    setPoll(processing);
  }, [processing]);
  if (!has('document.read')) return <NoAccess />;
  const onFile = (file?: File) => {
    if (file && !uploading.isPending) uploading.mutate({ file, project: projectId ?? target });
  };
  return (
    <>
      {!projectId && (
        <PageTitle
          eyebrow="WORKSPACE / DOCUMENTS"
          title="Documents"
          description="Search and manage the files your team relies on."
          action={
            has('document.upload') && (
              <Button onClick={() => fileRef.current?.click()}>
                <UploadCloud size={18} /> Upload document
              </Button>
            )
          }
        />
      )}
      {has('document.upload') && (
        <div className="form-stack mb-5">
          <input
            ref={fileRef}
            type="file"
            hidden
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {!projectId && (
            <select
              aria-label="Upload to project"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="self-start"
            >
              <option value="">{isMock ? 'Workspace library' : 'Select a project'}</option>
              {projects.items.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {!projectId && <More query={projects} />}
          <button
            type="button"
            disabled={uploading.isPending}
            className={`dropzone ${drop ? 'drop-active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrop(true);
            }}
            onDragLeave={() => setDrop(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrop(false);
              onFile(e.dataTransfer.files[0]);
            }}
            onClick={() => fileRef.current?.click()}
          >
            <UploadCloud size={25} />
            <strong>
              {uploading.isPending ? 'Uploading document…' : 'Drag a file here, or browse'}
            </strong>
            <span>
              {uploading.isPending
                ? `${progress}% uploaded`
                : 'Documents are scanned before becoming available.'}
            </span>
          </button>
          {uploading.isPending && <progress className="w-full" value={progress} max={100} />}{' '}
          {uploading.isError && (
            <ErrorState
              error={uploading.error}
              retry={() => uploading.variables && uploading.mutate(uploading.variables)}
            />
          )}
        </div>
      )}
      <div className="toolbar">
        <div className="input-icon">
          <Search size={17} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search documents"
            placeholder="Search documents…"
          />
        </div>
      </div>
      <Guard query={list}>
        {list.items.length ? (
          <Card>
            <DataTable
              headers={['Document', 'Size', 'Status', 'Added']}
              rows={list.items.map((d) => [
                <Link className="table-task" to={`/documents/${d.id}`}>
                  <FileText size={18} />
                  <strong>{d.title}</strong>
                </Link>,
                `${Math.max(1, Math.round(d.size / 1024))} KB`,
                <Badge tone={tone(d.status)}>{human(d.status)}</Badge>,
                stamp(d.createdAt),
              ])}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState
              title={q ? 'No matching documents' : 'Your library is empty'}
              action={
                q ? (
                  <Button variant="secondary" onClick={() => setQ('')}>
                    Clear search
                  </Button>
                ) : has('document.upload') ? (
                  <Button onClick={() => fileRef.current?.click()}>Upload document</Button>
                ) : (
                  <Link className="button button-secondary" to="/">
                    Back to dashboard
                  </Link>
                )
              }
            />
          </Card>
        )}
        <More query={list} />
      </Guard>
    </>
  );
}
export function DocumentDetail() {
  const { id = '' } = useParams(),
    { has } = useWorkspace(),
    navigate = useNavigate(),
    [tab, setTab] = useState('overview');
  const q = useRead(
    'document',
    (s) => api.document(id, s),
    id,
    has('document.read'),
    (doc) => (doc?.status === 'PROCESSING' || doc?.status === 'SCANNING' ? 3000 : false),
  );
  const chunks = useRead(
    'document-chunks',
    (signal) => knowledgeApi.chunks(id, signal),
    id,
    !isMock && has('document.read') && q.data?.status === 'READY' && tab === 'extracted chunks',
  );
  const refresh = useRefresh();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retry, setRetry] = useState(false);
  const remove = useMutation({
    mutationFn: () => knowledgeApi.deleteDocument(id),
    onSuccess: async () => {
      await refresh();
      void navigate('/documents');
    },
  });
  const reprocess = useMutation({
    mutationFn: () => knowledgeApi.confirmDocument(id),
    onSuccess: async () => {
      setRetry(false);
      await refresh();
    },
  });
  const excerpts = isMock
    ? (q.data?.chunks ?? []).map((content, chunkIndex) => ({
        content,
        chunkIndex,
        id: String(chunkIndex),
      }))
    : (chunks.data ?? []);
  const download = useMutation({
    mutationFn: api.download,
    onSuccess: ({ url }) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = q.data?.title ?? 'document';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 3000);
    },
  });
  if (!has('document.read')) return <NoAccess />;
  return (
    <>
      <Link className="text-link back-link" to="/documents">
        <ArrowLeft size={17} /> Documents
      </Link>
      <Guard query={q}>
        {q.data && (
          <>
            <PageTitle
              title={q.data.title}
              description={`${Math.max(1, Math.round(q.data.size / 1024))} KB · Added ${stamp(q.data.createdAt)}`}
              action={
                <>
                  <Badge tone={tone(q.data.status)}>{human(q.data.status)}</Badge>
                  {!isMock && has('document.delete') && (
                    <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
                      Delete document
                    </Button>
                  )}
                  {q.data.status === 'READY' && (
                    <Button disabled={download.isPending} onClick={() => download.mutate(id)}>
                      <Download size={17} /> Download
                    </Button>
                  )}
                </>
              }
            />
            {download.isError && (
              <ErrorState error={download.error} retry={() => download.mutate(id)} />
            )}
            {confirmDelete && (
              <Modal title="Delete document" onClose={() => setConfirmDelete(false)}>
                <p>This document will be removed from the library.</p>
                {remove.isError && (
                  <ErrorState error={remove.error} retry={() => remove.mutate()} />
                )}
                <Button disabled={remove.isPending} onClick={() => remove.mutate()}>
                  Delete document
                </Button>
              </Modal>
            )}
            <div className="tabs" aria-label="Document sections">
              {['overview', 'extracted chunks'].map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  className={tab === t ? 'active' : ''}
                  onClick={() => setTab(t)}
                >
                  {human(t)}
                </button>
              ))}
            </div>
            <Card className="p-5">
              {q.data.status === 'FAILED' ? (
                <EmptyState
                  title="Document processing failed"
                  description={
                    q.data.errorReason === 'UPLOAD_EXPIRED'
                      ? 'The upload expired. Upload the file again from the library.'
                      : 'The file could not be processed.'
                  }
                  action={
                    !isMock && q.data.errorReason !== 'UPLOAD_EXPIRED' && has('document.upload') ? (
                      <Button
                        variant="secondary"
                        disabled={reprocess.isPending}
                        onClick={() => {
                          setRetry(true);
                          reprocess.mutate();
                        }}
                      >
                        Retry processing
                      </Button>
                    ) : (
                      <Link className="button button-secondary" to="/documents">
                        Back to library
                      </Link>
                    )
                  }
                />
              ) : q.data.status !== 'READY' ? (
                <>
                  <p>
                    {q.data.status === 'AWAITING_UPLOAD'
                      ? 'Waiting for the file transfer and confirmation.'
                      : q.data.status === 'SCANNING'
                        ? 'Upload received. Waiting for validation.'
                        : 'Extracting and indexing document text.'}
                  </p>
                  {q.data.status !== 'AWAITING_UPLOAD' && <Skeleton rows={2} />}
                  {q.data.status === 'AWAITING_UPLOAD' && !isMock && has('document.upload') && (
                    <Button
                      variant="secondary"
                      disabled={reprocess.isPending}
                      onClick={() => {
                        setRetry(true);
                        reprocess.mutate();
                      }}
                    >
                      Confirm upload
                    </Button>
                  )}
                </>
              ) : tab === 'overview' ? (
                <>
                  <SectionTitle title="Document overview" />
                  <p>
                    This file is ready to download. View extracted chunks to see the text available
                    to Copilot.
                  </p>
                </>
              ) : !isMock && chunks.isPending ? (
                <Skeleton rows={2} />
              ) : !isMock && chunks.isError ? (
                <ErrorState error={chunks.error} retry={() => void chunks.refetch()} />
              ) : excerpts.length ? (
                excerpts.map((chunk) => (
                  <div className="comment" key={chunk.id}>
                    <Badge>Chunk {chunk.chunkIndex + 1}</Badge>
                    <p>{chunk.content}</p>
                  </div>
                ))
              ) : (
                <EmptyState
                  title="No text chunks extracted"
                  action={
                    <Button variant="secondary" onClick={() => setTab('overview')}>
                      Overview
                    </Button>
                  }
                />
              )}
              {retry && reprocess.isError && (
                <ErrorState error={reprocess.error} retry={() => reprocess.mutate()} />
              )}
            </Card>
            {!isMock && <Comments key={id} entityType="DOCUMENT" entityId={id} />}
          </>
        )}
      </Guard>
    </>
  );
}
