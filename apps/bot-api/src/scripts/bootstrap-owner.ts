import { PrismaClient } from '@prisma/client';
import { createHash } from 'crypto';

function hashPassword(rawPassword: string): string {
  return `sha256:${createHash('sha256').update(rawPassword.trim()).digest('hex')}`;
}

async function main() {
  const prisma = new PrismaClient();

  const ownerEmail = (process.env.ADMIN_OWNER_EMAIL || 'chr3s@madapay.com')
    .trim()
    .toLowerCase();
  const ownerPassword = process.env.ADMIN_OWNER_PASSWORD || 'MadapaySoa8659';
  const ownerName = (process.env.ADMIN_OWNER_NAME || 'MadaPay Owner').trim();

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

  await prisma.$disconnect();
}

void main();
