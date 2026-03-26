import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AdminSessionClaims } from './admin-session';
import { verifyAdminSessionToken } from './admin-session';

type RequestWithAdminSession = {
  headers: Record<string, string | string[] | undefined>;
  adminSession?: AdminSessionClaims | null;
};

@Injectable()
export class AdminAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequestWithAdminSession>();
    const configuredToken = process.env.ADMIN_API_TOKEN;

    if (!configuredToken) {
      throw new UnauthorizedException('ADMIN_API_TOKEN is not configured');
    }

    const authHeader = req.headers['authorization'] || '';
    const tokenFromHeader =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : null;

    if (!tokenFromHeader || tokenFromHeader !== configuredToken) {
      throw new UnauthorizedException('Invalid admin token');
    }

    const rawSessionHeader = req.headers['x-admin-session'];
    const sessionToken =
      typeof rawSessionHeader === 'string' ? rawSessionHeader.trim() : null;

    req.adminSession = null;

    if (sessionToken) {
      const sessionSecret = process.env.ADMIN_SESSION_SECRET?.trim();
      if (!sessionSecret) {
        throw new UnauthorizedException('ADMIN_SESSION_SECRET is not configured');
      }

      const claims = verifyAdminSessionToken(sessionToken, sessionSecret);
      if (!claims) {
        throw new UnauthorizedException('Invalid admin session');
      }

      req.adminSession = claims;
    }

    return true;
  }
}
