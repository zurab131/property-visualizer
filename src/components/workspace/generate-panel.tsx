"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  MAX_VARIANTS,
  photoIssues,
  renovationPrice,
  targetStages,
  type PhotoIssue,
  type PriceRow,
  type StyleOption,
  type TargetStage,
} from "@/config/generation";
import { cn } from "@/lib/utils";

export interface JobView {
  id: string;
  status: string;
  error: string | null;
  creditsCharged: number;
  images: number;
  params: { variants?: number; style?: string; stage?: string; furniture?: boolean };
  createdAt: string;
}

type Analysis = { issues?: string[]; roomType?: string } | null;
type JobsResponse = { jobs: JobView[]; balance: number; analysis: Analysis };

const active = (status: string) => status === "queued" || status === "processing" || status === "paused";
const errorCodes = ["insufficient_credits", "not_ready", "unknown_style"] as const;
const jobStatuses = ["queued", "paused", "processing", "done", "failed"] as const;
const failureReasons = ["geometry_mismatch", "provider_unavailable"] as const;
const WIZARD_KEY = "kari.renovation.wizard.done";

/** Order design variants for the selected photo: settings, live price, results and hints. */
export function GeneratePanel({
  assetId,
  prices,
  styles,
  initialBalance,
  canEdit,
  simulated,
  previewUrl,
  onPreview,
}: {
  assetId: string;
  prices: PriceRow[];
  styles: StyleOption[];
  initialBalance: number;
  canEdit: boolean;
  /** Results come from the free stand-in, not a real model */
  simulated: boolean;
  previewUrl: string | null;
  onPreview: (url: string | null) => void;
}) {
  const t = useTranslations("generation");
  const router = useRouter();
  const [stage, setStage] = useState<TargetStage>("finished");
  const [style, setStyle] = useState(styles[0]?.key ?? "");
  const [variants, setVariants] = useState(2);
  const [hd, setHd] = useState(false);
  const [furniture, setFurniture] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [analysis, setAnalysis] = useState<Analysis>(null);
  const [loaded, setLoaded] = useState(false);
  const [balance, setBalance] = useState(initialBalance);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [wizardDone, setWizardDone] = useState(true);

  const finished = stage === "finished";
  const price = renovationPrice(prices, { variants, hd, furniture: finished && furniture }).credits;

  const apply = useCallback((data: JobsResponse) => {
    setJobs(data.jobs);
    setBalance(data.balance);
    setAnalysis(data.analysis);
    setLoaded(true);
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(`/api/assets/${assetId}/jobs`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as JobsResponse;
    apply(data);
    return data;
  }, [assetId, apply]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/assets/${assetId}/jobs`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: JobsResponse | null) => {
        if (!cancelled && data) apply(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [assetId, apply]);

  useEffect(() => {
    // Read after mount: localStorage is not available while rendering on the server.
    const done = window.localStorage.getItem(WIZARD_KEY) === "1";
    if (!done) queueMicrotask(() => setWizardDone(false));
  }, []);

  // Poll while jobs run, and for a short while until the photo analysis arrives.
  const running = jobs.some((job) => active(job.status));
  const [analysisPolls, setAnalysisPolls] = useState(0);
  const waitingForAnalysis = loaded && analysis === null && analysisPolls < 8;
  useEffect(() => {
    if (!running && !waitingForAnalysis) return;
    const timer = setInterval(async () => {
      const latest = await load();
      setAnalysisPolls((n) => n + 1);
      // A refund changes the balance in the header too.
      if (running && latest && !latest.jobs.some((job) => active(job.status))) router.refresh();
    }, 1500);
    return () => clearInterval(timer);
  }, [running, waitingForAnalysis, load, router]);

  function dismissWizard() {
    window.localStorage.setItem(WIZARD_KEY, "1");
    setWizardDone(true);
  }

  async function run() {
    setSubmitting(true);
    setError(null);
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assetId,
        variants,
        hd,
        stage,
        style: finished ? style : undefined,
        furniture: finished && furniture,
        prompt: finished && prompt.trim() ? prompt.trim() : undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSubmitting(false);
    if (!res.ok) {
      if (typeof data.balance === "number") setBalance(data.balance);
      const code = errorCodes.find((c) => c === data.error) ?? "generic";
      return setError(t(`errors.${code}`));
    }
    setBalance(data.balance);
    dismissWizard();
    await load();
    router.refresh();
  }

  const issues = (analysis?.issues ?? []).filter((i): i is PhotoIssue =>
    photoIssues.includes(i as PhotoIssue),
  );
  const styleName = (key?: string) => styles.find((s) => s.key === key)?.name ?? "";
  const stageName = (key?: string) => {
    const found = targetStages.find((s) => s === key);
    return found ? t(`stages.${found}`) : "";
  };
  const images = jobs.flatMap((job) =>
    job.status === "done"
      ? Array.from({ length: job.images }, (_, i) => ({
          job,
          n: i + 1,
          url: `/api/jobs/${job.id}/images/${i + 1}`,
        }))
      : [],
  );

  return (
    <section
      className="flex flex-col gap-5 rounded-[2px] border border-border bg-surface p-5"
      data-testid="generate-panel"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-medium">{t("title")}</h2>
        {simulated && <span className="text-xs text-faint">{t("mockNote")}</span>}
      </div>

      {!wizardDone && canEdit && (
        <div className="rounded-[2px] border border-line bg-paper-deep p-4 text-sm" data-testid="wizard">
          <p className="mb-2 font-medium">{t("wizard.title")}</p>
          <ol className="list-decimal space-y-1 ps-5 text-muted">
            <li>{t("wizard.step1")}</li>
            <li>{t("wizard.step2")}</li>
            <li>{t("wizard.step3")}</li>
          </ol>
          <button type="button" onClick={dismissWizard} className="mt-3 text-xs underline underline-offset-4">
            {t("wizard.dismiss")}
          </button>
        </div>
      )}

      {issues.length > 0 && (
        <div
          role="status"
          className="rounded-[2px] border border-sand bg-paper-deep p-3 text-sm"
          data-testid="photo-issues"
        >
          <p className="font-medium">{t("issues.title")}</p>
          <ul className="mt-1 list-disc ps-5 text-muted">
            {issues.map((issue) => (
              <li key={issue}>{t(`issues.${issue}`)}</li>
            ))}
          </ul>
        </div>
      )}

      {canEdit && (
        <div className="flex flex-col gap-4">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t("stage")}</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup">
              {targetStages.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={stage === key}
                  onClick={() => setStage(key)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-sm",
                    stage === key
                      ? "border-foreground bg-foreground text-background"
                      : "border-border hover:border-sand-ink",
                  )}
                >
                  {t(`stages.${key}`)}
                </button>
              ))}
            </div>
          </fieldset>

          {finished && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t("style")}</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" data-testid="styles">
                {styles.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={style === option.key}
                    onClick={() => setStyle(option.key)}
                    className={cn(
                      "flex flex-col gap-2 rounded-[2px] border p-2 text-start text-sm",
                      style === option.key
                        ? "border-accent outline-1 outline-accent outline-solid"
                        : "border-border hover:border-sand-ink",
                    )}
                  >
                    <span className="flex h-6 overflow-hidden rounded-[2px]" aria-hidden>
                      {option.swatches.map((color) => (
                        <span key={color} className="flex-1" style={{ background: color }} />
                      ))}
                    </span>
                    {option.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("variants")}>
              <Select value={variants} onChange={(e) => setVariants(Number(e.target.value))}>
                {Array.from({ length: MAX_VARIANTS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
            {finished && (
              <label className="flex items-center gap-2 self-end pb-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={furniture}
                  onChange={(e) => setFurniture(e.target.checked)}
                  className="size-4 accent-[var(--accent)]"
                />
                {t("furniture")}
              </label>
            )}
            <label className="flex items-center gap-2 self-end pb-2.5 text-sm">
              <input
                type="checkbox"
                checked={hd}
                onChange={(e) => setHd(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              {t("hd")}
            </label>
          </div>

          {finished && (
            <Field label={t("prompt")}>
              <Input
                value={prompt}
                maxLength={500}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t("promptPlaceholder")}
              />
            </Field>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="accent" onClick={run} disabled={submitting || price > balance}>
              {t("run", { count: price })}
            </Button>
            <span className="text-sm text-muted">
              {price > balance
                ? t("notEnough", { balance })
                : t("balanceAfter", { balance: balance - price })}
            </span>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          )}
        </div>
      )}

      {jobs.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" data-testid="job-list">
          {jobs.map((job) => {
            const status = jobStatuses.find((s) => s === job.status) ?? "queued";
            const reason = failureReasons.find((r) => r === job.error);
            return (
              <li key={job.id} className="flex justify-between gap-3" data-status={job.status}>
                <span className="text-muted">
                  {[
                    styleName(job.params.style) || stageName(job.params.stage),
                    `${job.params.variants} ×`,
                    `${job.creditsCharged} cr.`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span
                  className={cn(status === "failed" && "text-red-800", status === "done" && "text-accent")}
                >
                  {t(`status.${status}`)}
                  {status === "failed" && reason && ` · ${t(`failure.${reason}`)}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {images.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="caps text-xs text-faint">{t("history")}</h3>
            {previewUrl && (
              <div className="flex items-center gap-4 text-xs">
                <a
                  href={`${previewUrl}?download=1`}
                  className="underline underline-offset-4"
                  data-testid="download"
                >
                  {t("download")}
                </a>
                <button
                  type="button"
                  className="underline underline-offset-4"
                  onClick={() => onPreview(null)}
                >
                  {t("original")}
                </button>
              </div>
            )}
          </div>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-testid="result-grid">
            {images.map(({ url, job, n }) => (
              <li key={url}>
                <button
                  type="button"
                  onClick={() => onPreview(url)}
                  aria-pressed={previewUrl === url}
                  aria-label={`${styleName(job.params.style) || stageName(job.params.stage)} ${n}`}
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
