import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

export class InsufficientCredits extends Error {
  constructor(
    public readonly needed: number,
    public readonly balance: number,
  ) {
    super("INSUFFICIENT_CREDITS");
  }
}

type Tx = Prisma.TransactionClient;
type EntryType = "grant" | "purchase" | "charge" | "refund" | "expire" | "adjust";

interface EntryInput {
  organizationId: string;
  type: EntryType;
  amount: number;
  idempotencyKey: string;
  jobId?: string;
  paymentId?: string;
  note?: string;
  createdById?: string;
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * Adds one ledger entry and moves the cached balance in the same transaction.
 * Debits only succeed while the balance stays ≥ 0 (a conditional UPDATE, safe under concurrency).
 * A repeated idempotency key is a no-op that returns the entry recorded the first time.
 */
async function applyEntry(tx: Tx, input: EntryInput) {
  const existing = await tx.creditLedgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { entry: existing, applied: false };

  const rows =
    input.amount < 0
      ? await tx.$queryRaw<{ creditBalance: number }[]>`
          UPDATE "organization" SET "creditBalance" = "creditBalance" + ${input.amount}
          WHERE "id" = ${input.organizationId} AND "creditBalance" + ${input.amount} >= 0
          RETURNING "creditBalance"`
      : await tx.$queryRaw<{ creditBalance: number }[]>`
          UPDATE "organization" SET "creditBalance" = "creditBalance" + ${input.amount}
          WHERE "id" = ${input.organizationId}
          RETURNING "creditBalance"`;

  if (rows.length === 0) {
    const org = await tx.organization.findUnique({
      where: { id: input.organizationId },
      select: { creditBalance: true },
    });
    if (!org) throw new Error("Organization not found");
    throw new InsufficientCredits(-input.amount, org.creditBalance);
  }
  const entry = await tx.creditLedgerEntry.create({
    data: { ...input, balanceAfter: rows[0]!.creditBalance },
  });
  return { entry, applied: true };
}

/** Runs applyEntry in its own transaction unless one is given; tolerates a concurrent duplicate key. */
export async function recordEntry(input: EntryInput, tx?: Tx) {
  if (tx) return applyEntry(tx, input);
  try {
    return await db.$transaction((t) => applyEntry(t, input));
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const entry = await db.creditLedgerEntry.findUniqueOrThrow({
      where: { idempotencyKey: input.idempotencyKey },
    });
    return { entry, applied: false };
  }
}

export const credits = {
  async balance(organizationId: string) {
    const org = await db.organization.findUnique({
      where: { id: organizationId },
      select: { creditBalance: true },
    });
    return org?.creditBalance ?? 0;
  },

  grant(organizationId: string, amount: number, idempotencyKey: string, note?: string, createdById?: string) {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("Grant must be a positive integer");
    return recordEntry({ organizationId, type: "grant", amount, idempotencyKey, note, createdById });
  },

  charge(input: { organizationId: string; amount: number; jobId: string; createdById?: string }, tx?: Tx) {
    return recordEntry(
      {
        organizationId: input.organizationId,
        type: "charge",
        amount: -input.amount,
        jobId: input.jobId,
        createdById: input.createdById,
        idempotencyKey: `job:${input.jobId}:charge`,
      },
      tx,
    );
  },

  refund(input: { organizationId: string; amount: number; jobId: string; note?: string }, tx?: Tx) {
    return recordEntry(
      {
        organizationId: input.organizationId,
        type: "refund",
        amount: input.amount,
        jobId: input.jobId,
        note: input.note,
        idempotencyKey: `job:${input.jobId}:refund`,
      },
      tx,
    );
  },

  history(organizationId: string, take = 50) {
    return db.creditLedgerEntry.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        type: true,
        amount: true,
        balanceAfter: true,
        note: true,
        jobId: true,
        createdAt: true,
      },
    });
  },

  /** Cached balance must always equal the sum of the journal. */
  async reconcile(organizationId: string) {
    const [cached, sum] = await Promise.all([
      credits.balance(organizationId),
      db.creditLedgerEntry.aggregate({ where: { organizationId }, _sum: { amount: true } }),
    ]);
    const total = sum._sum.amount ?? 0;
    return { cached, sum: total, ok: cached === total };
  },
};

/** Credits a new workspace starts with (WELCOME_CREDITS, default 30). */
export function welcomeCredits() {
  const value = Number(process.env.WELCOME_CREDITS ?? 30);
  return Number.isInteger(value) && value >= 0 ? value : 30;
}
