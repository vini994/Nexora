import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '@nexora/common';
import { PrismaService } from '@nexora/database';
import { IS_PUBLIC_KEY, type RequestWithAuthContext } from './auth.decorators';
import { TokenService } from './token.service';

interface HttpRequestWithAuth extends RequestWithAuthContext {
  headers: Record<string, string | string[] | undefined>;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<HttpRequestWithAuth>();
    const token = this.extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new AppException(
        'Missing authentication token',
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const claims = this.tokenService.verifyAccessToken(token);

    if (
      claims.sid &&
      !(await this.prisma.authSession.findFirst({
        where: {
          id: claims.sid,
          userId: claims.sub,
          tenantId: claims.tid ?? null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      }))
    )
      throw new AppException('Session is inactive', 'UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new AppException(
        'User account is inactive or does not exist',
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
      );
    }

    request.actor = {
      userId: user.id,
      sessionId: claims.sid,
      email: user.email,
      name: user.name,
      ...(claims.tid ? { tenantId: claims.tid } : {}),
    };

    return true;
  }

  private extractBearerToken(header: string | string[] | undefined): string | null {
    const value = Array.isArray(header) ? header[0] : header;
    if (!value) {
      return null;
    }
    const [scheme, token] = value.split(' ');
    if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
      return null;
    }
    return token.trim() || null;
  }
}
