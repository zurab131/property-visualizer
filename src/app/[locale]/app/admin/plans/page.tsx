import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFrame, input, td, th } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { getRegion } from "@/config/region";
import { routing } from "@/i18n/routing";
import { resolveLocale } from "@/lib/locale-params";
import { providerIds } from "@/server/billing/providers";
import { db } from "@/server/db";
import { addRuleAction, deleteRuleAction, savePackAction, savePlanAction } from "../actions";

export default function PlansPage({ params }: PageProps<"/[locale]/app/admin/plans">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Plans params={params} />
    </Suspense>
  );
}

async function Plans({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  return (
    <AdminFrame active="plans">
      <Editors locale={locale} />
    </AdminFrame>
  );
}

type PriceList = { currency: string; amount: { toString(): string } }[];

function PriceInputs({ prices }: { prices: PriceList }) {
  return (
    <div className="flex flex-wrap gap-2">
      {getRegion().currencies.map((c) => (
        <label key={c} className="flex flex-col gap-1 text-xs text-muted">
          {c}
          <input
            name={`price_${c}`}
            inputMode="decimal"
            defaultValue={prices.find((p) => p.currency === c)?.amount.toString() ?? ""}
            className={`${input} w-24`}
          />
        </label>
      ))}
    </div>
  );
}

function Check({ name, label, checked }: { name: string; label: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-1 text-xs">
      <input type="checkbox" name={name} defaultChecked={checked} />
      {label}
    </label>
  );
}

function Num({
  name,
  label,
  value,
  w = "w-24",
}: {
  name: string;
  label: string;
  value?: number;
  w?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <input name={name} type="number" min={0} required defaultValue={value} className={`${input} ${w}`} />
    </label>
  );
}

async function Editors({ locale }: { locale: string }) {
  const t = await getTranslations("admin.plans");
  const [plans, packs, rules] = await Promise.all([
    db.billingPlan.findMany({ orderBy: { position: "asc" }, include: { prices: true } }),
    db.creditPack.findMany({ orderBy: { position: "asc" }, include: { prices: true } }),
    db.paymentRule.findMany({ orderBy: { priority: "asc" } }),
  ]);
  const loc = <input type="hidden" name="locale" value={locale} />;
  const blankPlan = {
    key: "",
    name: {} as Record<string, string>,
    monthlyCredits: 0,
    publishedTours: 1,
    seats: 3,
    watermark: false,
    embed: true,
    branding: false,
    public: true,
    active: true,
    position: plans.length,
    prices: [] as PriceList,
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-1 font-medium">{t("plans")}</h2>
        <p className="mb-4 text-xs text-muted">{t("plansHint")}</p>
        <div className="flex flex-col gap-4">
          {[...plans, blankPlan].map((p) => {
            const name = (p.name ?? {}) as Record<string, string>;
            return (
              <form
                key={p.key || "new"}
                action={savePlanAction}
                className="flex flex-col gap-3 rounded-lg border border-border p-3"
                data-testid={p.key ? `plan-${p.key}` : "plan-new"}
              >
                {loc}
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    {t("key")}
                    {p.key ? (
                      <>
                        <input type="hidden" name="key" value={p.key} />
                        <span className="h-9 py-2 font-mono text-sm text-foreground">{p.key}</span>
                      </>
                    ) : (
                      <input name="key" required pattern="[a-z0-9-]{2,40}" className={`${input} w-28`} />
                    )}
                  </label>
                  {routing.locales.map((l) => (
                    <label key={l} className="flex flex-col gap-1 text-xs text-muted">
                      {t("name")} {l}
                      <input name={`name_${l}`} defaultValue={name[l] ?? ""} className={`${input} w-32`} />
                    </label>
                  ))}
                  <Num name="monthlyCredits" label={t("monthlyCredits")} value={p.monthlyCredits} />
                  <Num name="publishedTours" label={t("publishedTours")} value={p.publishedTours} />
                  <Num name="seats" label={t("seats")} value={p.seats} w="w-20" />
                  <Num name="position" label={t("position")} value={p.position} w="w-16" />
                </div>
                <div className="flex flex-wrap gap-4">
                  <Check name="watermark" label={t("watermark")} checked={p.watermark} />
                  <Check name="embed" label={t("embed")} checked={p.embed} />
                  <Check name="branding" label={t("branding")} checked={p.branding} />
                  <Check name="public" label={t("public")} checked={p.public} />
                  <Check name="active" label={t("active")} checked={p.active} />
                </div>
                <PriceInputs prices={p.prices} />
                <Button type="submit" size="sm" className="self-start">
                  {p.key ? t("save") : t("add")}
                </Button>
              </form>
            );
          })}
        </div>
      </Card>

      <Card>
        <h2 className="mb-1 font-medium">{t("packs")}</h2>
        <p className="mb-4 text-xs text-muted">{t("packsHint")}</p>
        <div className="flex flex-col gap-3">
          {[
            ...packs,
            { key: "", credits: 100, active: true, position: packs.length, prices: [] as PriceList },
          ].map((p) => (
            <form
              key={p.key || "new"}
              action={savePackAction}
              className="flex flex-wrap items-end gap-3 rounded-lg border border-border p-3"
              data-testid={p.key ? `pack-${p.key}` : "pack-new"}
            >
              {loc}
              <label className="flex flex-col gap-1 text-xs text-muted">
                {t("key")}
                {p.key ? (
                  <>
                    <input type="hidden" name="key" value={p.key} />
                    <span className="h-9 py-2 font-mono text-sm text-foreground">{p.key}</span>
                  </>
                ) : (
                  <input name="key" required pattern="[a-z0-9-]{2,40}" className={`${input} w-28`} />
                )}
              </label>
              <Num name="credits" label={t("credits")} value={p.credits} />
              <Num name="position" label={t("position")} value={p.position} w="w-16" />
              <Check name="active" label={t("active")} checked={p.active} />
              <PriceInputs prices={p.prices} />
              <Button type="submit" size="sm">
                {p.key ? t("save") : t("add")}
              </Button>
            </form>
          ))}
        </div>
      </Card>

      <Card>
        <h2 className="mb-1 font-medium">{t("rules")}</h2>
        <p className="mb-4 text-xs text-muted">{t("rulesHint")}</p>
        <table className="mb-4 w-full text-sm" data-testid="payment-rules">
          <thead>
            <tr>
              <th className={th}>{t("priority")}</th>
              <th className={th}>{t("country")}</th>
              <th className={th}>{t("currency")}</th>
              <th className={th}>{t("provider")}</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className={td}>{r.priority}</td>
                <td className={td}>{r.country ?? t("any")}</td>
                <td className={td}>{r.currency ?? t("any")}</td>
                <td className={td}>{r.provider}</td>
                <td className={`${td} text-end`}>
                  <form action={deleteRuleAction}>
                    {loc}
                    <input type="hidden" name="ruleId" value={r.id} />
                    <Button type="submit" size="sm" variant="ghost">
                      {t("delete")}
                    </Button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={addRuleAction} className="flex flex-wrap items-end gap-2">
          {loc}
          <Num name="priority" label={t("priority")} value={50} w="w-20" />
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("country")}
            <input name="country" maxLength={2} placeholder="GE" className={`${input} w-16`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("currency")}
            <input name="currency" maxLength={3} placeholder="GEL" className={`${input} w-20`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("provider")}
            <select name="provider" className={input}>
              {providerIds.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm">
            {t("addRule")}
          </Button>
        </form>
      </Card>
    </div>
  );
}
