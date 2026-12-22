-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "creditBalance" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "credit_ledger_entry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "jobId" TEXT,
    "paymentId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operation_pricing" (
    "id" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "option" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operation_pricing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_job" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT,
    "operation" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "creditsCharged" INTEGER NOT NULL,
    "pricingVersion" INTEGER NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "estimatedCostUsd" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "providerCostUsd" DECIMAL(10,4),
    "paid" BOOLEAN NOT NULL DEFAULT false,
    "result" JSONB,
    "durationMs" INTEGER,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "generation_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_state" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_state_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "credit_ledger_entry_idempotencyKey_key" ON "credit_ledger_entry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "credit_ledger_entry_organizationId_createdAt_idx" ON "credit_ledger_entry"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "operation_pricing_operation_option_version_key" ON "operation_pricing"("operation", "option", "version");

-- CreateIndex
CREATE INDEX "generation_job_organizationId_createdAt_idx" ON "generation_job"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "generation_job_assetId_createdAt_idx" ON "generation_job"("assetId", "createdAt");

-- CreateIndex
CREATE INDEX "generation_job_status_createdAt_idx" ON "generation_job"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "credit_ledger_entry" ADD CONSTRAINT "credit_ledger_entry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_job" ADD CONSTRAINT "generation_job_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Default price list, version 1 (credits). Renovation: per variant, HD adds to each variant.
INSERT INTO "operation_pricing" ("id", "operation", "option", "credits", "version", "active") VALUES
  ('price_renovation_base_v1', 'renovation', 'base', 3, 1, true),
  ('price_renovation_hd_v1', 'renovation', 'hd', 2, 1, true);
