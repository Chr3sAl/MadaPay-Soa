-- Ensure enum exists (and includes expected values)
DO $$
BEGIN
    CREATE TYPE "AdminUserRole" AS ENUM ('OWNER', 'ADMIN', 'OPERATOR');
EXCEPTION
    WHEN duplicate_object THEN
        NULL;
END $$;

ALTER TYPE "AdminUserRole" ADD VALUE IF NOT EXISTS 'OWNER';
ALTER TYPE "AdminUserRole" ADD VALUE IF NOT EXISTS 'ADMIN';
ALTER TYPE "AdminUserRole" ADD VALUE IF NOT EXISTS 'OPERATOR';

-- Ensure role/mustChangePassword columns exist
ALTER TABLE "AdminUser"
ADD COLUMN IF NOT EXISTS "role" "AdminUserRole";

ALTER TABLE "AdminUser"
ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN;

UPDATE "AdminUser"
SET "role" = 'ADMIN'
WHERE "role" IS NULL;

UPDATE "AdminUser"
SET "mustChangePassword" = true
WHERE "mustChangePassword" IS NULL;

ALTER TABLE "AdminUser"
ALTER COLUMN "role" SET DEFAULT 'ADMIN',
ALTER COLUMN "role" SET NOT NULL,
ALTER COLUMN "mustChangePassword" SET DEFAULT true,
ALTER COLUMN "mustChangePassword" SET NOT NULL;

-- Ensure Setting table exists
CREATE TABLE IF NOT EXISTS "Setting" (
    "key" TEXT NOT NULL,
    "boolValue" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);
