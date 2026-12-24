import "server-only";
import { z } from "zod";
import { db } from "@/server/db";

/**
 * Platform settings an admin edits (SystemState rows), with env values as defaults.
 * - ai_daily_limit_usd: paid AI spend per UTC day (AI_DAILY_LIMIT_USD, default 5)
 * - fx_usd: USD value of one unit of each currency, to show revenue and margin in one currency
 */
const FX_DEFAULT: Record<string, number> = { USD: 1, EUR: 1.08, GEL: 0.37, PLN: 0.25, AED: 0.27, RUB: 0.011 };

async function read(key: string) {
  return (await db.systemState.findUnique({ where: { key } }))?.value ?? null;
}

async function write(key: string, value: string) {
  await db.systemState.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export async function aiDailyLimitUsd() {
  const raw = await read("ai_daily_limit_usd");
  const stored = Number(raw);
  if (raw !== null && Number.isFinite(stored) && stored >= 0) return stored;
  const env = Number(process.env.AI_DAILY_LIMIT_USD ?? 5);
  return Number.isFinite(env) && env >= 0 ? env : 5;
}

export async function setAiDailyLimitUsd(value: number) {
  await write("ai_daily_limit_usd", String(z.number().min(0).max(10_000).parse(value)));
}

const fxSchema = z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(1000));

export async function fxRates(): Promise<Record<string, number>> {
  try {
    return { ...FX_DEFAULT, ...fxSchema.parse(JSON.parse((await read("fx_usd")) ?? "{}")) };
  } catch {
    return FX_DEFAULT;
  }
}

export async function setFxRates(rates: Record<string, number>) {
  await write("fx_usd", JSON.stringify(fxSchema.parse(rates)));
}

export async function toUsd(amount: number, currency: string) {
  const rate = (await fxRates())[currency];
  return rate ? Math.round(amount * rate * 100) / 100 : 0;
}
