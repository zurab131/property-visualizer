/**
 * Platform admin: give credits to a workspace (until payments arrive in sprint 8).
 *   pnpm credits:grant <organization id or slug> <amount> "<note>"
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { credits } from "@/server/credits";
import { db } from "@/server/db";

async function main() {
  const [target, amountText, note = "manual grant"] = process.argv.slice(2);
  const amount = Number(amountText);
  if (!target || !Number.isInteger(amount) || amount <= 0) {
    console.error('Usage: pnpm credits:grant <organization id or slug> <amount> "<note>"');
    process.exit(1);
  }
  const org = await db.organization.findFirst({ where: { OR: [{ id: target }, { slug: target }] } });
  if (!org) {
    console.error(`No organization "${target}"`);
    process.exit(1);
  }
  const { entry } = await credits.grant(org.id, amount, `admin:${randomUUID()}`, note);
  console.log(`${org.name}: +${amount} credits, balance ${entry.balanceAfter}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
