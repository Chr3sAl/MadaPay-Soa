import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../admin/password-hash';

const prisma = new PrismaClient();

const BOOTSTRAP_COMPLETE_KEY = 'bootstrapComplete';

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function runBootstrap() {
  const ownerEmail = getRequiredEnv('BOOTSTRAP_OWNER_EMAIL').toLowerCase();
  const ownerName = getRequiredEnv('BOOTSTRAP_OWNER_NAME');
  const ownerPassword = getRequiredEnv('BOOTSTRAP_OWNER_PASSWORD');

  const bootstrapSetting = await prisma.setting.findUnique({
    where: { key: BOOTSTRAP_COMPLETE_KEY },
  });

  if (bootstrapSetting?.boolValue) {
    console.log('Bootstrap already completed. No changes applied.');
    return;
  }

  const existingOwner = await prisma.adminUser.findFirst({
    where: { role: 'OWNER' },
    select: { id: true, email: true },
  });

  if (existingOwner) {
    throw new Error(
      `Bootstrap cannot continue: owner already exists (${existingOwner.email}).`,
    );
  }

  const existingEmail = await prisma.adminUser.findUnique({
    where: { email: ownerEmail },
    select: { id: true },
  });

  if (existingEmail) {
    throw new Error('Bootstrap cannot continue: email is already in use.');
  }

  await prisma.$transaction([
    prisma.adminUser.create({
      data: {
        email: ownerEmail,
        name: ownerName,
        role: 'OWNER',
        passwordHash: hashPassword(ownerPassword),
        mustChangePassword: true,
      },
    }),
    prisma.setting.upsert({
      where: { key: BOOTSTRAP_COMPLETE_KEY },
      create: { key: BOOTSTRAP_COMPLETE_KEY, boolValue: true },
      update: { boolValue: true },
    }),
  ]);

  console.log(
    'Owner bootstrap completed. The owner must change password on first login.',
  );
}

runBootstrap()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
