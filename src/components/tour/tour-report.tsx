import { getTranslations } from "next-intl/server";
import type { tourRepo } from "@/server/tours/service";

type Report = Awaited<ReturnType<ReturnType<typeof tourRepo>["report"]>>;

const minutes = (ms: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(ms / 60_000);

/** Which finish packages buyers look at and which ones they send requests with. */
export async function TourReport({ report, locale }: { report: Report; locale: string }) {
  const t = await getTranslations("tourAdmin.report");
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const totals = [
    { label: t("views"), value: String(report.views) },
    { label: t("avgTime"), value: t("minutes", { value: minutes(report.avgTimeMs, locale) }) },
    { label: t("leads"), value: String(report.leads) },
    { label: t("conversion"), value: pct.format(report.conversion) },
  ];
  return (
    <section
      className="flex flex-col gap-4 rounded-[2px] border border-border bg-surface p-6"
      data-testid="tour-report"
    >
      <div>
        <h2 className="font-serif text-2xl font-light">{t("title")}</h2>
        <p className="text-sm text-muted">{t("period", { days: report.days })}</p>
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {totals.map((x) => (
          <div key={x.label}>
            <dt className="text-xs text-muted">{x.label}</dt>
            <dd className="font-serif text-3xl font-light tabular-nums">{x.value}</dd>
          </div>
        ))}
      </dl>
      {report.packages.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("byPackage")}</caption>
            <thead className="text-start text-xs text-muted">
              <tr>
                <th className="py-2 text-start font-normal">{t("package")}</th>
                <th className="py-2 text-end font-normal">{t("viewers")}</th>
                <th className="py-2 text-end font-normal">{t("selections")}</th>
                <th className="py-2 text-end font-normal">{t("time")}</th>
                <th className="py-2 text-end font-normal">{t("leads")}</th>
              </tr>
            </thead>
            <tbody>
              {report.packages.map((p) => (
                <tr key={p.id} className="border-t border-border" data-testid="report-row">
                  <td className="py-2">{p.name}</td>
                  <td className="py-2 text-end tabular-nums">{p.viewers}</td>
                  <td className="py-2 text-end tabular-nums">{p.selections}</td>
                  <td className="py-2 text-end tabular-nums">
                    {t("minutes", { value: minutes(p.timeMs, locale) })}
                  </td>
                  <td className="py-2 text-end tabular-nums" data-testid="report-leads">
                    {p.leads}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">{t("privacy")}</p>
    </section>
  );
}
