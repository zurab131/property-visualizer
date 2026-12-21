/** Upload rules shared by the browser (early feedback) and the server (enforcement). */
export const assetKinds = ["photo", "floorplan"] as const;
export type AssetKind = (typeof assetKinds)[number];

const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif"];

export const uploadRules: Record<
  AssetKind,
  { mimeTypes: string[]; extensions: string[]; maxBytes: number; accept: string }
> = {
  photo: {
    mimeTypes: imageTypes,
    extensions: ["jpg", "jpeg", "png", "webp", "heic", "heif", "avif"],
    maxBytes: 40 * 1024 * 1024,
    accept: "image/*,.heic,.heif",
  },
  floorplan: {
    mimeTypes: [...imageTypes, "application/pdf"],
    extensions: ["jpg", "jpeg", "png", "webp", "heic", "heif", "avif", "pdf"],
    maxBytes: 25 * 1024 * 1024,
    accept: "image/*,.heic,.heif,application/pdf",
  },
};

/** Most files one unit can hold (photos and plans together). */
export const MAX_ASSETS_PER_UNIT = 300;

export const roomTypes = ["living", "bedroom", "kitchen", "bathroom", "hallway", "balcony", "other"] as const;
export type RoomType = (typeof roomTypes)[number];

export function isAssetKind(value: unknown): value is AssetKind {
  return typeof value === "string" && (assetKinds as readonly string[]).includes(value);
}

export function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

export type UploadProblem = "unsupported_type" | "too_large" | "empty";

/** Checks what the browser reports; the server re-checks the actual bytes after upload. */
export function checkDeclaredFile(kind: AssetKind, file: { name: string; type: string; size: number }) {
  const rules = uploadRules[kind];
  if (file.size <= 0) return "empty" satisfies UploadProblem;
  if (file.size > rules.maxBytes) return "too_large" satisfies UploadProblem;
  const ext = extensionOf(file.name);
  // Some browsers report HEIC as "" or application/octet-stream, so the extension decides then.
  const typeOk = file.type ? rules.mimeTypes.includes(file.type) || rules.extensions.includes(ext) : false;
  if (!typeOk && !rules.extensions.includes(ext)) return "unsupported_type" satisfies UploadProblem;
  return null;
}
