import { getTranslations } from "next-intl/server";
import { AuthShell } from "@/components/auth/auth-shell";
import { getRegion } from "@/config/region";
import { resolveLocale } from "@/lib/locale-params";

export type LegalDoc = "privacy" | "terms" | "subprocessors";

export async function LegalDocument({ params, doc }: { params: Promise<{ locale: string }>; doc: LegalDoc }) {
  await resolveLocale(params);
  const t = await getTranslations("legal");

  return (
    <AuthShell title={t(`${doc}Title`)}>
      <p className="mb-6 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{t("draft")}</p>
      {doc === "privacy" && <p className="text-muted">{t("privacyBody")}</p>}
      {doc === "terms" && <p className="text-muted">{t("termsBody")}</p>}
      {doc === "subprocessors" && (
        <>
          <p className="mb-4 text-muted">{t("subprocessorsIntro")}</p>
          <table className="w-full text-start text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-2 text-start font-normal">{t("columns.name")}</th>
                <th className="py-2 text-start font-normal">{t("columns.purpose")}</th>
                <th className="py-2 text-start font-normal">{t("columns.location")}</th>
              </tr>
            </thead>
            <tbody>
              {getRegion().subprocessors.map((s) => (
                <tr key={s.name} className="border-t border-border">
                  <td className="py-2">{s.name}</td>
                  <td className="py-2">{s.purpose}</td>
                  <td className="py-2">{s.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </AuthShell>
  );
}
