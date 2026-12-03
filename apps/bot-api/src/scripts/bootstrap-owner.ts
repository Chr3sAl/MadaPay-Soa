import { PrismaClient } from '@prisma/client';
import { createHash } from 'crypto';

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function hashPassword(rawPassword: string): string {
  return `sha256:${createHash('sha256').update(rawPassword).digest('hex')}`;
}

async function main() {
  const ownerEmail = requiredEnv('ADMIN_OWNER_EMAIL').toLowerCase();
  const ownerPassword = requiredEnv('ADMIN_OWNER_PASSWORD');
  const ownerName = process.env.ADMIN_OWNER_NAME?.trim() || 'MadaPay Owner';
  const prisma = new PrismaClient();

  try {
    const owner = await prisma.adminUser.upsert({
      where: { email: ownerEmail },
      create: {
        email: ownerEmail,
        passwordHash: hashPassword(ownerPassword),
        name: ownerName,
        role: 'OWNER',
        mustChangePassword: false,
      },
      update: {
        passwordHash: hashPassword(ownerPassword),
        name: ownerName,
        role: 'OWNER',
        mustChangePassword: false,
      },
      select: {
        id: true,
        email: true,
        role: true,
      },
    });

    console.log(`Bootstrapped owner: ${owner.email} (${owner.role})`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
