"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Select } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";

export interface LeadRow {
  id: string;
  name: string;
  phone: string;
  phoneDisplay: string;
  phoneHref: string;
  comment: string | null;
  variant: string;
  hasSnapshot: boolean;
  status: string;
  createdAt: string;
  unitId: string;
  unitTitle: string;
}

const statuses = ["new", "contacted", "closed"] as const;

/** Buyers' requests, newest first, with the finish they chose and the 3D view they saw. */
export function LeadsList({ leads, showUnit = true }: { leads: LeadRow[]; showUnit?: boolean }) {
  const t = useTranslations("leads");
  const [status, setStatus] = useState(() => Object.fromEntries(leads.map((l) => [l.id, l.status])));

  if (!leads.length) return <p className="text-sm text-muted">{t("empty")}</p>;

  async function change(id: string, value: string) {
    setStatus((s) => ({ ...s, [id]: value }));
    await fetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: value }),
    });
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="leads">
      {leads.map((l) => (
        <li
          key={l.id}
          className="flex flex-wrap gap-4 rounded-2xl border border-border bg-surface p-4"
          data-testid="lead"
        >
          {l.hasSnapshot && (
            <a href={`/api/leads/${l.id}/snapshot`} target="_blank" rel="noopener" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect, members only */}
              <img
                src={`/api/leads/${l.id}/snapshot`}
                alt={t("snapshot")}
                className="h-24 w-36 rounded-lg object-cover"
                data-testid="lead-snapshot"
              />
            </a>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-base font-medium">{l.name}</span>
              <a href={l.phoneHref} className="tabular-nums underline-offset-4 hover:underline" dir="ltr">
                {l.phoneDisplay}
              </a>
              <span className="text-xs text-muted">{l.createdAt}</span>
            </div>
            {l.variant && (
              <p data-testid="lead-variant">
                <span className="text-muted">{t("variant")}: </span>
                {l.variant}
              </p>
            )}
            {l.comment && <p className="whitespace-pre-line text-muted">{l.comment}</p>}
            {showUnit && (
              <Link
                href={`/app/units/${l.unitId}/tour`}
                className="text-xs text-muted underline underline-offset-4"
              >
                {l.unitTitle}
              </Link>
            )}
          </div>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("status")}
            <Select
              value={status[l.id]}
              onChange={(e) => void change(l.id, e.target.value)}
              className="h-8 w-36"
            >
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {t(`statuses.${s}`)}
                </option>
              ))}
            </Select>
          </label>
        </li>
      ))}
    </ul>
  );
}
