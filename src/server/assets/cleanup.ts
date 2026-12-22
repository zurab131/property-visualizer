import "server-only";
import { db } from "@/server/db";
import { getStorage } from "@/server/storage";

/** Removes uploads that were registered but never finished (closed tab, lost connection). */
export async function cleanupAbandonedUploads(olderThanHours = 24) {
  const cutoff = new Date(Date.now() - olderThanHours * 3600_000);
  const stale = await db.asset.findMany({
    where: { status: { in: ["pending_upload", "rejected"] }, createdAt: { lt: cutoff } },
    select: { id: true, storageKey: true },
    take: 1000,
  });
  if (stale.length === 0) return 0;
  await getStorage().delete(stale.map((a) => a.storageKey));
  const { count } = await db.asset.deleteMany({ where: { id: { in: stale.map((a) => a.id) } } });
  return count;
}
