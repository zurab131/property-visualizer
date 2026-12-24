import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AdminFrame, input } from "@/components/admin/admin-frame";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { getRegion } from "@/config/region";
import { resolveLocale } from "@/lib/locale-params";
import { providerIds, getProvider } from "@/server/billing/providers";
import { aiDailyLimitUsd, fxRates } from "@/server/billing/settings";
import { saveSettingsAction } from "../actions";

export default function SettingsPage({ params }: PageProps<"/[locale]/app/admin/settings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Settings params={params} />
    </Suspense>
  );
}

async function Settings({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await resolveLocale(params);
  return (
    <AdminFrame active="settings">
      <Form locale={locale} />
    </AdminFrame>
  );
}

async function Form({ locale }: { locale: string }) {
  const t = await getTranslations("admin.settings");
  const [limit, fx] = await Promise.all([aiDailyLimitUsd(), fxRates()]);
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <form action={saveSettingsAction} className="flex flex-col gap-4" data-testid="admin-settings">
          <input type="hidden" name="locale" value={locale} />
          <label className="flex flex-col gap-1 text-sm">
            {t("aiLimit")}
            <input
              name="aiDailyLimit"
              type="number"
              min={0}
              step="0.5"
              defaultValue={limit}
              className={`${input} w-32`}
            />
            <span className="text-xs text-muted">{t("aiLimitHint")}</span>
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm">{t("fx")}</legend>
            <div className="flex flex-wrap gap-3">
              {getRegion().currencies.map((c) => (
                <label key={c} className="flex flex-col gap-1 text-xs text-muted">
                  1 {c} = $
                  <input
                    name={`fx_${c}`}
                    inputMode="decimal"
                    defaultValue={fx[c] ?? ""}
                    className={`${input} w-24`}
                  />
                </label>
              ))}
            </div>
            <span className="text-xs text-muted">{t("fxHint")}</span>
          </fieldset>
          <Button type="submit" size="sm" className="self-start">
            {t("save")}
          </Button>
        </form>
      </Card>
      <Card>
        <h2 className="mb-3 font-medium">{t("providers")}</h2>
        <ul className="flex flex-col gap-1 text-sm" data-testid="providers">
          {providerIds.map((id) => (
            <li key={id}>
              {id}: {getProvider(id).configured() ? t("configured") : t("notConfigured")}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">{t("providersHint")}</p>
      </Card>
    </div>
  );
}
