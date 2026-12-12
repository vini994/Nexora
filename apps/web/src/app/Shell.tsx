import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bell,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronsUpDown,
  CircleHelp,
  Command,
  FileText,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRound,
  WifiOff,
  Zap,
} from 'lucide-react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import {
  adminApi,
  aiApi,
  knowledgeApi,
  api,
  ApiError,
  connectWorkspace,
  identity,
  isMock,
} from '@/client/runtime';
import { sessionEvents } from '@/client/session-events';
import type { Room, WorkspaceConnection } from '@/client/realtime';
import { stamp, type Permission, type Reply, type Session } from '@/shared/model';
import { formText } from '@/shared/forms';
import { usePage, useRead, useRefresh, Workspace } from '@/shared/state';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CitationChip,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from '@/shared/ui';

import { Onboarding, PasswordRecovery, VerifyEmail, identityPaths } from './Identity';

export function Logo() {
  return (
    <span className="brand">
      <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="var(--accent)" />
        <path
          d="M10.5 25V11l15 14V11M10.5 11l7.5 7 7.5-7M10.5 25l7.5-7 7.5 7"
          fill="none"
          stroke="white"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      NEXORA
    </span>
  );
}
const links = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/tasks', label: 'My Tasks', icon: ListTodo },
  { to: '/meetings', label: 'Meetings', icon: CalendarDays },
  { to: '/documents', label: 'Documents', icon: FileText },
  { to: '/agents', label: 'Agents & Approvals', icon: Bot },
  { to: '/automations', label: 'Automations', icon: Zap },
  { to: '/settings', label: 'Settings', icon: Settings },
];
const settings = [
  ['members', 'Members'],
  ['integrations', 'Integrations'],
  ['notifications', 'Notifications'],
  ['ai-budget', 'AI Budget'],
  ['audit-log', 'Audit Log'],
  ['security', 'Security'],
  ['profile', 'Profile'],
  ['workspace', 'Workspace'],
  ['governance', 'Data Governance'],
  ['billing', 'Billing'],
] as const;

export function Root() {
  const [session, setSession] = useState<Session | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null);
  const client = useQueryClient(),
    location = useLocation();
  const clear = useCallback(() => {
    void client.cancelQueries();
    client.clear();
  }, [client]);
  const request = useRef(0);
  const active = useRef<Session | null>(null);
  const applySession = useCallback(
    (next: Session | null) => {
      const previous = active.current?.user;
      if (
        previous &&
        (!next ||
          previous.id !== next.user.id ||
          previous.tenantId !== next.user.tenantId ||
          previous.role !== next.user.role ||
          previous.permissions.join() !== next.user.permissions.join())
      )
        clear();
      active.current = next;
      setSession(next);
    },
    [clear],
  );
  const hydrate = useCallback(
    (boot = true) => {
      const generation = ++request.current;
      if (boot) setLoading(true);
      setError(null);
      void api
        .refresh()
        .then((next) => {
          if (generation === request.current) applySession(next);
        })
        .catch((error: unknown) => {
          if (generation !== request.current) return;
          clear();
          applySession(null);
          if (!(error instanceof ApiError && error.status === 401)) setError(error);
        })
        .finally(() => {
          if (generation === request.current) setLoading(false);
        });
    },
    [applySession, clear],
  );
  useEffect(() => {
    const signOut = () => {
      ++request.current;
      clear();
      setLoading(false);
      applySession(null);
    };
    sessionEvents.addEventListener('signed-out', signOut);
    const workspaceChanged = () => {
      clear();
      setLoading(true);
    };
    const recheck = () => hydrate();
    sessionEvents.addEventListener('workspace-changed', workspaceChanged);
    sessionEvents.addEventListener('session-recheck', recheck);
    hydrate();
    return () => {
      ++request.current;
      sessionEvents.removeEventListener('signed-out', signOut);
      sessionEvents.removeEventListener('workspace-changed', workspaceChanged);
      sessionEvents.removeEventListener('session-recheck', recheck);
    };
  }, [applySession, clear, hydrate]);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => hydrate(false),
      Math.max(2_000, Date.parse(session.expiresAt) - Date.now() - 60_000),
    );
    return () => clearTimeout(timer);
  }, [hydrate, session]);
  const auth = location.pathname === '/login' || location.pathname === '/register';
  if (loading)
    return (
      <div className="boot">
        <Logo />
        <Skeleton rows={4} />
      </div>
    );
  const identityPath = !isMock && identityPaths.find((path) => path === location.pathname);
  if (identityPath === '/password-recovery' || (identityPath && session)) {
    return (
      <main className="auth-page">
        <Logo />
        <section className="card auth-card">
          {identityPath === '/password-recovery' ? (
            <PasswordRecovery />
          ) : (
            session &&
            (identityPath === '/verify-email' ? (
              <VerifyEmail session={session} onSession={applySession} />
            ) : (
              <Onboarding session={session} onSession={applySession} />
            ))
          )}
        </section>
      </main>
    );
  }
  if (auth) return <Auth onLogin={applySession} register={location.pathname === '/register'} />;
  if (error)
    return (
      <div className="boot">
        <Logo />
        <ErrorState error={error} retry={() => hydrate()} />
      </div>
    );
  if (!session)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (!session.user.tenantId && !isMock) return <Navigate to="/onboarding" replace />;
  if (!session.user.tenantId)
    return (
      <main className="auth-page">
        <Logo />
        <Card>
          <EmptyState
            title="No active workspace"
            description="Use an account with workspace access to open the live application."
            action={
              <Button
                onClick={() => {
                  void api
                    .logout()
                    .then(() => applySession(null))
                    .catch(setError);
                }}
              >
                Sign out
              </Button>
            }
          />
        </Card>
      </main>
    );
  return (
    <Shell
      onSessionInvalidated={() => hydrate()}
      key={`${session.user.id}:${session.user.tenantId}`}
      session={session}
      onSession={applySession}
    />
  );
}
function Auth({ onLogin, register }: { onLogin: (s: Session) => void; register: boolean }) {
  const navigate = useNavigate(),
    location = useLocation();
  const state: unknown = location.state;
  const redirect =
    typeof state === 'object' &&
    state &&
    'from' in state &&
    typeof state.from === 'string' &&
    /^\/(?![\\/])/.test(state.from) &&
    !state.from.includes('\\')
      ? state.from
      : '/';
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (b: { name?: string; email: string; password: string }) => api.login(b, register),
    onSuccess: (s) => {
      onLogin(s);
      void navigate(redirect, { replace: true });
    },
  });
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const check = () => setOnline(navigator.onLine);
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    return () => {
      window.removeEventListener('online', check);
      window.removeEventListener('offline', check);
    };
  }, []);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mutation.mutate({
      name: formText(f, 'name'),
      email: formText(f, 'email'),
      password: formText(f, 'password'),
    });
  }
  return (
    <main className="auth-page">
      <Logo />
      <section className="card auth-card">
        <div className="eyebrow">YOUR TEAM WORKSPACE</div>
        <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
        <p>
          {register
            ? 'Start organizing your team’s work with Nexora.'
            : 'Sign in to continue to Nexora.'}
        </p>
        {!online && (
          <div className="reconnecting">
            <WifiOff size={16} />
            Offline · Reconnecting…
          </div>
        )}
        <form className="form-stack" onSubmit={submit} noValidate>
          {register && (
            <Field label="Full name" name="name" error={mutation.error}>
              <input id="name" name="name" autoComplete="name" />
            </Field>
          )}
          <Field label="Email address" name="email" error={mutation.error}>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
            />
          </Field>
          <Field label="Password" name="password" error={mutation.error}>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </Field>
          {mutation.isError && (
            <ErrorState
              error={mutation.error}
              retry={() => mutation.variables && mutation.mutate(mutation.variables)}
            />
          )}
          <Button type="submit" disabled={mutation.isPending || !online}>
            {mutation.isPending ? 'Submitting…' : register ? 'Create account' : 'Sign in'}{' '}
            <ArrowRight size={17} />
          </Button>
        </form>
        <p>
          {register ? 'Already have an account?' : 'New to Nexora?'}{' '}
          <Link
            className="text-link"
            to={register ? '/login' : '/register'}
            onClick={() => mutation.reset()}
          >
            {register ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
        {!isMock && !register && (
          <Link className="text-link" to="/password-recovery">
            Forgot password?
          </Link>
        )}
        {isMock && (
          <p className="text-muted">Demo: use any valid email and a password of 8+ characters.</p>
        )}
      </section>
    </main>
  );
}
function Shell({
  session,
  onSession,
  onSessionInvalidated,
}: {
  session: Session;
  onSession: (s: Session | null) => void;
  onSessionInvalidated: () => void;
}) {
  const { user } = session,
    client = useQueryClient(),
    navigate = useNavigate(),
    location = useLocation();
  const [pop, setPop] = useState(''),
    [search, setSearch] = useState(false),
    [copilot, setCopilot] = useState<{ id: string; name: string; prompt?: string } | true | null>(
      null,
    ),
    [conversations, setConversations] = useState<Record<string, CopilotTurn[]>>({}),
    [toast, setToast] = useState(''),
    [online, setOnline] = useState(navigator.onLine),
    [present, setPresent] = useState<Record<string, number>>({}),
    [mobile, setMobile] = useState(false),
    [support, setSupport] = useState(false),
    [profile, setProfile] = useState(false);
  const socket = useRef<WorkspaceConnection | null>(null),
    subscriptions = useRef(new Set<{ room: Room; id: string; release?: () => void }>()),
    toastTimer = useRef(0),
    [connectionGeneration, setConnectionGeneration] = useState(0);
  const has = (p: Permission) => user.permissions.includes(p);
  const notify = (text: string) => {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4300);
  };
  const sessionInvalidated = useRef(onSessionInvalidated);
  useEffect(() => {
    sessionInvalidated.current = onSessionInvalidated;
  }, [onSessionInvalidated]);
  const subscribe = useCallback((room: Room, id: string) => {
    const registration = { room, id, release: socket.current?.subscribe(room, id) };
    subscriptions.current.add(registration);
    return () => {
      registration.release?.();
      subscriptions.current.delete(registration);
    };
  }, []);
  useEffect(() => {
    const scope = ['workspace', user.id, user.tenantId];
    const conn = connectWorkspace(
      { token: session.token, tenantId: user.tenantId },
      () => {
        void client.invalidateQueries({ queryKey: scope });
      },
      (connected) => {
        setOnline(connected);
        if (!connected) setPresent({});
      },
      () => sessionInvalidated.current(),
      (id, online) => {
        if (id !== user.id)
          setPresent((previous) => ({ ...previous, [id]: online ? Date.now() : 0 }));
      },
    );
    socket.current = conn;
    subscriptions.current.forEach((entry) => {
      entry.release = conn.subscribe(entry.room, entry.id);
    });
    return () => {
      conn.close();
      socket.current = null;
    };
  }, [client, user.id, user.tenantId, session.token, connectionGeneration]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 60_000;
      setPresent((previous) =>
        Object.fromEntries(Object.entries(previous).filter(([, time]) => time > cutoff)),
      );
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearch((s) => !s);
      }
      if (e.key === 'Escape') setPop('');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    setMobile(false);
    setPop('');
  }, [location.pathname]);
  useEffect(() => {
    if (!pop) return;
    const close = (e: PointerEvent) => {
      if (!e.composedPath().some((n) => n instanceof HTMLElement && 'popoverRoot' in n.dataset))
        setPop('');
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pop]);
  const switchTenant = useMutation({
    mutationFn: async (id: string) => {
      await client.cancelQueries();
      socket.current?.close();
      try {
        const s = await api.switchTenant(id);
        client.clear();
        return s;
      } catch (e) {
        setConnectionGeneration((i) => i + 1);
        throw e;
      }
    },
    onSuccess: (s) => {
      onSession(s);
      void navigate('/', { replace: true });
    },
    onError: (e) => {
      notify(e.message);
      setOnline(navigator.onLine);
    },
  });
  const logout = async () => {
    try {
      await api.logout();
      socket.current?.close();
      await client.cancelQueries();
      client.clear();
      onSession(null);
      void navigate('/login', { replace: true });
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Sign out failed. Try again.');
    }
  };
  const dashKey = ['workspace', user.id, user.tenantId, 'dashboard', null];
  const pending = useReadWithUser(dashKey, has('agent.approve'));
  const tenant = user.tenants.find((t) => t.id === user.tenantId);
  const presentCount = Object.values(present).filter((time) => time > Date.now() - 60_000).length;
  const toggle = (k: string) => setPop((p) => (p === k ? '' : k));
  const navGroups = [links.slice(0, 5), links.slice(5)];
  const conversationKey = copilot && copilot !== true ? copilot.id : 'workspace';
  return (
    <Workspace.Provider
      value={{
        user,
        has,
        toast: notify,
        reloadIdentity: async () => onSession(await identity.reload()),
        endSession: () => onSession(null),
        setCopilot: (scope) => setCopilot(scope ?? true),
        subscribe,
      }}
    >
      <div className="app-shell">
        <aside className={`sidebar ${mobile ? 'sidebar-open' : ''}`}>
          <Link className="brand-link" to="/" aria-label="Nexora dashboard">
            <Logo />
          </Link>
          <div className="nav-area">
            {navGroups.map((group, i) => (
              <div className="nav-group" key={i}>
                <div className="nav-label">{i === 0 ? 'WORKSPACE' : 'MANAGE'}</div>
                {group
                  .filter(({ to }) => {
                    if (to === '/agents') return has('agent.execute') || has('agent.approve');
                    if (isMock) return true;
                    if (to === '/') return has('project.read') && has('task.read');
                    if (to === '/projects') return has('project.read');
                    if (to === '/tasks') return has('task.read');
                    if (to === '/meetings') return has('meeting.read');
                    if (to === '/documents') return has('document.read');
                    return true;
                  })
                  .map(({ to, label, icon: Icon }) => (
                    <div key={to}>
                      <NavLink
                        to={to}
                        end={to === '/'}
                        className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}
                      >
                        <Icon size={18} strokeWidth={1.8} />
                        <span>{label}</span>
                        {to === '/agents' && has('agent.approve') && !!pending && (
                          <Badge tone="rose">{pending}</Badge>
                        )}
                        {to === '/settings' && <ChevronDown size={15} className="ml-auto" />}
                      </NavLink>
                      {to === '/settings' && location.pathname.startsWith('/settings') && (
                        <div className="subnav">
                          {settings
                            .filter(
                              ([slug]) =>
                                (slug !== 'integrations' ||
                                  has(isMock ? 'admin' : 'integration.read')) &&
                                (slug !== 'audit-log' || has(isMock ? 'admin' : 'audit.read')),
                            )
                            .filter(([slug]) => slug !== 'ai-budget' || has('ai.query'))
                            .filter(([slug]) => {
                              if (slug === 'profile') return !isMock;
                              if (slug === 'workspace') return !isMock && has('tenant.read');
                              if (slug === 'billing') return !isMock && has('tenant.manage');
                              if (slug === 'governance') return !isMock && user.role === 'OWNER';
                              return true;
                            })
                            .map(([slug, name]) => (
                              <NavLink key={slug} to={`/settings/${slug}`}>
                                {name}
                              </NavLink>
                            ))}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            ))}
          </div>
          <div className="sidebar-bottom">
            <button className="nav-link" onClick={() => setSupport(true)}>
              <CircleHelp size={18} /> Help & support
              <ArrowUpRightIcon />
            </button>
            <div className="sidebar-status">
              <span className={`status-dot ${online ? '' : 'offline-dot'}`} />
              {online ? 'All systems operational' : 'Connection interrupted'}
              {!isMock && online && presentCount > 0 && (
                <small aria-live="polite">{presentCount} teammates online</small>
              )}
            </div>
          </div>
        </aside>
        <div className="shell-main">
          <header className="topbar">
            <div className="top-left" data-popover-root>
              <Button
                variant="ghost"
                className="mobile-menu icon-button"
                aria-label="Toggle navigation"
                aria-expanded={mobile}
                onClick={() => setMobile(!mobile)}
              >
                <Menu size={21} />
              </Button>
              <button
                className="workspace-switch"
                aria-expanded={pop === 'workspace'}
                onClick={() => toggle('workspace')}
              >
                <span className="workspace-icon">
                  <span>S</span>
                </span>
                <span className="workspace-name">
                  <strong>{tenant?.name ?? 'Workspace'}</strong>
                  <small>Workspace</small>
                </span>
                <ChevronsUpDown size={15} className="text-muted" />
              </button>
              {pop === 'workspace' && (
                <div className="popover workspace-pop">
                  <div className="popover-title">Switch workspace</div>
                  {user.tenants.map((t) => (
                    <button
                      key={t.id}
                      className="pop-row"
                      disabled={switchTenant.isPending}
                      onClick={() =>
                        t.id === user.tenantId ? setPop('') : switchTenant.mutate(t.id)
                      }
                    >
                      <span>{t.name}</span>
                      {t.id === user.tenantId ? <Check size={17} /> : <Badge>{t.role}</Badge>}
                    </button>
                  ))}
                  {!isMock && (
                    <Link className="text-link" to="/onboarding">
                      Create or join a workspace
                    </Link>
                  )}
                  {switchTenant.isError && (
                    <ErrorState
                      error={switchTenant.error}
                      retry={() =>
                        switchTenant.variables && switchTenant.mutate(switchTenant.variables)
                      }
                    />
                  )}
                </div>
              )}
            </div>
            <button className="search-trigger" onClick={() => setSearch(true)}>
              <Search size={17} />
              <span>Search anything...</span>
              <kbd>
                <Command size={12} /> K
              </kbd>
            </button>
            <div className="header-actions">
              {has('ai.query') && (
                <Button
                  variant="secondary"
                  className="copilot-trigger"
                  onClick={() => setCopilot(true)}
                  aria-label="AI Copilot"
                >
                  <Sparkles size={17} />
                  <span>AI Copilot</span>
                </Button>
              )}
              <NotificationButton
                open={pop === 'notifications'}
                toggle={() => toggle('notifications')}
              />
              <div className="top-separator" />
              <div className="relative" data-popover-root>
                <button
                  className="avatar-trigger"
                  aria-label="Account menu"
                  aria-expanded={pop === 'avatar'}
                  onClick={() => toggle('avatar')}
                >
                  <Avatar member={user} />
                  <ChevronDown size={14} className="text-muted" />
                </button>
                {pop === 'avatar' && (
                  <div className="popover avatar-pop">
                    <div className="popover-title">
                      <strong>{user.name}</strong>
                      <div className="text-muted">{user.email}</div>
                    </div>
                    <button
                      className="pop-row justify-start"
                      onClick={() => {
                        setProfile(true);
                        setPop('');
                      }}
                    >
                      <UserRound size={17} /> Profile
                    </button>
                    <Link className="pop-row justify-start" to="/settings/security">
                      <ShieldCheck size={17} /> Security & sessions
                    </Link>
                    <button
                      className="pop-row justify-start negative"
                      onClick={() => void logout()}
                    >
                      <LogOut size={17} /> Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>
          {!online && (
            <div className="reconnecting" role="status">
              <WifiOff size={16} /> Reconnecting… Workspace updates are paused.
            </div>
          )}
          <main className="main-content" id="main">
            {switchTenant.isPending ? <Skeleton rows={4} /> : <Outlet />}
          </main>
        </div>
      </div>
      {search && <SearchModal onClose={() => setSearch(false)} />}
      {copilot && has('ai.query') && (
        <Copilot
          key={conversationKey + (copilot === true ? '' : (copilot.prompt ?? ''))}
          scope={copilot === true ? undefined : copilot}
          saved={isMock ? undefined : (conversations[conversationKey] ?? [])}
          onTurn={(turn) => {
            setConversations((previous) => ({
              ...previous,
              [conversationKey]: [...(previous[conversationKey] ?? []), turn].slice(-20),
            }));
          }}
          onClose={() => setCopilot(null)}
        />
      )}
      {support && (
        <Modal title="Help & support" onClose={() => setSupport(false)}>
          <p>
            When a request fails, copy its support ID and include it when contacting your workspace
            administrator.
          </p>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => setSupport(false)}>
              Done
            </Button>
          </div>
        </Modal>
      )}
      {profile && (
        <Modal title="Your profile" onClose={() => setProfile(false)}>
          {!isMock && (
            <div className="flex flex-wrap gap-3 mb-3">
              <Link className="text-link" to="/settings/profile" onClick={() => setProfile(false)}>
                Edit profile
              </Link>
              <Link className="text-link" to="/verify-email" onClick={() => setProfile(false)}>
                {user.emailVerified ? 'Email verification' : 'Verify your email'}
              </Link>
            </div>
          )}
          <div className="flex items-center gap-3">
            <Avatar member={user} />
            <div>
              <strong>{user.name}</strong>
              <p>{user.email}</p>
            </div>
            <Badge tone="violet">{user.role}</Badge>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
        </div>
      )}
    </Workspace.Provider>
  );
}
function useReadWithUser(key: readonly unknown[], enabled: boolean) {
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.dashboard(signal),
    enabled,
  });
  return query.isError ? undefined : query.data?.pendingApprovals;
}
function ArrowUpRightIcon() {
  return <ArrowRight size={15} className="ml-auto" />;
}
function NotificationButton({ open, toggle }: { open: boolean; toggle: () => void }) {
  const refresh = useRefresh(),
    q = usePage('notifications', api.notifications, {}, isMock || open),
    count = useRead('notifications-count', adminApi.unread, null, !isMock, 15000),
    unread = isMock ? q.items.filter((a) => a.unread).length : (count.data?.count ?? 0);
  const mutation = useMutation({ mutationFn: api.markRead, onSuccess: refresh });
  const markOne = useMutation({ mutationFn: adminApi.read, onSuccess: refresh });
  return (
    <div className="relative" data-popover-root>
      <button
        className="bell"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        onClick={toggle}
      >
        <Bell size={20} />
        {unread > 0 && <span>{unread}</span>}
      </button>
      {open && (
        <div className="popover notification-pop">
          <div className="popover-title flex justify-between items-center">
            <strong>Notifications</strong>
            {unread > 0 && (
              <Button variant="ghost" onClick={() => mutation.mutate()}>
                Mark all read
              </Button>
            )}
          </div>
          {!isMock && (
            <Link className="text-link" to="/notifications" onClick={toggle}>
              View all notifications
            </Link>
          )}
          {q.isPending ? (
            <Skeleton rows={2} />
          ) : q.isError ? (
            <ErrorState error={q.error} retry={() => void q.refetch()} />
          ) : q.items.length ? (
            q.items.slice(0, 6).map((a) => (
              <Link
                key={a.id}
                className="notification-row"
                to={
                  a.projectId
                    ? `/projects/${a.projectId}/activity`
                    : isMock
                      ? '/tasks'
                      : '/notifications'
                }
                onClick={() => {
                  if (!isMock && a.unread) markOne.mutate(a.id);
                  toggle();
                }}
              >
                <strong>{a.title}</strong>
                <span>{a.description}</span>
                <span>{stamp(a.createdAt)}</span>
              </Link>
            ))
          ) : (
            <EmptyState
              title="You’re all caught up"
              action={
                <Link className="text-link" to="/settings/notifications">
                  Preferences
                </Link>
              }
            />
          )}{' '}
          {markOne.isError && <ErrorState error={markOne.error} retry={() => markOne.reset()} />}
          {mutation.isError && (
            <ErrorState error={mutation.error} retry={() => mutation.mutate()} />
          )}
        </div>
      )}
    </div>
  );
}
function SearchModal({ onClose }: { onClose: () => void }) {
  const [term, setTerm] = useState(''),
    [q, setQ] = useState(''),
    [type, setType] = useState(''),
    [index, setIndex] = useState(0),
    navigate = useNavigate();
  useEffect(() => {
    const t = setTimeout(() => setQ(isMock ? term : term.trim()), isMock ? 130 : 250);
    return () => clearTimeout(t);
  }, [term]);
  const current = term.trim() === q;
  const demo = useRead('search', (signal) => api.search(q, type, signal), { q, type }, isMock);
  const result = usePage(
    'hybrid-search',
    knowledgeApi.search,
    { q: current ? q : '', type, limit: 12 },
    !isMock && current && Boolean(q),
  );
  const rows = isMock
    ? demo.isError
      ? []
      : (demo.data ?? [])
    : current
      ? [...new Map(result.items.map((row) => [`${row.type}:${row.id}`, row])).values()]
      : [];
  const active = isMock ? demo : result;
  const selectable = rows.filter((row) => row.href);

  const go = (href: string) => {
    onClose();
    void navigate(href);
  };
  return (
    <Modal title="Search workspace" onClose={onClose}>
      <div
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setIndex((i) =>
              Math.min(
                Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)),
                Math.max(0, selectable.length - 1),
              ),
            );
          }
          const selected = selectable[index];
          if (e.key === 'Enter' && selected && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            go(selected.href);
          }
        }}
      >
        <div className="input-icon">
          <Search size={18} />
          <input
            autoFocus
            aria-label="Search query"
            value={term}
            maxLength={500}
            placeholder="Search projects, tasks, and more…"
            onChange={(e) => {
              setTerm(e.target.value);
              setIndex(0);
            }}
          />
        </div>
        <div className="segmented my-3" aria-label="Entity type">
          {[
            '',
            'Project',
            'Task',
            'Meeting',
            'Document',
            ...(!isMock ? ['Comment', 'Decision', 'Action item', 'Integration activity'] : []),
          ].map((t) => (
            <button
              key={t}
              aria-pressed={type === t}
              onClick={() => {
                setType(t);
                setIndex(0);
              }}
            >
              {t || 'All'}
            </button>
          ))}
        </div>
        {!isMock && !term.trim() ? (
          <EmptyState title="Search your workspace" />
        ) : (!isMock && !current) || active.isPending ? (
          <Skeleton rows={2} />
        ) : active.isError ? (
          <ErrorState error={active.error} retry={() => void active.refetch()} />
        ) : !rows.length ? (
          <EmptyState
            title="No results found"
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setTerm('');
                  setType('');
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          rows.map((row) => {
            const key = `${row.type}:${row.id}`;
            const preview = (
              <span>
                {row.title}
                {(row.projectName || row.snippet) && (
                  <small className="search-preview">
                    {[row.projectName, row.snippet].filter(Boolean).join(' ? ')}
                  </small>
                )}
              </span>
            );
            if (!row.href)
              return (
                <div key={key} className="search-row">
                  {preview}
                  <Badge>{row.type}</Badge>
                </div>
              );
            const position = selectable.indexOf(row);
            return (
              <button
                key={key}
                className={`search-row ${index === position ? 'search-selected' : ''}`}
                onMouseEnter={() => setIndex(position)}
                onClick={() => go(row.href)}
              >
                {preview}
                <Badge>{row.type}</Badge>
                <ArrowRight size={16} />
              </button>
            );
          })
        )}
        {current && result.hasNextPage && (
          <Button
            variant="secondary"
            disabled={result.isFetchingNextPage}
            onClick={() => void result.fetchNextPage()}
          >
            {result.isFetchingNextPage ? 'Loading?' : 'Load more results'}
          </Button>
        )}
        <div className="search-hint">
          <ArrowUp size={14} />
          <ArrowDown size={14} /> to navigate <span>Enter to open</span>
        </div>
      </div>
    </Modal>
  );
}
type CopilotTurn = { prompt: string; reply: Reply };
function Copilot({
  scope,
  onClose,
  saved,
  onTurn,
}: {
  scope?: { id: string; name: string; prompt?: string };
  onClose: () => void;
  saved?: CopilotTurn[];
  onTurn: (turn: CopilotTurn) => void;
}) {
  const [prompt, setPrompt] = useState(scope?.prompt ?? ''),
    [demoHistory, setDemoHistory] = useState<CopilotTurn[]>([]),
    navigate = useNavigate();
  const history = saved ?? demoHistory;
  const transfer = useRef<AbortController | null>(null);
  useEffect(() => () => transfer.current?.abort(), []);
  const m = useMutation({
    mutationFn: (query: string) => {
      if (isMock) return api.rag(query, scope?.id);
      const request = new AbortController();
      transfer.current?.abort();
      transfer.current = request;
      return aiApi.rag(
        query,
        scope?.id,
        history.slice(-3).map((turn) => turn.prompt.slice(0, 500)),
        request.signal,
      );
    },
    onSuccess: (reply, query) => {
      if (isMock) setDemoHistory((previous) => [...previous, { prompt: query, reply }]);
      else onTurn({ prompt: query, reply });
      setPrompt('');
    },
  });
  const example = isMock
    ? 'What is blocking Atlas?'
    : scope
      ? 'What is blocking this project?'
      : 'Which projects need attention?';
  return (
    <Drawer
      title="AI Copilot"
      description={scope ? `Project scope · ${scope.name}` : 'Ask questions across your workspace.'}
      onClose={onClose}
    >
      {!history.length && !m.isPending && (
        <EmptyState
          icon={<Sparkles size={20} />}
          title="What are you working on?"
          description="Ask about a project, decision, or task. Copilot links to its sources."
          action={
            <Button variant="secondary" onClick={() => m.mutate(example)}>
              {example}
            </Button>
          }
        />
      )}
      <div className="chat-stream">
        {history.map(({ prompt: p, reply }, i) => (
          <div key={i} className="grid gap-3">
            <div className="chat-user">{p}</div>
            <Card className="p-4">
              <p>
                {reply.text || 'No sources found. Try a project name or a more specific question.'}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                {reply.sources.map((source, j) =>
                  source.href ? (
                    <CitationChip
                      key={`${source.id}:${j}`}
                      index={j + 1}
                      title={source.title}
                      href={source.href}
                      onClick={() => {
                        onClose();
                        void navigate(source.href);
                      }}
                    />
                  ) : (
                    <span key={`${source.id}:${j}`} className="citation">
                      <span>{j + 1}</span> {source.title}
                    </span>
                  ),
                )}
              </div>
              {!isMock && reply.sources.some((source) => source.snippet) && (
                <details className="mt-3">
                  <summary>Evidence excerpts</summary>
                  {reply.sources.map(
                    (source, j) =>
                      source.snippet && (
                        <p key={`${source.id}:${j}`}>
                          {j + 1}. {source.snippet}
                        </p>
                      ),
                  )}
                </details>
              )}
            </Card>
          </div>
        ))}
        {m.isPending && (
          <>
            <p className="text-muted" role="status">
              Thinking…
            </p>
            <Skeleton rows={2} />
          </>
        )}
        {m.isError && (
          <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
        )}
      </div>
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (prompt.trim() && !m.isPending) m.mutate(prompt.trim());
        }}
      >
        <input
          aria-label="Your message"
          value={prompt}
          maxLength={isMock ? undefined : 2000}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask Nexora anything…"
        />
        <Button
          type="submit"
          aria-label="Send message"
          className="icon-button"
          disabled={!prompt.trim() || m.isPending}
        >
          <Send size={17} />
        </Button>
      </form>
    </Drawer>
  );
}
