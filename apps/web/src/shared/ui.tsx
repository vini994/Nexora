import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  FolderOpen,
  LockKeyhole,
  X,
} from 'lucide-react';
import { ApiError } from '@/client/errors';
import { human, type Member, type Severity } from './model';

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  return <button type={type} className={`button button-${variant} ${className}`} {...props} />;
}
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge tone-${tone}`}>{children}</span>;
}
export function SeverityPill({ severity }: { severity: Severity }) {
  return (
    <Badge tone={severity.toLowerCase()}>
      <i className="status-dot" />
      {human(severity)}
    </Badge>
  );
}
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="grid gap-3" aria-label="Loading" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: i === 0 ? 74 : 53 }} />
      ))}
    </div>
  );
}
export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="tile tone-violet">{icon ?? <FolderOpen size={20} />}</span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  const api = error instanceof ApiError ? error : null;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (api?.status !== 429) return;
    setNow(Date.now());
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= api.retryAt) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [api]);
  const wait = api?.status === 429 ? Math.max(0, Math.ceil((api.retryAt - now) / 1000)) : 0;
  if (api && [403, 404].includes(api.status)) return <NoAccess />;
  return (
    <div className="error-state" role="alert">
      <AlertCircle size={20} />
      <div>
        <strong>
          {api?.status === 429
            ? 'Too many requests'
            : error instanceof Error
              ? error.message
              : 'Something went wrong.'}
        </strong>
        <div className="flex flex-wrap items-center gap-2">
          {api?.code !== 'FEATURE_UNAVAILABLE' && (
            <Button variant="ghost" onClick={retry} disabled={wait > 0}>
              Try again
            </Button>
          )}
          {wait > 0 ? <span>Retry after {wait}s.</span> : null}
          {api?.requestId && <SupportId value={api.requestId} />}
        </div>
      </div>
    </div>
  );
}
function SupportId({ value }: { value: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <button
      className="text-link min-h-11"
      ref={ref}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(
          () => {
            if (ref.current) ref.current.textContent = 'Support ID copied';
          },
          () => {
            if (ref.current) ref.current.textContent = value;
          },
        );
      }}
    >
      Copy support ID
    </button>
  );
}
export function NoAccess() {
  return (
    <Card>
      <EmptyState
        icon={<LockKeyhole size={20} />}
        title="You don’t have access"
        description="This item may have been removed, or your workspace role does not allow access."
        action={
          <a className="button button-secondary" href="/">
            Back to dashboard
          </a>
        }
      />
    </Card>
  );
}

export function IntegrationPending() {
  return (
    <Card>
      <EmptyState
        title="Available in demo mode"
        description="Live workspace integration for this feature is pending."
      />
    </Card>
  );
}
export function AvatarStack({ members, max = 4 }: { members: Member[]; max?: number }) {
  return (
    <div className="avatar-stack" aria-label={members.map((m) => m.name).join(', ')}>
      {members.slice(0, max).map((m) => (
        <span key={m.id} title={m.name} className={`avatar tone-${m.color}`}>
          {m.initials}
        </span>
      ))}
      {members.length > max && <span className="avatar tone-neutral">+{members.length - max}</span>}
    </div>
  );
}
export function Avatar({ member }: { member: Member }) {
  return (
    <span className={`avatar tone-${member.color}`} title={member.name}>
      {member.initials}
    </span>
  );
}
export function CitationChip({
  index,
  title,
  href,
  onClick,
}: {
  index: number;
  title: string;
  href: string;
  onClick: () => void;
}) {
  return (
    <button className="citation" title={href} onClick={onClick}>
      <span>{index}</span> {title} <ArrowUpRight size={14} />
    </button>
  );
}
export function DataTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Overlay({
  title,
  description,
  onClose,
  children,
  drawer = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    d?.showModal();
    return () => {
      d?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={drawer ? 'drawer' : 'modal'}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="overlay-head">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <Button variant="ghost" className="icon-button" aria-label="Close" onClick={onClose}>
          <X size={19} />
        </Button>
      </div>
      <div className="overlay-body">{children}</div>
    </dialog>
  );
}
export function Drawer(props: Parameters<typeof Overlay>[0]) {
  return <Overlay {...props} drawer />;
}
export function Modal(props: Parameters<typeof Overlay>[0]) {
  return <Overlay {...props} />;
}
export function Field({
  label,
  name,
  error,
  children,
}: {
  label: string;
  name: string;
  error?: unknown;
  children: ReactNode;
}) {
  const message =
    error instanceof ApiError
      ? error.validation?.find((e) => e.field === name)?.message
      : undefined;
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {children}
      {message && (
        <small role="alert" className="negative">
          {message}
        </small>
      )}
    </div>
  );
}
export function PageTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="page-actions">{action}</div>}
    </header>
  );
}
export function SectionTitle({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function RowArrow() {
  return <ChevronRight size={17} className="text-muted shrink-0" />;
}
export function LoadMore({
  next,
  busy,
  onClick,
}: {
  next: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return next ? (
    <div className="flex justify-center p-3">
      <Button variant="secondary" disabled={busy} onClick={onClick}>
        {busy ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  ) : null;
}
export function HelpIcon() {
  return <CircleHelp size={18} />;
}
