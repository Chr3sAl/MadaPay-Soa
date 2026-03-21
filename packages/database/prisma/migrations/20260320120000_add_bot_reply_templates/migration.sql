-- CreateTable
CREATE TABLE "BotReplyTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "language" "BotLanguage" NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotReplyTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BotReplyTemplate_key_language_key" ON "BotReplyTemplate"("key", "language");