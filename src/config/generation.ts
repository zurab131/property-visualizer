/** What a user can ask for in a virtual renovation. Shared by the browser and the server. */
export const targetStages = ["white_box", "pre_finish", "finished"] as const;
export const MAX_VARIANTS = 4;

export type TargetStage = (typeof targetStages)[number];

export type PriceRow = { option: string; credits: number; version: number };

/** A finish style as the browser sees it (prompt stays on the server). */
export interface StyleOption {
  key: string;
  name: string;
  swatches: string[];
}

export interface RenovationOptions {
  variants: number;
  hd: boolean;
  /** Furnish the room (only for a finished renovation) */
  furniture: boolean;
}

/**
 * Price of a renovation in credits: every variant costs "base", plus "hd" for high resolution and
 * "furniture" when the room is furnished. Pure and shared, so the button shows what will be charged.
 */
export function renovationPrice(rows: PriceRow[], { variants, hd, furniture }: RenovationOptions) {
  const pick = (option: string) => rows.find((r) => r.option === option);
  const base = pick("base");
  if (!base) throw new Error("No base price for renovation");
  const extra = (on: boolean, option: string) => (on ? (pick(option)?.credits ?? 0) : 0);
  const perVariant = base.credits + extra(hd, "hd") + extra(furniture, "furniture");
  return { credits: perVariant * variants, version: base.version };
}

/** Photo quality problems worth telling the user about before they pay. */
export const photoIssues = ["dark", "blurry", "too_small", "not_a_room"] as const;
export type PhotoIssue = (typeof photoIssues)[number];
