import "server-only";
import type { PriceRow } from "@/config/generation";
import { db } from "@/server/db";

/** Active price rows of an operation, newest version only. */
export async function priceRows(operation: string): Promise<PriceRow[]> {
  const rows = await db.operationPricing.findMany({
    where: { operation, active: true },
    orderBy: { version: "desc" },
    select: { option: true, credits: true, version: true },
  });
  const latest = rows[0]?.version;
  return rows.filter((r) => r.version === latest);
}
