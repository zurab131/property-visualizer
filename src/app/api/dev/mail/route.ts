import { connection, type NextRequest } from "next/server";
import { db } from "@/server/db";
import { isOutboxReadable } from "@/server/mail";

/** Read captured mail (tests, staging without a mail domain). Disabled in production. */
export async function GET(request: NextRequest) {
  await connection();
  if (!isOutboxReadable()) return new Response("Not found", { status: 404 });
  const to = request.nextUrl.searchParams.get("to");
  if (!to) return Response.json({ error: "to is required" }, { status: 400 });
  const mails = await db.devMail.findMany({ where: { to }, orderBy: { createdAt: "desc" }, take: 10 });
  return Response.json(mails, { headers: { "Cache-Control": "no-store" } });
}
