-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "plan" TEXT NOT NULL DEFAULT 'trial';

-- CreateTable
CREATE TABLE "tour" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT NOT NULL,
    "showPrice" BOOLEAN NOT NULL DEFAULT false,
    "price" DECIMAL(14,2),
    "currency" TEXT NOT NULL,
    "contactName" TEXT,
    "contactPhone" TEXT,
    "contactEmail" TEXT,
    "notifyEmail" TEXT,
    "disclaimer" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finish_package" (
    "id" TEXT NOT NULL,
    "tourId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "style" TEXT,
    "furniture" BOOLEAN NOT NULL DEFAULT true,
    "price" DECIMAL(14,2),
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "finish_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tourId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "packageId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "comment" TEXT,
    "variant" JSONB NOT NULL,
    "snapshotKey" TEXT,
    "locale" TEXT NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "ipHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tour_event" (
    "id" TEXT NOT NULL,
    "tourId" TEXT NOT NULL,
    "session" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "packageId" TEXT,
    "value" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tour_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tour_unitId_key" ON "tour"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "tour_slug_key" ON "tour"("slug");

-- CreateIndex
CREATE INDEX "tour_organizationId_idx" ON "tour"("organizationId");

-- CreateIndex
CREATE INDEX "finish_package_tourId_position_idx" ON "finish_package"("tourId", "position");

-- CreateIndex
CREATE INDEX "lead_organizationId_createdAt_idx" ON "lead"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "lead_tourId_createdAt_idx" ON "lead"("tourId", "createdAt");

-- CreateIndex
CREATE INDEX "lead_ipHash_createdAt_idx" ON "lead"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "tour_event_tourId_createdAt_idx" ON "tour_event"("tourId", "createdAt");

-- CreateIndex
CREATE INDEX "tour_event_tourId_session_idx" ON "tour_event"("tourId", "session");

-- AddForeignKey
ALTER TABLE "tour" ADD CONSTRAINT "tour_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tour" ADD CONSTRAINT "tour_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finish_package" ADD CONSTRAINT "finish_package_tourId_fkey" FOREIGN KEY ("tourId") REFERENCES "tour"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead" ADD CONSTRAINT "lead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead" ADD CONSTRAINT "lead_tourId_fkey" FOREIGN KEY ("tourId") REFERENCES "tour"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead" ADD CONSTRAINT "lead_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead" ADD CONSTRAINT "lead_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "finish_package"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tour_event" ADD CONSTRAINT "tour_event_tourId_fkey" FOREIGN KEY ("tourId") REFERENCES "tour"("id") ON DELETE CASCADE ON UPDATE CASCADE;
