-- Clean baseline for the current MadaPay Prisma schema.
CREATE TYPE "Language" AS ENUM ('en', 'fr', 'mg');
CREATE TYPE "QuoteMode" AS ENUM ('MGA_TOTAL_INCLUDING_FEE', 'CNY_TARGET_EXACT');
CREATE TYPE "PayoutMethod" AS ENUM ('ALIPAY', 'WECHAT_PAY');
CREATE TYPE "TransactionStatus" AS ENUM (
  'QUOTE_CREATED', 'QUOTE_CONFIRMED', 'WAITING_FOR_QR', 'AWAITING_QR',
  'AWAITING_TRANSFER_ID', 'READY_FOR_HANDOFF', 'AWAITING_HUMAN',
  'PENDING_HUMAN', 'IN_PROGRESS', 'COMPLETED', 'SUCCESS', 'FAILED',
  'EXPIRED', 'CANCELLED'
);
CREATE TYPE "BotLanguage" AS ENUM ('FR', 'MG', 'EN');
CREATE TYPE "ConversationStep" AS ENUM (
  'CHOOSE_LANGUAGE', 'ENTER_AMOUNT', 'CONFIRM_QUOTE',
  'WAITING_FOR_QR', 'HANDOFF_TO_AGENT', 'EXPIRED'
);
CREATE TYPE "AdminRole" AS ENUM ('OWNER', 'ADMIN', 'REVIEWER');

CREATE TABLE "Customer" (
  "id" TEXT NOT NULL,
  "fullName" TEXT,
  "messengerPsid" TEXT,
  "phone" TEXT,
  "language" "Language",
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Customer_messengerPsid_key" ON "Customer"("messengerPsid");

CREATE TABLE "ExchangeRate" (
  "id" TEXT NOT NULL,
  "from" TEXT NOT NULL,
  "to" TEXT NOT NULL,
  "rate" DECIMAL(18,6) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FeeRule" (
  "id" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "feeAmountMga" INTEGER NOT NULL,
  "maxAmountMga" INTEGER NOT NULL,
  "minAmountMga" INTEGER NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeeRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Transaction" (
  "id" TEXT NOT NULL,
  "customerId" TEXT,
  "language" "Language",
  "quoteMode" "QuoteMode" NOT NULL,
  "inputAmount" DECIMAL(18,2) NOT NULL,
  "inputCurrency" TEXT NOT NULL,
  "exchangeableMga" DECIMAL(18,2) NOT NULL,
  "feeAmountMga" DECIMAL(18,2) NOT NULL,
  "totalToPayMga" DECIMAL(18,2) NOT NULL,
  "destinationAmountCny" DECIMAL(18,2) NOT NULL,
  "appliedRate" DECIMAL(18,6) NOT NULL,
  "payoutMethod" "PayoutMethod",
  "qrImagePath" TEXT,
  "receiptImagePath" TEXT,
  "transferId" TEXT,
  "status" "TransactionStatus" NOT NULL DEFAULT 'QUOTE_CREATED',
  "failureReason" TEXT,
  "confirmedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "handedOffAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Transaction_customerId_idx" ON "Transaction"("customerId");
ALTER TABLE "Transaction"
  ADD CONSTRAINT "Transaction_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "MessengerSession" (
  "id" TEXT NOT NULL,
  "messengerPsid" TEXT NOT NULL,
  "language" "BotLanguage",
  "step" "ConversationStep" NOT NULL DEFAULT 'CHOOSE_LANGUAGE',
  "amountMga" DECIMAL(18,2),
  "feeAmountMga" DECIMAL(18,2),
  "cnyAmount" DECIMAL(18,2),
  "quoteRate" DECIMAL(18,6),
  "qrImageUrl" TEXT,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MessengerSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MessengerSession_messengerPsid_key" ON "MessengerSession"("messengerPsid");

CREATE TABLE "AdminUser" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" "AdminRole" NOT NULL DEFAULT 'REVIEWER',
  "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

CREATE TABLE "BotReplyTemplate" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "language" "BotLanguage" NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BotReplyTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BotReplyTemplate_key_language_key" ON "BotReplyTemplate"("key", "language");
