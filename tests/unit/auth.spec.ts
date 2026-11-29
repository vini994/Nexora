import { hashPassword, TokenService, verifyPassword } from '@nexora/auth';
import { validateEnv } from '@nexora/config';
import { roleHasPermission } from '@nexora/contracts';
import jwt from 'jsonwebtoken';

describe('Auth & RBAC Unit Tests', () => {
  const env = validateEnv({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-jwt-secret-at-least-32-characters-long',
    JWT_ISSUER: 'nexora-api',
    JWT_AUDIENCE: 'nexora-clients',
    JWT_EXPIRES_IN: '15m',
  });
  const tokenService = new TokenService(env);

  it('signs and verifies a valid JWT with issuer, audience, subject, and tenantId', () => {
    const token = tokenService.signAccessToken({
      userId: 'user-123',
      email: 'alice@nexora.dev',
      tenantId: 'tenant-456',
    });

    const claims = tokenService.verifyAccessToken(token);
    expect(claims.sub).toBe('user-123');
    expect(claims.email).toBe('alice@nexora.dev');
    expect(claims.tid).toBe('tenant-456');
  });

  it('rejects JWT signed with wrong secret, wrong issuer, or wrong audience', () => {
    const wrongSecret = jwt.sign({ email: 'a@b.com' }, 'wrong-secret-32-characters-minimum', {
      issuer: 'nexora-api',
      audience: 'nexora-clients',
      subject: 'user-1',
      expiresIn: '15m',
    });
    expect(() => tokenService.verifyAccessToken(wrongSecret)).toThrow(/Invalid access token/);

    const wrongIssuer = jwt.sign({ email: 'a@b.com' }, env.JWT_SECRET!, {
      issuer: 'other-issuer',
      audience: 'nexora-clients',
      subject: 'user-1',
      expiresIn: '15m',
    });
    expect(() => tokenService.verifyAccessToken(wrongIssuer)).toThrow(/Invalid access token/);

    const wrongAudience = jwt.sign({ email: 'a@b.com' }, env.JWT_SECRET!, {
      issuer: 'nexora-api',
      audience: 'other-audience',
      subject: 'user-1',
      expiresIn: '15m',
    });
    expect(() => tokenService.verifyAccessToken(wrongAudience)).toThrow(/Invalid access token/);
  });

  it('rejects expired JWT', () => {
    const expired = jwt.sign({ email: 'a@b.com' }, env.JWT_SECRET!, {
      issuer: 'nexora-api',
      audience: 'nexora-clients',
      subject: 'user-1',
      expiresIn: '-10s',
    });
    expect(() => tokenService.verifyAccessToken(expired)).toThrow(/expired/);
  });

  it('hashes and verifies passwords securely with scrypt', async () => {
    const hash = await hashPassword('MySecurePass123!');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(await verifyPassword('MySecurePass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPass123!', hash)).toBe(false);
  });

  it('enforces explicit role permissions', () => {
    expect(roleHasPermission('OWNER', 'audit.read')).toBe(true);
    expect(roleHasPermission('ADMIN', 'integration.manage')).toBe(true);
    expect(roleHasPermission('MANAGER', 'agent.approve')).toBe(true);
    expect(roleHasPermission('MANAGER', 'audit.read')).toBe(false);
    expect(roleHasPermission('MEMBER', 'task.create')).toBe(true);
    expect(roleHasPermission('MEMBER', 'project.delete')).toBe(false);
    expect(roleHasPermission('VIEWER', 'project.read')).toBe(true);
    expect(roleHasPermission('VIEWER', 'task.create')).toBe(false);
  });
});
