import "server-only";
import { db } from "@/server/db";
import type { MailMessage, MailProvider } from "./types";

/** Stores mail in the database instead of sending it (development, tests, staging without a domain). */
const outboxProvider: MailProvider = {
  id: "outbox",
  async send(message) {
    await db.devMail.create({ data: message });
  },
};

const resendProvider: MailProvider = {
  id: "resend",
  async send(message) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.MAIL_FROM;
    if (!apiKey || !from)
      throw new Error("RESEND_API_KEY and MAIL_FROM are required for MAIL_PROVIDER=resend");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, ...message, to: [message.to] }),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}`);
  },
};

const providers: Record<string, MailProvider> = { outbox: outboxProvider, resend: resendProvider };

export function getMailProvider(): MailProvider {
  const id = process.env.MAIL_PROVIDER ?? "outbox";
  const provider = providers[id];
  if (!provider) throw new Error(`Unknown MAIL_PROVIDER: ${id}`);
  return provider;
}

export function sendMail(message: MailMessage) {
  return getMailProvider().send(message);
}

/** The outbox may be read over HTTP only outside production, or on staging when explicitly allowed. */
export function isOutboxReadable() {
  return (
    process.env.MAIL_PROVIDER === "outbox" &&
    (process.env.NODE_ENV !== "production" || process.env.ALLOW_MAIL_OUTBOX_VIEW === "1")
  );
}
