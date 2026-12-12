import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { api, ApiError, identity } from '@/client/runtime';
import { formText } from '@/shared/forms';
import type { Session } from '@/shared/model';
import { Button, ErrorState, Field } from '@/shared/ui';

export const identityPaths = ['/onboarding', '/verify-email', '/password-recovery'] as const;

function ActionForm({
  title,
  action,
  children,
  success,
}: {
  title: string;
  action: (form: FormData) => Promise<unknown>;
  children: ReactNode;
  success?: string;
}) {
  const mutation = useMutation({ mutationFn: action, gcTime: 0 });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(new FormData(event.currentTarget));
  }
  return (
    <form className="form-stack" onSubmit={submit}>
      {children}
      {mutation.isError && <ErrorState error={mutation.error} retry={() => mutation.reset()} />}
      {mutation.error instanceof ApiError && mutation.error.validation.length > 0 && (
        <ul className="text-muted" role="alert">
          {mutation.error.validation.map(({ field, message }) => (
            <li key={field}>{message}</li>
          ))}
        </ul>
      )}
      <Button type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? 'Submitting...' : title}
      </Button>
      {mutation.isSuccess && success && <p role="status">{success}</p>}
    </form>
  );
}

function Code({ id }: { id: string }) {
  return (
    <Field label="One-time code" name={id}>
      <input id={id} name="token" autoComplete="one-time-code" required />
    </Field>
  );
}

export function PasswordRecovery() {
  const [reset, setReset] = useState(false);
  return (
    <>
      <h1>{reset ? 'Reset your password' : 'Recover your password'}</h1>
      {reset ? (
        <ActionForm
          key="reset"
          title="Reset password"
          action={async (form) => {
            await identity.resetPassword(
              formText(form, 'token').trim(),
              formText(form, 'password'),
            );
          }}
          success="Password updated. Sign in with your new password."
        >
          <Code id="reset-code" />
          <Field label="New password" name="new-password">
            <input
              id="new-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
            />
          </Field>
        </ActionForm>
      ) : (
        <ActionForm
          key="request"
          title="Send recovery code"
          action={(form) => identity.requestReset(formText(form, 'email').trim())}
          success="If an account exists, a recovery code will be sent to this address."
        >
          <Field label="Email address" name="recovery-email">
            <input id="recovery-email" name="email" type="email" autoComplete="email" required />
          </Field>
        </ActionForm>
      )}
      <Button variant="ghost" onClick={() => setReset(!reset)}>
        {reset ? 'Request a new code' : 'Enter a recovery code'}
      </Button>
      <Link className="text-link" to="/login">
        Back to sign in
      </Link>
    </>
  );
}

export function VerifyEmail({
  session,
  onSession,
}: {
  session: Session;
  onSession: (s: Session) => void;
}) {
  const request = useMutation({ mutationFn: identity.requestVerification });
  return (
    <>
      <h1>Verify your email</h1>
      <p>{session.user.email}</p>
      {session.user.emailVerified ? (
        <p role="status">Your email is verified.</p>
      ) : (
        <>
          <Button variant="secondary" onClick={() => request.mutate()} disabled={request.isPending}>
            Send verification code
          </Button>
          {request.isSuccess && <p role="status">Check your email for the verification code.</p>}
          {request.isError && <ErrorState error={request.error} retry={() => request.mutate()} />}
          <ActionForm
            title="Verify email"
            action={async (form) => {
              await identity.verifyEmail(formText(form, 'token').trim());
              onSession(await api.refresh());
            }}
          >
            <Code id="verification-code" />
          </ActionForm>
        </>
      )}
      <Link className="text-link" to={session.user.tenantId ? '/' : '/onboarding'}>
        Continue
      </Link>
    </>
  );
}

export function Onboarding({
  session,
  onSession,
}: {
  session: Session;
  onSession: (s: Session | null) => void;
}) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [tenant, setTenant] = useState<string>();
  const activate = useMutation({
    mutationFn: api.switchTenant,
    onSuccess: (next) => {
      onSession(next);
      void navigate('/', { replace: true });
    },
  });
  const logout = useMutation({ mutationFn: api.logout, onSuccess: () => onSession(null) });
  const choose = (id: string) => {
    setTenant(id);
    activate.mutate(id);
  };
  return (
    <>
      <h1>Set up your workspace</h1>
      {tenant ? (
        <>
          <p role="status">
            {activate.isPending ? 'Opening your workspace...' : 'Your workspace is ready to open.'}
          </p>
          {activate.isError && (
            <ErrorState error={activate.error} retry={() => activate.mutate(tenant)} />
          )}
        </>
      ) : (
        <>
          <div className="toolbar">
            <Button
              variant={mode === 'create' ? 'primary' : 'secondary'}
              onClick={() => setMode('create')}
            >
              Create workspace
            </Button>
            <Button
              variant={mode === 'join' ? 'primary' : 'secondary'}
              onClick={() => setMode('join')}
            >
              Use an invitation
            </Button>
          </div>
          {mode === 'create' ? (
            <ActionForm
              key="create"
              title="Create and open workspace"
              action={async (form) => {
                choose(await identity.createWorkspace(formText(form, 'name').trim()));
              }}
            >
              <Field label="Workspace name" name="workspace-name">
                <input id="workspace-name" name="name" minLength={2} maxLength={120} required />
              </Field>
            </ActionForm>
          ) : (
            <ActionForm
              key="join"
              title="Accept invitation"
              action={async (form) => {
                choose(await identity.acceptInvitation(formText(form, 'token').trim()));
              }}
            >
              <Code id="invitation-code" />
            </ActionForm>
          )}
          {session.user.tenants.map((entry) => (
            <Button key={entry.id} variant="secondary" onClick={() => choose(entry.id)}>
              Open {entry.name}
            </Button>
          ))}
        </>
      )}
      {!session.user.emailVerified && (
        <Link className="text-link" to="/verify-email">
          Verify email
        </Link>
      )}
      {session.user.tenantId && (
        <Link className="text-link" to="/">
          Back to dashboard
        </Link>
      )}
      <Button
        variant="ghost"
        onClick={() => logout.mutate()}
        disabled={logout.isPending || activate.isPending}
      >
        Sign out
      </Button>
      {logout.isError && <ErrorState error={logout.error} retry={() => logout.mutate()} />}
    </>
  );
}

export function InviteForm() {
  return (
    <ActionForm
      title="Send invitation"
      success="Invitation sent."
      action={(form) => {
        const role = formText(form, 'role');
        if (role !== 'MANAGER' && role !== 'MEMBER' && role !== 'VIEWER')
          throw new Error('Select a workspace role.');
        return identity.invite({ email: formText(form, 'email').trim(), role });
      }}
    >
      <Field label="Email address" name="invite-email">
        <input id="invite-email" name="email" type="email" required />
      </Field>
      <Field label="Workspace role" name="invite-role">
        <select id="invite-role" name="role" defaultValue="MEMBER">
          <option value="VIEWER">Viewer</option>
          <option value="MEMBER">Member</option>
          <option value="MANAGER">Manager</option>
        </select>
      </Field>
    </ActionForm>
  );
}
