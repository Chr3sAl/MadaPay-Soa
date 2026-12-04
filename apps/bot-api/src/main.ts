import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function getAllowedOrigins(): string[] {
  const raw = process.env.CORS_ALLOWED_ORIGINS?.trim();
  if (!raw) return [];

  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

async function bootstrap() {
  getRequiredEnv('DATABASE_URL');
  getRequiredEnv('META_VERIFY_TOKEN');
  getRequiredEnv('META_PAGE_ACCESS_TOKEN');
  getRequiredEnv('ADMIN_API_TOKEN');

  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();

  const allowedOrigins = getAllowedOrigins();
  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    credentials: true,
  });

  const port = Number(process.env.PORT || 3000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
