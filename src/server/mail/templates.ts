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

type Kind = "verify" | "reset" | "invite" | "invoice";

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

/** "New request from the public tour": contacts, the finish the buyer chose, a link to the cabinet. */
export async function buildLeadMail(input: {
  to: string;
  locale: Locale;
  url: string;
  unit: string;
  name: string;
  phone: string;
  comment: string;
  variant: string;
}): Promise<MailMessage> {
  const t = await getTranslations({ locale: input.locale, namespace: "email" });
  const params = { brand: brand.name, unit: input.unit };
  const rows: [string, string][] = [
    [t("lead.name"), input.name],
    [t("lead.phone"), input.phone],
    ...(input.variant ? ([[t("lead.variant"), input.variant]] as [string, string][]) : []),
    ...(input.comment ? ([[t("lead.comment"), input.comment]] as [string, string][]) : []),
  ];
  const subject = t("lead.subject", params);
  const body = t("lead.body", params);
  const action = t("lead.action");
  const footer = t("footer", params);
  const dir = localeInfo[input.locale].dir;
  return {
    to: input.to,
    subject,
    text: `${body}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${action}: ${input.url}\n\n${footer}`,
    html: `<!doctype html><html lang="${input.locale}" dir="${dir}"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1b1a18">
<p>${escapeHtml(body)}</p>
<table style="border-collapse:collapse">${rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:4px 12px 4px 0;color:#6f6a62">${escapeHtml(k)}</td><td style="padding:4px 0">${escapeHtml(v)}</td></tr>`,
      )
      .join("")}</table>
<p><a href="${escapeHtml(input.url)}" style="display:inline-block;padding:10px 18px;background:${brand.colors.accent};color:${brand.colors.accentForeground};text-decoration:none;border-radius:6px">${escapeHtml(action)}</a></p>
<p style="color:#6f6a62;font-size:13px">${escapeHtml(footer)}</p></body></html>`,
  };
}
