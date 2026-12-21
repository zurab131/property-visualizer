import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const CHIPS = ["stage", "style", "furniture", "variants"] as const;

/**
 * Static preview of the workspace "wishes" panel (chips + free text + run button with price).
 * Real behaviour arrives in sprint 4.
 */
export function PromptBar({
  credits = 12,
  className,
  chipClassName,
  inputClassName,
  buttonClassName,
}: {
  credits?: number;
  className?: string;
  chipClassName?: string;
  inputClassName?: string;
  buttonClassName?: string;
}) {
  const t = useTranslations("demo.prompt");
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap gap-2">
        {CHIPS.map((chip) => (
          <span key={chip} className={cn("inline-flex items-center gap-1.5 text-sm", chipClassName)}>
            <span className="opacity-60">{t(chip)}</span>
            <span>{t(`${chip}Value`)}</span>
          </span>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="prompt-demo">
          {t("placeholder")}
        </label>
        <input
          id="prompt-demo"
          type="text"
          placeholder={t("placeholder")}
          className={cn("min-w-0 flex-1 bg-transparent text-sm outline-none", inputClassName)}
        />
        <button type="button" className={cn("shrink-0 text-sm font-medium", buttonClassName)}>
          ▶ {t("run", { credits })}
        </button>
      </div>
    </div>
  );
}
