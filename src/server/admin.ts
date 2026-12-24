import "server-only";
import { notFound } from "next/navigation";
import { getSession } from "@/server/org-context";

/** Platform administrators: ADMIN_EMAIL, one address or several separated by commas. */
export function isPlatformAdmin(email: string | null | undefined) {
  if (!email) return false;
  const list = (process.env.ADMIN_EMAIL ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

export class AdminAccessError extends Error {
  constructor() {
    super("FORBIDDEN");
  }
}

/** The signed-in platform admin, or a 404 page (the admin area does not reveal itself). */
export async function requireAdminPage() {
  const session = await getSession();
  if (!session || !session.user.emailVerified || !isPlatformAdmin(session.user.email)) notFound();
  return session;
}

/** For server actions and API routes: throws unless the caller is a platform admin. */
export async function requireAdmin() {
  const session = await getSession();
  if (!session || !session.user.emailVerified || !isPlatformAdmin(session.user.email))
    throw new AdminAccessError();
  return session;
}
