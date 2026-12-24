-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "contractUntil" TIMESTAMP(3),
ADD COLUMN     "limits" JSONB;

-- CreateTable
CREATE TABLE "billing_plan" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "monthlyCredits" INTEGER NOT NULL DEFAULT 0,
    "publishedTours" INTEGER NOT NULL,
    "seats" INTEGER NOT NULL,
    "watermark" BOOLEAN NOT NULL DEFAULT false,
    "embed" BOOLEAN NOT NULL DEFAULT true,
    "branding" BOOLEAN NOT NULL DEFAULT false,
    "public" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_pack" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credit_pack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price" (
    "id" TEXT NOT NULL,
    "planId" TEXT,
    "packId" TEXT,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_rule" (
    "id" TEXT NOT NULL,
    "country" TEXT,
    "currency" TEXT,
    "provider" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,

    CONSTRAINT "payment_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "provider" TEXT NOT NULL,
    "externalId" TEXT,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "lastRenewalAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT,
    "kind" TEXT NOT NULL,
    "packId" TEXT,
    "planId" TEXT,
    "invoiceId" TEXT,
    "credits" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "amountUsd" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "credits" INTEGER NOT NULL DEFAULT 0,
    "planKey" TEXT,
    "months" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'open',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "confirmedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_event" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_plan_key_key" ON "billing_plan"("key");

-- CreateIndex
CREATE UNIQUE INDEX "credit_pack_key_key" ON "credit_pack"("key");

-- CreateIndex
CREATE UNIQUE INDEX "price_planId_currency_key" ON "price"("planId", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "price_packId_currency_key" ON "price"("packId", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_organizationId_key" ON "subscription"("organizationId");

-- CreateIndex
CREATE INDEX "payment_organizationId_createdAt_idx" ON "payment"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "payment_status_paidAt_idx" ON "payment"("status", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_externalId_key" ON "payment"("provider", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_number_key" ON "invoice"("number");

-- CreateIndex
CREATE INDEX "invoice_organizationId_createdAt_idx" ON "invoice"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_event_provider_eventId_key" ON "webhook_event"("provider", "eventId");

-- AddForeignKey
ALTER TABLE "price" ADD CONSTRAINT "price_planId_fkey" FOREIGN KEY ("planId") REFERENCES "billing_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price" ADD CONSTRAINT "price_packId_fkey" FOREIGN KEY ("packId") REFERENCES "credit_pack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "billing_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_packId_fkey" FOREIGN KEY ("packId") REFERENCES "credit_pack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice" ADD CONSTRAINT "invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Starting price list. Every value is edited in the admin; these are placeholders until the owner sets real prices.
INSERT INTO "billing_plan" ("id","key","name","monthlyCredits","publishedTours","seats","watermark","embed","branding","public","position","updatedAt") VALUES
  ('plan_trial','trial','{"en":"Trial","ru":"Пробный","ka":"საცდელი"}',0,1,3,true,false,false,false,0,now()),
  ('plan_start','start','{"en":"Start","ru":"Start","ka":"Start"}',200,5,3,false,true,false,true,1,now()),
  ('plan_pro','pro','{"en":"Pro","ru":"Pro","ka":"Pro"}',600,30,10,false,true,true,true,2,now()),
  ('plan_business','business','{"en":"Business","ru":"Business","ka":"Business"}',2000,200,30,false,true,true,true,3,now());

INSERT INTO "credit_pack" ("id","key","credits","position","updatedAt") VALUES
  ('pack_50','pack-50',50,0,now()),
  ('pack_150','pack-150',150,1,now()),
  ('pack_500','pack-500',500,2,now());

INSERT INTO "price" ("id","planId","packId","currency","amount","updatedAt") VALUES
  ('pr_start_usd','plan_start',NULL,'USD',39,now()),('pr_start_eur','plan_start',NULL,'EUR',36,now()),('pr_start_gel','plan_start',NULL,'GEL',105,now()),
  ('pr_pro_usd','plan_pro',NULL,'USD',99,now()),('pr_pro_eur','plan_pro',NULL,'EUR',92,now()),('pr_pro_gel','plan_pro',NULL,'GEL',269,now()),
  ('pr_bus_usd','plan_business',NULL,'USD',249,now()),('pr_bus_eur','plan_business',NULL,'EUR',229,now()),('pr_bus_gel','plan_business',NULL,'GEL',675,now()),
  ('pr_p50_usd',NULL,'pack_50','USD',15,now()),('pr_p50_eur',NULL,'pack_50','EUR',14,now()),('pr_p50_gel',NULL,'pack_50','GEL',40,now()),
  ('pr_p150_usd',NULL,'pack_150','USD',39,now()),('pr_p150_eur',NULL,'pack_150','EUR',36,now()),('pr_p150_gel',NULL,'pack_150','GEL',105,now()),
  ('pr_p500_usd',NULL,'pack_500','USD',119,now()),('pr_p500_eur',NULL,'pack_500','EUR',109,now()),('pr_p500_gel',NULL,'pack_500','GEL',319,now());

-- Georgian cards in lari go to Bank of Georgia; everyone else to Paddle (merchant of record).
INSERT INTO "payment_rule" ("id","country","currency","provider","priority") VALUES
  ('rule_ge_gel','GE','GEL','bog',10),
  ('rule_default',NULL,NULL,'paddle',100);
