"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";

/** Request form: name, phone, comment, consent. A hidden field and a minimum fill time keep bots out. */
export function LeadForm({
  slug,
  locale,
  packageName,
  packageId,
  session,
  snapshot,
}: {
  slug: string;
  locale: string;
  packageName: string | null;
  packageId: string | null;
  session: () => string;
  snapshot: () => string | null;
}) {
  const t = useTranslations("tour.form");
  const opened = useRef(0);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setState("sending");
    setError(null);
    const res = await fetch(`/api/public/tours/${slug}/leads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        phone: form.get("phone"),
        comment: form.get("comment") || undefined,
        consent: form.get("consent") === "on",
        website: form.get("website") || undefined,
        packageId,
        locale,
        session: session() || undefined,
        elapsedMs: opened.current ? Math.round(performance.now() - opened.current) : 0,
        snapshot: snapshot() ?? undefined,
      }),
    }).catch(() => null);
    if (res?.status === 201) {
      setState("sent");
      return;
    }
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : "network";
    setError(
      code === "invalid_phone"
        ? t("errors.phone")
        : code === "too_many"
          ? t("errors.tooMany")
          : t("errors.generic"),
    );
    setState("idle");
  }

  if (state === "sent")
    return (
      <div
        className="rounded-2xl border border-accent/40 bg-surface p-6"
        role="status"
        data-testid="lead-sent"
      >
        <h3 className="font-serif text-2xl font-light">{t("sentTitle")}</h3>
        <p className="mt-2 text-sm text-muted">{t("sentText")}</p>
      </div>
    );

  return (
    <form
      onSubmit={submit}
      onFocus={() => (opened.current ||= performance.now())}
      className="relative flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6"
      data-testid="lead-form"
    >
      <div>
        <h3 className="font-serif text-2xl font-light">{t("title")}</h3>
        {packageName && (
          <p className="mt-1 text-sm text-muted" data-testid="lead-package">
            {t("chosen", { name: packageName })}
          </p>
        )}
      </div>
      <label className="flex flex-col gap-1 text-sm">
        {t("name")}
        <Input name="name" required maxLength={100} autoComplete="name" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("phone")}
        <Input
          name="phone"
          required
          type="tel"
          inputMode="tel"
          maxLength={40}
          autoComplete="tel"
          placeholder="+995 5…"
        />
        <span className="text-xs text-muted">{t("phoneHint")}</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("comment")}
        <textarea
          name="comment"
          rows={3}
          maxLength={1000}
          className="w-full rounded-[3px] border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-foreground/40 focus:ring-2 focus:ring-accent/20"
        />
      </label>
      {/* Honeypot: invisible to people and screen readers, tempting to bots. */}
      <div aria-hidden className="absolute -start-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <label className="flex items-start gap-2 text-xs text-muted">
        <input name="consent" type="checkbox" required className="mt-0.5" />
        <span>
          {t.rich("consent", {
            link: (chunks) => (
              <Link href="/legal/privacy" target="_blank" className="underline underline-offset-2">
                {chunks}
              </Link>
            ),
          })}
        </span>
      </label>
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={state === "sending"} className="self-start">
        {state === "sending" ? t("sending") : t("submit")}
      </Button>
    </form>
  );
}
