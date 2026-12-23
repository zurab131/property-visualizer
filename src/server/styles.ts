import "server-only";
import type { StyleOption } from "@/config/generation";
import { db } from "@/server/db";

type Names = Record<string, string>;

export async function activeStyles() {
  return db.stylePreset.findMany({ where: { active: true }, orderBy: { position: "asc" } });
}

/** Styles for the browser, named in the user's language (English as a fallback). */
export async function styleOptions(locale: string): Promise<StyleOption[]> {
  const rows = await activeStyles();
  return rows.map((row) => {
    const names = row.names as Names;
    return { key: row.key, name: names[locale] ?? names.en ?? row.key, swatches: row.swatches };
  });
}

export async function styleByKey(key: string) {
  return db.stylePreset.findFirst({ where: { key, active: true } });
}
