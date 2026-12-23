-- CreateTable
CREATE TABLE "floor_plan_version" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "origin" TEXT NOT NULL,
    "sourceAssetId" TEXT,
    "jobId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "floor_plan_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "floor_plan_version_organizationId_idx" ON "floor_plan_version"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "floor_plan_version_unitId_number_key" ON "floor_plan_version"("unitId", "number");

-- AddForeignKey
ALTER TABLE "floor_plan_version" ADD CONSTRAINT "floor_plan_version_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floor_plan_version" ADD CONSTRAINT "floor_plan_version_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Floor plan recognition: one price per plan (price list version 1).
INSERT INTO "operation_pricing" ("id", "operation", "option", "credits", "version", "active") VALUES
  ('price_floorplan_base_v1', 'floorplan', 'base', 2, 1, true);
