-- CreateEnum
CREATE TYPE "AdminUserRole" AS ENUM ('OWNER', 'ADMIN', 'OPERATOR');

-- AlterTable
ALTER TABLE "AdminUser"
ADD COLUMN "role" "AdminUserRole" NOT NULL DEFAULT 'ADMIN',
ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "boolValue" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);
