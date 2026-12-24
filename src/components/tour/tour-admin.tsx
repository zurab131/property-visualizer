"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Card, Field, Input, Select } from "@/components/ui/field";
import { targetStages, type StyleOption, type TargetStage } from "@/config/generation";
import type { TourEntitlements } from "@/config/plans";
import { localeInfo, routing } from "@/i18n/routing";
import type { TourView } from "@/server/tours/service";

type Package = TourView["packages"][number];

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "failed");
  return data;
}

/** Owner's side of the public tour: create, publish, finish packages, contacts, embed code. */
export function TourAdmin({
  unitId,
  tour,
  entitlements,
  styles,
  currencies,
  origin,
  canEdit,
}: {
  unitId: string;
  tour: TourView | null;
  entitlements: TourEntitlements;
  styles: StyleOption[];
  currencies: readonly string[];
  origin: string;
  canEdit: boolean;
}) {
  const t = useTranslations("tourAdmin");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await action();
      setSaved(true);
      router.refresh();
    } catch (e) {
      const code = (e as Error).message;
      const known = ["invalid_phone", "unknown_style", "invalid_input", "not_found", "tour_limit"] as const;
      const hit = known.find((k) => k === code);
      setError(t(hit ? `errors.${hit}` : "errors.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!tour)
    return (
      <Card className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted">{t("intro")}</p>
        {canEdit && (
          <Button
            disabled={busy}
            onClick={() => run(() => send(`/api/units/${unitId}/tour`, "POST"))}
            data-testid="create-tour"
          >
            {t("create")}
          </Button>
        )}
        {error && <Alert>{error}</Alert>}
      </Card>
    );

  const url = `${origin}/${tour.locale}/t/${tour.slug}`;

  function saveSettings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const price = String(f.get("price") ?? "").trim();
    void run(() =>
      send(`/api/tours/${tour!.id}`, "PATCH", {
        locale: f.get("locale"),
        showPrice: f.get("showPrice") === "on",
        price: price ? Number(price.replace(",", ".")) : null,
        currency: f.get("currency"),
        contactName: f.get("contactName"),
        contactPhone: f.get("contactPhone"),
        contactEmail: f.get("contactEmail"),
        notifyEmail: f.get("notifyEmail"),
        disclaimer: f.get("disclaimer"),
      }),
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {error && <Alert>{error}</Alert>}
      {saved && !error && <Alert tone="success">{t("saved")}</Alert>}

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-2xl font-light">{t("publicPage")}</h2>
            <p className="text-sm text-muted" data-testid="tour-status">
              {tour.published ? t("published") : t("draft")}
            </p>
          </div>
          {canEdit && (
            <Button
              variant={tour.published ? "outline" : "primary"}
              disabled={busy}
              data-testid="toggle-publish"
              onClick={() =>
                run(() => send(`/api/tours/${tour.id}`, "PATCH", { published: !tour.published }))
              }
            >
              {tour.published ? t("unpublish") : t("publish")}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            readOnly
            value={url}
            className="max-w-xl flex-1"
            aria-label={t("link")}
            data-testid="tour-url"
          />
          <Button variant="outline" onClick={() => void navigator.clipboard.writeText(url)}>
            {t("copy")}
          </Button>
          <a href={url} target="_blank" rel="noopener" className="text-sm underline underline-offset-4">
            {t("open")}
          </a>
        </div>
        {!tour.published && <p className="text-xs text-muted">{t("draftHint")}</p>}
      </Card>

      <Card className="flex flex-col gap-4">
        <div>
          <h2 className="font-serif text-2xl font-light">{t("packages.title")}</h2>
          <p className="text-sm text-muted">{t("packages.hint")}</p>
        </div>
        <ul className="flex flex-col gap-3" data-testid="packages">
          {tour.packages.map((p, i) => (
            <PackageRow
              key={`${p.id}-${p.name}-${p.stage}-${p.style}-${p.furniture}-${p.price}`}
              pkg={p}
              styles={styles}
              currency={tour.currency}
              canEdit={canEdit}
              busy={busy}
              first={i === 0}
              last={i === tour.packages.length - 1}
              onSave={(body) => run(() => send(`/api/tours/${tour.id}/packages/${p.id}`, "PATCH", body))}
              onDelete={() => run(() => send(`/api/tours/${tour.id}/packages/${p.id}`, "DELETE"))}
              onMove={(delta) => {
                const ids = tour.packages.map((x) => x.id);
                const j = i + delta;
                [ids[i], ids[j]] = [ids[j]!, ids[i]!];
                void run(() => send(`/api/tours/${tour.id}/packages`, "PUT", ids));
              }}
            />
          ))}
        </ul>
        {canEdit && (
          <PackageRow
            key={`new-${tour.packages.length}`}
            styles={styles}
            currency={tour.currency}
            canEdit
            busy={busy}
            onSave={(body) => run(() => send(`/api/tours/${tour.id}/packages`, "POST", body))}
          />
        )}
      </Card>

      <Card>
        <form onSubmit={saveSettings} className="flex flex-col gap-4" data-testid="tour-settings">
          <h2 className="font-serif text-2xl font-light">{t("settings")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("fields.locale")} hint={t("fields.localeHint")}>
              <Select name="locale" defaultValue={tour.locale} disabled={!canEdit}>
                {routing.locales.map((l) => (
                  <option key={l} value={l}>
                    {localeInfo[l].name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("fields.price")}>
              <div className="flex gap-2">
                <Input name="price" inputMode="decimal" defaultValue={tour.price ?? ""} disabled={!canEdit} />
                <Select name="currency" defaultValue={tour.currency} disabled={!canEdit} className="w-28">
                  {currencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </div>
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="showPrice" defaultChecked={tour.showPrice} disabled={!canEdit} />
              {t("fields.showPrice")}
            </label>
            <Field label={t("fields.contactName")}>
              <Input
                name="contactName"
                defaultValue={tour.contactName ?? ""}
                maxLength={100}
                disabled={!canEdit}
              />
            </Field>
            <Field label={t("fields.contactPhone")}>
              <Input
                name="contactPhone"
                type="tel"
                defaultValue={tour.contactPhone ?? ""}
                maxLength={40}
                disabled={!canEdit}
              />
            </Field>
            <Field label={t("fields.contactEmail")}>
              <Input
                name="contactEmail"
                type="email"
                defaultValue={tour.contactEmail ?? ""}
                disabled={!canEdit}
              />
            </Field>
            <Field label={t("fields.notifyEmail")} hint={t("fields.notifyHint")}>
              <Input
                name="notifyEmail"
                type="email"
                defaultValue={tour.notifyEmail ?? ""}
                disabled={!canEdit}
              />
            </Field>
            <Field label={t("fields.disclaimer")} hint={t("fields.disclaimerHint")}>
              <textarea
                name="disclaimer"
                rows={2}
                maxLength={500}
                defaultValue={tour.disclaimer ?? ""}
                disabled={!canEdit}
                className="w-full rounded-[3px] border border-border bg-surface px-3 py-2 text-sm"
              />
            </Field>
          </div>
          {canEdit && (
            <Button type="submit" disabled={busy} className="self-start" data-testid="save-settings">
              {t("save")}
            </Button>
          )}
        </form>
      </Card>

      <EmbedCode url={url} entitlements={entitlements} />
    </div>
  );
}

function PackageRow({
  pkg,
  styles,
  currency,
  canEdit,
  busy,
  first,
  last,
  onSave,
  onDelete,
  onMove,
}: {
  pkg?: Package;
  styles: StyleOption[];
  currency: string;
  canEdit: boolean;
  busy: boolean;
  first?: boolean;
  last?: boolean;
  onSave: (body: unknown) => void;
  onDelete?: () => void;
  onMove?: (delta: -1 | 1) => void;
}) {
  const t = useTranslations("tourAdmin.packages");
  const tStage = useTranslations("generation.stages");
  const [stage, setStage] = useState<TargetStage>((pkg?.stage as TargetStage) ?? "finished");

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const price = String(f.get("price") ?? "").trim();
    onSave({
      name: f.get("name"),
      stage,
      style: stage === "finished" ? f.get("style") : null,
      furniture: f.get("furniture") === "on",
      price: price ? Number(price.replace(",", ".")) : null,
    });
  }

  return (
    <li className="list-none">
      <form
        onSubmit={submit}
        className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-3"
        data-testid={pkg ? "package-row" : "package-new"}
      >
        <Field label={t("name")}>
          <Input
            name="name"
            required
            maxLength={60}
            defaultValue={pkg?.name ?? ""}
            disabled={!canEdit}
            className="w-48"
          />
        </Field>
        <Field label={t("stage")}>
          <Select
            value={stage}
            onChange={(e) => setStage(e.target.value as TargetStage)}
            disabled={!canEdit}
            name="stage"
          >
            {targetStages.map((s) => (
              <option key={s} value={s}>
                {tStage(s)}
              </option>
            ))}
          </Select>
        </Field>
        {stage === "finished" && (
          <>
            <Field label={t("style")}>
              <Select name="style" defaultValue={pkg?.style ?? styles[0]?.key} disabled={!canEdit}>
                {styles.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="furniture"
                defaultChecked={pkg?.furniture ?? true}
                disabled={!canEdit}
              />
              {t("furniture")}
            </label>
          </>
        )}
        <Field label={t("price", { currency })}>
          <Input
            name="price"
            inputMode="decimal"
            defaultValue={pkg?.price ?? ""}
            disabled={!canEdit}
            className="w-32"
          />
        </Field>
        {canEdit && (
          <div className="flex gap-1">
            <Button type="submit" size="sm" disabled={busy}>
              {pkg ? t("save") : t("add")}
            </Button>
            {pkg && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy || first}
                  onClick={() => onMove?.(-1)}
                  aria-label={t("up")}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy || last}
                  onClick={() => onMove?.(1)}
                  aria-label={t("down")}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-red-700"
                  disabled={busy}
                  onClick={onDelete}
                >
                  {t("delete")}
                </Button>
              </>
            )}
          </div>
        )}
      </form>
    </li>
  );
}

function EmbedCode({ url, entitlements }: { url: string; entitlements: TourEntitlements }) {
  const t = useTranslations("tourAdmin.embed");
  const [width, setWidth] = useState("100%");
  const [height, setHeight] = useState("720");
  const size = (v: string) => (/^\d+$/.test(v.trim()) ? `${v.trim()}px` : v.trim() || "100%");
  const code = `<iframe src="${url}?embed=1" style="width:${size(width)};height:${size(height)};border:0" allow="fullscreen" loading="lazy" title="3D"></iframe>`;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-serif text-2xl font-light">{t("title")}</h2>
      {entitlements.embed ? (
        <>
          <div className="flex flex-wrap gap-3">
            <Field label={t("width")}>
              <Input value={width} onChange={(e) => setWidth(e.target.value)} className="w-32" />
            </Field>
            <Field label={t("height")}>
              <Input value={height} onChange={(e) => setHeight(e.target.value)} className="w-32" />
            </Field>
          </div>
          <textarea
            readOnly
            value={code}
            rows={3}
            className="w-full rounded-[3px] border border-border bg-background p-2 font-mono text-xs"
            data-testid="embed-code"
          />
          <Button
            variant="outline"
            className="self-start"
            onClick={() => void navigator.clipboard.writeText(code)}
          >
            {t("copy")}
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted" data-testid="embed-locked">
          {t("locked")}
        </p>
      )}
    </Card>
  );
}
