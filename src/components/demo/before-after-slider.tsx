"use client";

import { animate, useReducedMotion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function BeforeAfterSlider({
  before,
  after,
  className,
  labelClassName,
  handleClassName,
}: {
  before: ReactNode;
  after: ReactNode;
  className?: string;
  labelClassName?: string;
  handleClassName?: string;
}) {
  const t = useTranslations();
  const [position, setPosition] = useState(50);
  const [touched, setTouched] = useState(false);
  const reduceMotion = useReducedMotion();

  // Gentle one-time hint that the image is draggable.
  useEffect(() => {
    if (reduceMotion || touched) return;
    const controls = animate(50, [50, 32, 68, 50], {
      duration: 2.6,
      delay: 0.8,
      ease: "easeInOut",
      onUpdate: (v) => setPosition(v),
    });
    return () => controls.stop();
  }, [reduceMotion, touched]);

  return (
    // A photo comparison is physical (left = before), so it stays LTR even in RTL locales.
    <div dir="ltr" className={cn("relative isolate overflow-hidden select-none", className)}>
      <div className="absolute inset-0">{after}</div>
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        aria-hidden="true"
      >
        {before}
      </div>

      <div
        className="pointer-events-none absolute inset-y-0 w-px bg-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.08)]"
        style={{ left: `${position}%` }}
      >
        <div
          className={cn(
            "absolute top-1/2 left-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-neutral-900 shadow-lg",
            handleClassName,
          )}
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
          </svg>
        </div>
      </div>

      <span className={cn("pointer-events-none absolute top-4 left-4 text-xs", labelClassName)}>
        {t("common.before")}
      </span>
      <span className={cn("pointer-events-none absolute top-4 right-4 text-xs", labelClassName)}>
        {t("common.after")}
      </span>

      <input
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={position}
        aria-label={t("demo.sliderLabel")}
        onChange={(e) => {
          setTouched(true);
          setPosition(Number(e.target.value));
        }}
        onPointerDown={() => setTouched(true)}
        onFocus={() => setTouched(true)}
        className="absolute inset-0 z-10 h-full w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
}
