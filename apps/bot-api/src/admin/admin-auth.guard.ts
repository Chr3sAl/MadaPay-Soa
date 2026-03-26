import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../db/prisma.service';
import { type AdminRole, isAdminRole } from '../auth/admin-roles';

type GuardRequest = {
  headers: Record<string, string | string[] | undefined>;
  adminPrincipal?: {
    email: string;
    role: AdminRole;
  };
};

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<GuardRequest>();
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

    const adminEmail = this.getSingleHeader(
      req.headers['x-admin-user'],
    )?.trim();

    if (!adminEmail) {
      throw new UnauthorizedException(
        'Missing x-admin-user header for admin identity.',
      );
    }

    const dbAdmin = await this.prisma.adminUser.findUnique({
      where: { email: adminEmail },
      select: { email: true, role: true },
    });

    const headerRole = this.getSingleHeader(
      req.headers['x-admin-role'],
    )?.trim();
    const fallbackRole = process.env.ADMIN_DEFAULT_ROLE?.trim();

    const resolvedRole =
      dbAdmin?.role ||
      (isAdminRole(headerRole) ? headerRole : null) ||
      (isAdminRole(fallbackRole) ? fallbackRole : 'REVIEWER');

    req.adminPrincipal = {
      email: dbAdmin?.email || adminEmail,
      role: resolvedRole,
    };

    return true;
  }

  private getSingleHeader(
    value: string | string[] | undefined,
  ): string | undefined {
    if (!value) {
      return undefined;
    }

    return Array.isArray(value) ? value[0] : value;
  }
}
