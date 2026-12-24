"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CompareView } from "@/components/workspace/compare-view";

interface Job {
  id: string;
  operation: string;
  status: string;
  images: number;
}

/** The real photo taken at a camera point, with its latest virtual renovation as before / after. */
export function PhotoOverlay({
  assetId,
  name,
  source,
  onClose,
}: {
  assetId: string;
  name: string;
  /** Known images (public tour); without it the latest renovation is fetched from the cabinet API */
  source?: { before: string; after: string | null };
  onClose: () => void;
}) {
  const t = useTranslations("viewer");
  const [fetched, setAfter] = useState<string | null | undefined>(undefined);
  const after = source ? source.after : fetched;

  useEffect(() => {
    if (source) return;
    let cancelled = false;
    void fetch(`/api/assets/${assetId}/jobs`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ jobs: Job[] }>) : { jobs: [] }))
      .then(({ jobs }) => {
        if (cancelled) return;
        const done = jobs.find((j) => j.operation === "renovation" && j.status === "done" && j.images > 0);
        setAfter(done ? `/api/jobs/${done.id}/images/1` : null);
      });
    return () => {
      cancelled = true;
    };
  }, [assetId, source]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const before = source?.before ?? `/api/assets/${assetId}/file?variant=display`;
  return (
    <div
      className="absolute inset-0 z-20 flex flex-col bg-[#1f1d1a]/95 text-[#f4f1ea]"
      role="dialog"
      aria-label={name}
      data-testid="photo-overlay"
    >
      <div className="flex items-center justify-between gap-3 p-3">
        <span className="truncate text-sm">
          {name}
          {after === null && <span className="ms-2 text-xs opacity-60">{t("noRenovation")}</span>}
        </span>
        <Button size="sm" variant="outline" className="text-foreground" onClick={onClose} autoFocus>
          {t("close")}
        </Button>
      </div>
      <div className="relative flex-1">
        {after ? (
          <CompareView before={before} after={after} alt={name} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- private, signed, already resized
          <img src={before} alt={name} className="absolute inset-0 size-full object-contain" />
        )}
      </div>
    </div>
  );
}
