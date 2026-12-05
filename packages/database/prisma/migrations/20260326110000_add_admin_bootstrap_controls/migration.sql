-- Ensure AdminUserRole enum type exists
DO $
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AdminUserRole') THEN
        CREATE TYPE "AdminUserRole" AS ENUM ('OWNER', 'ADMIN', 'OPERATOR');
    END IF;
END $;

-- Safely add each enum value only if it is not already present
DO $
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'AdminUserRole' AND e.enumlabel = 'OWNER') THEN
        ALTER TYPE "AdminUserRole" ADD VALUE 'OWNER';
    END IF;
END $;

DO $
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'AdminUserRole' AND e.enumlabel = 'ADMIN') THEN
        ALTER TYPE "AdminUserRole" ADD VALUE 'ADMIN';
    END IF;
END $;

DO $
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'AdminUserRole' AND e.enumlabel = 'OPERATOR') THEN
        ALTER TYPE "AdminUserRole" ADD VALUE 'OPERATOR';
    END IF;
END $;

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
