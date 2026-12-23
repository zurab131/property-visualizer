"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import type { PlanViewer } from "./plan-viewer";

/** three.js loads only on this page and only in the browser (it needs WebGL). */
const Lazy = dynamic(() => import("./plan-viewer").then((m) => m.PlanViewer), {
  ssr: false,
  loading: () => <Placeholder />,
});

function Placeholder() {
  const t = useTranslations("viewer");
  return (
    <div
      className="grid h-[70vh] min-h-[420px] place-items-center rounded-2xl border border-border bg-paper-deep text-sm text-muted"
      role="status"
    >
      {t("loading")}
    </div>
  );
}

export function Viewer3d(props: ComponentProps<typeof PlanViewer>) {
  return <Lazy {...props} />;
}
