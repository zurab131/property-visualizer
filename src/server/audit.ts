import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

export async function recordAudit(entry: {
  organizationId?: string | null;
  userId?: string | null;
  action: string;
  target?: string;
  meta?: Prisma.InputJsonValue;
}) {
  await db.auditLog.create({ data: entry });
}
