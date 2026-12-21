import "server-only";
import { getTranslations } from "next-intl/server";
import { brand } from "@/config/brand";
import { localeInfo, routing, type Locale } from "@/i18n/routing";
import type { MailMessage } from "./types";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function resolveMailLocale(value: unknown): Locale {
  return routing.locales.includes(value as Locale) ? (value as Locale) : routing.defaultLocale;
}

type Kind = "verify" | "reset" | "invite";

/** Builds a localized, minimal transactional email with one call-to-action link. */
export async function buildMail(
  kind: Kind,
  {
    to,
    locale,
    url,
    values = {},
  }: { to: string; locale: Locale; url: string; values?: Record<string, string> },
): Promise<MailMessage> {
  const t = await getTranslations({ locale, namespace: "email" });
  const params = { brand: brand.name, ...values };
  const subject = t(`${kind}.subject`, params);
  const body = t(`${kind}.body`, params);
  const action = t(`${kind}.action`, params);
  const footer = t("footer", params);
  const dir = localeInfo[locale].dir;

  return {
    to,
    subject,
    text: `${body}\n\n${action}: ${url}\n\n${footer}`,
    html: `<!doctype html><html lang="${locale}" dir="${dir}"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1b1a18">
<p>${escapeHtml(body)}</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:${brand.colors.accent};color:${brand.colors.accentForeground};text-decoration:none;border-radius:6px">${escapeHtml(action)}</a></p>
<p style="color:#6f6a62;font-size:13px">${escapeHtml(footer)}</p></body></html>`,
  };
}
