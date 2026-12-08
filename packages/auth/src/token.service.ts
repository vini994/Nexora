import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '@nexora/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';

const DEV_FALLBACK_JWT_SECRET = 'nexora-dev-only-jwt-secret-change-in-production-32chars';

export interface AccessTokenClaims {
  sub: string;
  email: string;
  tid?: string;
  sid?: string;
}

export interface SignAccessTokenInput {
  userId: string;
  email: string;
  tenantId?: string;
  sessionId?: string;
}

@Injectable()
export class TokenService {
  private readonly secret: string;
  private readonly requireSession: boolean;
  private readonly issuer: string;
  private readonly audience: string;
  private readonly expiresIn: string;

  constructor(@Inject(APP_ENV_TOKEN) env: AppEnv) {
    this.requireSession = env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test';
    if (this.requireSession && !env.JWT_SECRET) {
      throw new Error('JWT_SECRET must be configured in production');
    }
    this.secret = env.JWT_SECRET ?? DEV_FALLBACK_JWT_SECRET;
    this.issuer = env.JWT_ISSUER;
    this.audience = env.JWT_AUDIENCE;
    this.expiresIn = env.JWT_EXPIRES_IN;
  }

  signAccessToken(input: SignAccessTokenInput): string {
    const payload: Record<string, string> = {
      email: input.email,
      ...(input.sessionId ? { sid: input.sessionId } : {}),
      ...(input.tenantId ? { tid: input.tenantId } : {}),
    };

    const options: SignOptions = {
      algorithm: 'HS256',
      issuer: this.issuer,
      audience: this.audience,
      subject: input.userId,
      expiresIn: this.expiresIn as SignOptions['expiresIn'],
    };

    return jwt.sign(payload, this.secret, options);
  }

  verifyAccessToken(token: string): AccessTokenClaims {
    try {
      const decoded = jwt.verify(token, this.secret, {
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: this.audience,
      });

      if (typeof decoded === 'string') {
        throw new AppException('Invalid access token', 'INVALID_TOKEN', HttpStatus.UNAUTHORIZED);
      }

      const payload = decoded as JwtPayload & { email?: unknown; tid?: unknown; sid?: unknown };
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new AppException('Invalid token subject', 'INVALID_TOKEN', HttpStatus.UNAUTHORIZED);
      }
      if (typeof payload.email !== 'string' || payload.email.length === 0) {
        throw new AppException('Invalid token claims', 'INVALID_TOKEN', HttpStatus.UNAUTHORIZED);
      }

      const sid =
        typeof payload.sid === 'string' &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.sid)
          ? payload.sid
          : undefined;
      if ((this.requireSession || payload.sid !== undefined) && !sid)
        throw new AppException('Session required', 'INVALID_TOKEN', HttpStatus.UNAUTHORIZED);
      return {
        ...(sid ? { sid } : {}),
        sub: payload.sub,
        email: payload.email,
        ...(typeof payload.tid === 'string' && payload.tid.length > 0 ? { tid: payload.tid } : {}),
      };
    } catch (error) {
      if (error instanceof AppException) {
        throw error;
      }
      if (error instanceof jwt.TokenExpiredError) {
        throw new AppException(
          'Access token has expired',
          'TOKEN_EXPIRED',
          HttpStatus.UNAUTHORIZED,
        );
      }
      throw new AppException('Invalid access token', 'INVALID_TOKEN', HttpStatus.UNAUTHORIZED);
    }
  }
}
