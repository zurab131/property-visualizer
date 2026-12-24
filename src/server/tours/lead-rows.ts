import "server-only";
import { getTranslations } from "next-intl/server";
import type { LeadRow } from "@/components/tour/leads-list";
import { formatMoney } from "@/lib/format";
import { formatPhone, telHref } from "@/lib/phone";
import { styleOptions } from "@/server/styles";
import type { leadRepo } from "./service";

type Lead = Awaited<ReturnType<ReturnType<typeof leadRepo>["list"]>>[number];
type Variant = {
  packageName?: string;
  stage?: string;
  style?: string | null;
  furniture?: boolean;
  price?: number | null;
  currency?: string;
};

/** Leads as display rows: phones and money formatted for the reader, the chosen finish in words. */
export async function leadRows(leads: Lead[], locale: string, country: string): Promise<LeadRow[]> {
  const tStage = await getTranslations("generation.stages");
  const t = await getTranslations("tour");
  const styles = await styleOptions(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return leads.map((l) => {
    const v = (l.variant ?? {}) as Variant;
    const parts = [
      v.packageName,
      v.stage && tStage(v.stage as "finished"),
      v.style && styles.find((s) => s.key === v.style)?.name,
      v.stage === "finished" && (v.furniture ? t("withFurniture") : t("noFurniture")),
      v.price != null && v.currency && formatMoney(v.price, v.currency, locale),
    ].filter(Boolean);
    return {
      id: l.id,
      name: l.name,
      phone: l.phone,
      phoneDisplay: formatPhone(l.phone, country),
      phoneHref: telHref(l.phone, country),
      comment: l.comment,
      variant: parts.join(" · "),
      hasSnapshot: Boolean(l.snapshotKey),
      status: l.status,
      createdAt: date.format(l.createdAt),
      unitId: l.unit.id,
      unitTitle:
        l.unit.project.kind === "single" ? l.unit.project.name : `${l.unit.project.name} · ${l.unit.name}`,
    };
  });
}
