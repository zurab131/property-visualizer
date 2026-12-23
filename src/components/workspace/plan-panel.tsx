"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

interface PlanJob {
  id: string;
  operation: string;
  status: string;
  error: string | null;
}

const failures = ["plan_not_recognized", "provider_unavailable", "source_missing"] as const;

/** For a floor plan file: recognize it into an editable plan (paid in credits) or open the editor. */
export function PlanPanel({
  unitId,
  assetId,
  price,
  initialBalance,
  canEdit,
  hasPlan,
}: {
  unitId: string;
  assetId: string;
  price: number;
  initialBalance: number;
  canEdit: boolean;
  hasPlan: boolean;
}) {
  const t = useTranslations("floorplan");
  const router = useRouter();
  const [jobs, setJobs] = useState<PlanJob[]>([]);
  const [balance, setBalance] = useState(initialBalance);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const job = jobs.find((j) => j.operation === "floorplan");
  const running = job && ["queued", "processing", "paused"].includes(job.status);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const res = await fetch(`/api/assets/${assetId}/jobs`, { cache: "no-store" });
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as { jobs: PlanJob[]; balance: number };
      if (cancelled) return;
      setJobs(data.jobs);
      setBalance(data.balance);
      const pending = data.jobs.find((j) => j.operation === "floorplan");
      if (pending && ["queued", "processing", "paused"].includes(pending.status))
        timer = setTimeout(load, 1200);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [assetId, tick]);

  async function recognize() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/floorplans/recognize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(
        body.error === "insufficient_credits" ? t("errors.insufficient_credits") : t("errors.generic"),
      );
      return;
    }
    setTick((n) => n + 1);
    // The header balance is rendered on the server.
    router.refresh();
  }

  const failure = job?.status === "failed" ? (failures.find((f) => f === job.error) ?? "generic") : null;
  const recognized = job?.status === "done" || hasPlan;

  return (
    <section
      className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5"
      data-testid="plan-panel"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-2xl font-light">{t("title")}</h2>
        <span className="text-xs text-muted">{t("balance", { credits: balance })}</span>
      </div>
      <p className="text-sm text-muted">{t("intro")}</p>
      {running && (
        <p className="text-sm" role="status">
          {t("recognizing")}
        </p>
      )}
      {failure && (
        <p className="text-sm text-red-700" role="alert">
          {t(`failure.${failure}`)}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <Button
            onClick={recognize}
            disabled={busy || Boolean(running) || balance < price}
            data-testid="recognize"
          >
            {recognized ? t("recognizeAgain", { credits: price }) : t("recognize", { credits: price })}
          </Button>
        )}
        <Link
          href={`/app/units/${unitId}/plan`}
          className={buttonVariants({ variant: recognized ? "accent" : "outline" })}
          data-testid="open-editor"
        >
          {recognized ? t("openEditor") : canEdit ? t("drawManually") : t("openEditor")}
        </Link>
      </div>
    </section>
  );
}
