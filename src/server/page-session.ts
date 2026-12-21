import "server-only";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { getSession } from "@/server/org-context";

/** Session for a protected page; unauthenticated visitors go to sign-in and come back afterwards. */
export async function requirePageSession(locale: Locale, path: string) {
  const session = await getSession();
  if (!session) redirect(`/${locale}/sign-in?next=${encodeURIComponent(`/${locale}${path}`)}`);
  return session;
}
