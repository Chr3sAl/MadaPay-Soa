import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AdminSessionClaims } from './admin-session';

type RequestWithSession = {
  adminSession?: AdminSessionClaims | null;
};

@Injectable()
export class OwnerSessionGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequestWithSession>();
    const claims = req.adminSession;

    if (!claims) {
      throw new UnauthorizedException('Owner session is required');
    }

    if (claims.role !== 'OWNER') {
      throw new ForbiddenException('Owner role is required');
    }

    return true;
  }
}
