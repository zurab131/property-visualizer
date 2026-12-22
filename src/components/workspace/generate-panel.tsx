"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  MAX_VARIANTS,
  renovationPrice,
  styles,
  targetStages,
  type PriceRow,
  type Style,
  type TargetStage,
} from "@/config/generation";
import { cn } from "@/lib/utils";

export interface JobView {
  id: string;
  status: string;
  error: string | null;
  creditsCharged: number;
  images: number;
  params: { variants?: number; style?: string; stage?: string };
  createdAt: string;
}

const active = (status: string) => status === "queued" || status === "processing" || status === "paused";
const errorCodes = ["insufficient_credits", "not_ready"] as const;
const jobStatuses = ["queued", "paused", "processing", "done", "failed"] as const;

/** Order design variants for the selected photo: settings, live price, and the results. */
export function GeneratePanel({
  assetId,
  prices,
  initialBalance,
  canEdit,
  previewUrl,
  onPreview,
}: {
  assetId: string;
  prices: PriceRow[];
  initialBalance: number;
  canEdit: boolean;
  previewUrl: string | null;
  onPreview: (url: string | null) => void;
}) {
  const t = useTranslations("generation");
  const router = useRouter();
  const [stage, setStage] = useState<TargetStage>("finished");
  const [style, setStyle] = useState<Style>("scandinavian");
  const [variants, setVariants] = useState(2);
  const [hd, setHd] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [balance, setBalance] = useState(initialBalance);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const price = renovationPrice(prices, { variants, hd }).credits;

  const load = useCallback(async () => {
    const res = await fetch(`/api/assets/${assetId}/jobs`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { jobs: JobView[]; balance: number };
    setJobs(data.jobs);
    setBalance(data.balance);
    return data.jobs;
  }, [assetId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/assets/${assetId}/jobs`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { jobs: JobView[]; balance: number } | null) => {
        if (cancelled || !data) return;
        setJobs(data.jobs);
        setBalance(data.balance);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [assetId]);

  const running = jobs.some((job) => active(job.status));
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const latest = await load();
      // A refund changes the balance in the header too.
      if (latest && !latest.some((job) => active(job.status))) router.refresh();
    }, 1500);
    return () => clearInterval(timer);
  }, [running, load, router]);

  async function run() {
    setSubmitting(true);
    setError(null);
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId, variants, hd, stage, style, prompt: prompt.trim() || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setSubmitting(false);
    if (!res.ok) {
      if (typeof data.balance === "number") setBalance(data.balance);
      const code = errorCodes.find((c) => c === data.error) ?? "generic";
      return setError(t(`errors.${code}`));
    }
    setBalance(data.balance);
    await load();
    router.refresh();
  }

  const images = jobs.flatMap((job) =>
    job.status === "done"
      ? Array.from({ length: job.images }, (_, i) => ({ job, url: `/api/jobs/${job.id}/images/${i + 1}` }))
      : [],
  );

  return (
    <section
      className="flex flex-col gap-4 rounded-[2px] border border-border bg-surface p-5"
      data-testid="generate-panel"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-medium">{t("title")}</h2>
        <span className="text-xs text-faint">{t("mockNote")}</span>
      </div>

      {canEdit && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("stage")}>
            <Select value={stage} onChange={(e) => setStage(e.target.value as TargetStage)}>
              {targetStages.map((key) => (
                <option key={key} value={key}>
                  {t(`stages.${key}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("style")}>
            <Select value={style} onChange={(e) => setStyle(e.target.value as Style)}>
              {styles.map((key) => (
                <option key={key} value={key}>
                  {t(`styles.${key}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("variants")}>
            <Select value={variants} onChange={(e) => setVariants(Number(e.target.value))}>
              {Array.from({ length: MAX_VARIANTS }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 self-end pb-2.5 text-sm">
            <input
              type="checkbox"
              checked={hd}
              onChange={(e) => setHd(e.target.checked)}
              className="size-4 accent-[var(--accent)]"
            />
            {t("hd")}
          </label>
          <div className="sm:col-span-2">
            <Field label={t("prompt")}>
              <Input
                value={prompt}
                maxLength={500}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t("promptPlaceholder")}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="button" variant="accent" onClick={run} disabled={submitting || price > balance}>
              {t("run", { count: price })}
            </Button>
            {price > balance && <span className="text-sm text-muted">{t("notEnough", { balance })}</span>}
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-800 sm:col-span-2">
              {error}
            </p>
          )}
        </div>
      )}

      {jobs.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" data-testid="job-list">
          {jobs.map((job) => {
            const status = jobStatuses.find((s) => s === job.status) ?? "queued";
            return (
              <li key={job.id} className="flex justify-between gap-3" data-status={job.status}>
                <span className="text-muted">
                  {job.params.style && styles.includes(job.params.style as Style)
                    ? t(`styles.${job.params.style as Style}`)
                    : ""}
                  {" · "}
                  {job.params.variants} × · {job.creditsCharged} cr.
                </span>
                <span
                  className={cn(status === "failed" && "text-red-800", status === "done" && "text-accent")}
                >
                  {t(`status.${status}`)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {images.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="caps text-xs text-faint">{t("history")}</h3>
            {previewUrl && (
              <button
                type="button"
                className="text-xs underline underline-offset-4"
                onClick={() => onPreview(null)}
              >
                {t("original")}
              </button>
            )}
          </div>
          <ul className="grid grid-cols-4 gap-2" data-testid="result-grid">
            {images.map(({ url }) => (
              <li key={url}>
                <button
                  type="button"
                  onClick={() => onPreview(url)}
                  aria-pressed={previewUrl === url}
                  className={cn(
                    "block aspect-[4/3] w-full overflow-hidden rounded-[2px] bg-paper-deep",
                    previewUrl === url && "outline-2 outline-offset-2 outline-accent outline-solid",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- private, signed result */}
                  <img src={url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
