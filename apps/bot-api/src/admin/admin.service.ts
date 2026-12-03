import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, TransactionStatus } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { join } from 'path';
import {
  canAdmin,
  type AdminCapability,
  type AdminPrincipal,
  type AdminRole,
  isAdminRole,
} from '../auth/admin-roles';
import { PrismaService } from '../db/prisma.service';
import {
  BOT_REPLY_TEMPLATE_KEYS,
  defaultReplyTemplate,
  isBotReplyTemplateKey,
  type SupportedLanguage,
} from '../messenger/bot-reply-templates';

type AuditAction =
  | 'LOGIN'
  | 'LOGOUT'
  | 'RESOLVE_SUCCESS'
  | 'RESOLVE_FAILED'
  | 'UPDATE_EXCHANGE_RATE'
  | 'UPDATE_BOT_REPLY'
  | 'CREATE_ADMIN_USER'
  | 'UPDATE_ADMIN_ROLE'
  | 'CREATE_USER_DENIED'
  | 'CREATE_USER_RATE_LIMITED'
  | 'CREATE_USER'
  | 'CREATE_USER_FAILED';

type AuditLogRecord = {
  at: string;
  actor: string;
  action: AuditAction;
  transactionId: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
};

type UserCreateAttempt = {
  count: number;
  resetAt: number;
};

@Injectable()
export class AdminService implements OnModuleInit {
  private readonly logger = new Logger(AdminService.name);
  private readonly auditLogPath = join(process.cwd(), 'admin-audit.log');
  private readonly userCreateRateLimit = new Map<string, UserCreateAttempt>();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    await this.ensureOwnerAccount();
  }

  private async ensureOwnerAccount() {
    const ownerEmail = process.env.ADMIN_OWNER_EMAIL?.trim().toLowerCase();
    const ownerPassword = process.env.ADMIN_OWNER_PASSWORD;
    const ownerName = process.env.ADMIN_OWNER_NAME?.trim() || 'MadaPay Owner';

    if (!ownerEmail || !ownerPassword) {
      throw new Error(
        'ADMIN_OWNER_EMAIL and ADMIN_OWNER_PASSWORD must be configured; refusing to create an owner with default credentials.',
      );
    }

    const ownerPasswordHash = this.hashPassword(ownerPassword);

    const adminUserColumns = await this.getAdminUserColumns();
    const hasRoleColumn = adminUserColumns.has('role');
    const hasMustChangePasswordColumn =
      adminUserColumns.has('mustChangePassword');

    const owner =
      hasRoleColumn && hasMustChangePasswordColumn
        ? await this.prisma.adminUser.upsert({
            where: { email: ownerEmail },
            create: {
              email: ownerEmail,
              name: ownerName,
              role: 'OWNER',
              passwordHash: ownerPasswordHash,
            },
            update: {
              name: ownerName,
              role: 'OWNER',
              passwordHash: ownerPasswordHash,
            },
            select: {
              id: true,
              email: true,
            },
          })
        : await this.bootstrapOwnerWithLegacyColumns({
            ownerEmail,
            ownerName,
            ownerPasswordHash,
            hasRoleColumn,
          });

    await this.writeAuditLog({
      actor: 'system-bootstrap',
      action: 'CREATE_ADMIN_USER',
      transactionId: `admin-user:${owner.id}`,
      payload: {
        email: owner.email,
        role: hasRoleColumn ? 'OWNER' : 'UNAVAILABLE',
      },
      result: { bootstrapped: true },
    });
  }

  private async getAdminUserColumns() {
    const rows = (await this.prisma.$queryRaw<
      Array<{ column_name: string }>
    >`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AdminUser'`) as Array<{
      column_name: string;
    }>;

    return new Set(rows.map((row) => row.column_name));
  }

  private async bootstrapOwnerWithLegacyColumns(input: {
    ownerEmail: string;
    ownerName: string;
    ownerPasswordHash: string;
    hasRoleColumn: boolean;
  }) {
    const ownerId = randomUUID();
    const query = input.hasRoleColumn
      ? `INSERT INTO "AdminUser" ("id", "email", "name", "passwordHash", "role")
         VALUES ($1, $2, $3, $4, $5::"AdminRole")
         ON CONFLICT ("email")
         DO UPDATE SET
           "name" = EXCLUDED."name",
           "passwordHash" = EXCLUDED."passwordHash",
           "role" = EXCLUDED."role"
         RETURNING "id", "email"`
      : `INSERT INTO "AdminUser" ("id", "email", "name", "passwordHash")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("email")
         DO UPDATE SET
           "name" = EXCLUDED."name",
           "passwordHash" = EXCLUDED."passwordHash"
         RETURNING "id", "email"`;

    const params = input.hasRoleColumn
      ? [ownerId, input.ownerEmail, input.ownerName, input.ownerPasswordHash, 'OWNER']
      : [ownerId, input.ownerEmail, input.ownerName, input.ownerPasswordHash];

    const [owner] = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; email: string }>
    >(query, ...params);

    if (!input.hasRoleColumn) {
      this.logger.warn(
        'AdminUser.role column is missing. Owner account created without explicit OWNER role. Run pending Prisma migrations.',
      );
    } else {
      this.logger.warn(
        'AdminUser.mustChangePassword column is missing. Owner bootstrap used legacy SQL path. Run pending Prisma migrations.',
      );
    }

    return owner;
  }

  requireCapability(principal: AdminPrincipal, capability: AdminCapability) {
    if (canAdmin(principal, capability)) {
      return;
    }

    throw new ForbiddenException(
      `403 Forbidden: ${principal.role} cannot perform ${capability}.`,
    );
  }

  async listTransactions(input: {
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(input.page || 1));
    const limit = Math.min(200, Math.max(1, Number(input.limit || 20)));
    const skip = (page - 1) * limit;

    const status = this.toTransactionStatus(input.status);
    const where = status ? { status } : {};

    const [items, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        include: {
          customer: {
            select: {
              id: true,
              messengerPsid: true,
              fullName: true,
              phone: true,
              language: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      items,
    };
  }

  async getTransactionById(id: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true,
            messengerPsid: true,
            fullName: true,
            phone: true,
            language: true,
          },
        },
      },
    });

    if (!tx) throw new NotFoundException('Transaction not found');
    return tx;
  }

  async writeAuditLog(entry: {
    actor: string;
    action: AuditAction;
    transactionId: string;
    payload: Record<string, unknown>;
    result: Record<string, unknown>;
  }) {
    const line: AuditLogRecord = {
      at: new Date().toISOString(),
      actor: entry.actor,
      action: entry.action,
      transactionId: entry.transactionId,
      payload: entry.payload,
      result: entry.result,
    };

    await fs.appendFile(this.auditLogPath, `${JSON.stringify(line)}\n`, 'utf8');
  }

  assertCanCreateUser(actorKey: string) {
    const now = Date.now();
    const WINDOW_MS = 60_000;
    const LIMIT = 5;

    const existing = this.userCreateRateLimit.get(actorKey);
    if (!existing || now >= existing.resetAt) {
      this.userCreateRateLimit.set(actorKey, {
        count: 1,
        resetAt: now + WINDOW_MS,
      });
      return;
    }

    if (existing.count >= LIMIT) {
      const retryAfterSeconds = Math.ceil((existing.resetAt - now) / 1000);
      throw new HttpException(
        `Rate limit exceeded. Retry in ${retryAfterSeconds}s.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    existing.count += 1;
    this.userCreateRateLimit.set(actorKey, existing);
  }

  async createAdminUser(input: {
    email: string;
    name: string;
    password: string;
    role: string;
  }) {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    const password = input.password;

    if (!email || !email.includes('@')) {
      throw new BadRequestException('A valid email is required');
    }

    if (!name) {
      throw new BadRequestException('Name is required');
    }

    if (password.length < 12) {
      throw new BadRequestException('Password must be at least 12 characters');
    }

    if (!isAdminRole(input.role)) {
      throw new BadRequestException(
        'role must be one of OWNER, ADMIN, REVIEWER',
      );
    }

    const passwordHash = this.hashPassword(password);

    try {
      return await this.prisma.adminUser.create({
        data: {
          email,
          name,
          passwordHash,
          role: input.role as AdminRole,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          createdAt: true,
        },
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('A user with this email already exists');
      }
      throw error;
    }
  }

  async readAuditLogs(limit = 50) {
    const safeLimit = Math.min(200, Math.max(1, Number(limit || 50)));

    try {
      const content = await fs.readFile(this.auditLogPath, 'utf8');
      const lines = content
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      const records = lines
        .slice(-safeLimit)
        .reverse()
        .map((line) => {
          try {
            return JSON.parse(line) as AuditLogRecord;
          } catch {
            return null;
          }
        })
        .filter(Boolean);

      return {
        totalReturned: records.length,
        items: records,
      };
    } catch {
      return {
        totalReturned: 0,
        items: [],
      };
    }
  }

  async getActiveExchangeRate() {
    const rate = await this.prisma.exchangeRate.findFirst({
      where: {
        from: 'MGA',
        to: 'CNY',
        isActive: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (!rate) {
      throw new NotFoundException('Active exchange rate not found');
    }

    return rate;
  }

  async updateActiveExchangeRate(nextRate: number) {
    const normalizedRate = Number(nextRate);

    if (!Number.isFinite(normalizedRate) || normalizedRate <= 0) {
      throw new BadRequestException('Rate must be a positive number');
    }

    const existing = await this.prisma.exchangeRate.findFirst({
      where: {
        from: 'MGA',
        to: 'CNY',
        isActive: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existing) {
      return this.prisma.exchangeRate.update({
        where: { id: existing.id },
        data: {
          rate: normalizedRate.toFixed(6),
          startsAt: new Date(),
        },
      });
    }

    return this.prisma.exchangeRate.create({
      data: {
        id: `fx_mga_cny_${Date.now()}`,
        from: 'MGA',
        to: 'CNY',
        rate: normalizedRate.toFixed(6),
        isActive: true,
        startsAt: new Date(),
      },
    });
  }

  async getBotReplyTemplates(key: string) {
    if (!isBotReplyTemplateKey(key)) {
      throw new BadRequestException(
        `Invalid key. Allowed keys: ${BOT_REPLY_TEMPLATE_KEYS.join(', ')}`,
      );
    }

    const storedTemplates = await this.prisma.botReplyTemplate.findMany({
      where: { key },
      select: {
        language: true,
        content: true,
      },
    });

    const templateMap = new Map(
      storedTemplates.map((item) => [item.language, item.content]),
    );
    const languages: SupportedLanguage[] = ['EN', 'FR', 'MG'];
    const templates = languages.reduce(
      (acc, language) => {
        acc[language] =
          templateMap.get(language) || defaultReplyTemplate(language, key);
        return acc;
      },
      {} as Record<SupportedLanguage, string>,
    );

    return { key, templates };
  }

  async updateBotReplyTemplates(
    key: string,
    templates: Partial<Record<SupportedLanguage, string>>,
  ) {
    if (!isBotReplyTemplateKey(key)) {
      throw new BadRequestException(
        `Invalid key. Allowed keys: ${BOT_REPLY_TEMPLATE_KEYS.join(', ')}`,
      );
    }

    const updates = Object.entries(templates) as Array<
      [SupportedLanguage, string]
    >;
    if (updates.length === 0) {
      throw new BadRequestException(
        'At least one language template is required',
      );
    }

    const operations = updates.map(([language, content]) => {
      const normalized = content.trim();
      if (!normalized) {
        throw new BadRequestException(
          `Template for ${language} must be non-empty`,
        );
      }

      return this.prisma.botReplyTemplate.upsert({
        where: {
          key_language: {
            key,
            language,
          },
        },
        update: {
          content: normalized,
        },
        create: {
          key,
          language,
          content: normalized,
        },
      });
    });

    await this.prisma.$transaction(operations);

    return this.getBotReplyTemplates(key);
  }

  async listAdminUsers() {
    return this.prisma.adminUser.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
      },
    });
  }

  async createAdminUserAccount(input: {
    email: string;
    name: string;
    password?: string;
    passwordHash?: string;
    role: string;
  }) {
    if (!isAdminRole(input.role)) {
      throw new BadRequestException(
        'role must be one of OWNER, ADMIN, REVIEWER',
      );
    }

    const normalizedPasswordHash = input.password
      ? this.hashPassword(input.password)
      : input.passwordHash?.trim();

    if (!normalizedPasswordHash) {
      throw new BadRequestException('password or passwordHash is required');
    }

    return this.prisma.adminUser.create({
      data: {
        email: input.email.trim().toLowerCase(),
        name: input.name.trim(),
        passwordHash: normalizedPasswordHash,
        role: input.role,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
      },
    });
  }

  async updateAdminRole(id: string, role: string) {
    if (!isAdminRole(role)) {
      throw new BadRequestException(
        'role must be one of OWNER, ADMIN, REVIEWER',
      );
    }

    try {
      return await this.prisma.adminUser.update({
        where: { id },
        data: { role },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          createdAt: true,
        },
      });
    } catch {
      throw new NotFoundException('Admin user not found');
    }
  }

  private hashPassword(rawPassword: string): string {
    const normalized = rawPassword.trim();

    if (normalized.length < 8) {
      throw new BadRequestException(
        'Password must be at least 8 characters long',
      );
    }

    return `sha256:${createHash('sha256').update(normalized).digest('hex')}`;
  }

  private toTransactionStatus(status?: string): TransactionStatus | undefined {
    if (!status) return undefined;
    if (
      Object.values(TransactionStatus).includes(status as TransactionStatus)
    ) {
      return status as TransactionStatus;
    }

    throw new BadRequestException(
      `Invalid status '${status}'. Allowed: ${Object.values(TransactionStatus).join(', ')}`,
    );
  }
}
