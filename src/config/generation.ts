/** What a user can ask for in a virtual renovation. Shared by the browser and the server. */
export const targetStages = ["white_box", "pre_finish", "finished"] as const;
export const styles = ["scandinavian", "modern", "minimal", "classic", "loft", "japandi"] as const;
export const MAX_VARIANTS = 4;

export type TargetStage = (typeof targetStages)[number];
export type Style = (typeof styles)[number];

export type PriceRow = { option: string; credits: number; version: number };

/**
 * Price of a renovation in credits: every variant costs "base", plus "hd" when high resolution is on.
 * Pure and shared, so the button shows exactly what will be charged.
 */
export function renovationPrice(rows: PriceRow[], { variants, hd }: { variants: number; hd: boolean }) {
  const pick = (option: string) => rows.find((r) => r.option === option);
  const base = pick("base");
  if (!base) throw new Error("No base price for renovation");
  const perVariant = base.credits + (hd ? (pick("hd")?.credits ?? 0) : 0);
  return { credits: perVariant * variants, version: base.version };
}
