"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

/**
 * Before / after: the result on top of the original, cut by a draggable divider.
 * Both images use the same object-contain box, so they line up exactly.
 */
export function CompareView({ before, after, alt }: { before: string; after: string; alt: string }) {
  const t = useTranslations("generation");
  const [position, setPosition] = useState(50);
  return (
    <div className="absolute inset-0" data-testid="compare">
      {/* eslint-disable-next-line @next/next/no-img-element -- private, signed */}
      <img src={before} alt={alt} className="absolute inset-0 size-full object-contain" />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${position}%)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, signed */}
        <img src={after} alt="" className="absolute inset-0 size-full object-contain" />
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 w-px bg-[#f4f1ea]"
        style={{ left: `${position}%` }}
      >
        <span className="absolute top-1/2 left-1/2 grid size-8 -translate-1/2 place-items-center rounded-full bg-[#f4f1ea] text-xs text-[#1f1d1a] shadow">
          ⇆
        </span>
      </div>
      <span className="caps pointer-events-none absolute start-3 bottom-3 rounded-full bg-black/40 px-2 py-0.5 text-[10px]">
        {t("before")}
      </span>
      <span className="caps pointer-events-none absolute end-3 bottom-3 rounded-full bg-black/40 px-2 py-0.5 text-[10px]">
        {t("after")}
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={position}
        onChange={(e) => setPosition(Number(e.target.value))}
        aria-label={t("compare")}
        className="absolute inset-0 size-full cursor-ew-resize opacity-0"
        dir="ltr"
      />
    </div>
  );
}
