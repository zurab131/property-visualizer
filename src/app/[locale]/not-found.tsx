import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("notFound");
  return (
    <main className="mx-auto flex max-w-xl flex-1 flex-col items-start justify-center gap-6 px-6 py-24">
      <h1 className="font-serif text-4xl font-light">{t("title")}</h1>
      <Link href="/" className="text-accent underline underline-offset-4">
        {t("back")}
      </Link>
    </main>
  );
}
