import "server-only";
import exifr from "exifr";
import { fileTypeFromBuffer } from "file-type";
import convertHeic from "heic-convert";
import sharp from "sharp";
import { renderPdfFirstPage } from "./pdf";
import { uploadRules, type AssetKind } from "@/config/uploads";
import { db } from "@/server/db";
import { getStorage } from "@/server/storage";

/** Refuse images over ~100 megapixels (decompression bombs). */
sharp.cache(false);
const LIMIT_PIXELS = 100_000_000;

const variantSpecs = [
  { kind: "display", maxSide: 2560, format: "jpeg" as const, mimeType: "image/jpeg", ext: "jpg" },
  { kind: "thumb", maxSide: 480, format: "webp" as const, mimeType: "image/webp", ext: "webp" },
];

export type ProcessResult = { status: "ready" | "rejected" | "failed"; error?: string };

async function readExif(buffer: Buffer) {
  try {
    const [gps, data] = await Promise.all([
      exifr.gps(buffer).catch(() => undefined),
      exifr.parse(buffer, { pick: ["DateTimeOriginal"] }).catch(() => undefined),
    ]);
    return {
      hadGps: Number.isFinite(gps?.latitude) && Number.isFinite(gps?.longitude),
      takenAt: data?.DateTimeOriginal instanceof Date ? data.DateTimeOriginal : null,
    };
  } catch {
    // Unreadable metadata is not a reason to reject a photo.
    return { hadGps: false, takenAt: null };
  }
}

/**
 * Turns an uploaded original into safe derivatives: HEIC → JPEG, EXIF orientation applied,
 * every derivative re-encoded WITHOUT metadata (no GPS, camera or owner data).
 * The original stays private. Runs after upload now; moves to the background worker in sprint 3.
 */
export async function processAsset(assetId: string): Promise<ProcessResult> {
  const asset = await db.asset.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== "processing") return { status: "failed", error: "not_processing" };
  const storage = getStorage();

  const reject = async (error: string) => {
    await storage.delete([asset.storageKey]);
    await db.asset.update({ where: { id: asset.id }, data: { status: "rejected", error } });
    return { status: "rejected" as const, error };
  };

  try {
    const original = await storage.get(asset.storageKey);
    const detected = await fileTypeFromBuffer(original);
    const rules = uploadRules[asset.kind as AssetKind];
    if (!detected || !rules?.mimeTypes.includes(detected.mime)) return reject("unsupported_type");
    if (original.length > rules.maxBytes) return reject("too_large");

    const isPdf = detected.mime === "application/pdf";
    const { hadGps, takenAt } = isPdf ? { hadGps: false, takenAt: null } : await readExif(original);
    const isHeic = detected.mime === "image/heic" || detected.mime === "image/heif";
    let decodable: Buffer;
    try {
      // PDF plans: the first page becomes the image every other step works with.
      // HEIC orientation is part of the image itself (applied while decoding), not an EXIF flag.
      decodable = isPdf
        ? await renderPdfFirstPage(original)
        : isHeic
          ? Buffer.from(await convertHeic({ buffer: original, format: "JPEG", quality: 0.95 }))
          : original;
    } catch {
      return reject("unreadable_image");
    }

    // Encode every variant first (pure image work), then store them.
    let width: number;
    let height: number;
    let encoded: { spec: (typeof variantSpecs)[number]; data: Buffer; width: number; height: number }[];
    try {
      const image = sharp(decodable, { limitInputPixels: LIMIT_PIXELS, failOn: "error" }).rotate();
      const meta = await image.metadata();
      const swap = (meta.orientation ?? 1) >= 5;
      width = (swap ? meta.height : meta.width) ?? 0;
      height = (swap ? meta.width : meta.height) ?? 0;
      encoded = await Promise.all(
        variantSpecs.map(async (spec) => {
          const pipeline = image
            .clone()
            .resize({ width: spec.maxSide, height: spec.maxSide, fit: "inside", withoutEnlargement: true });
          const { data, info } = await (
            spec.format === "jpeg"
              ? pipeline.jpeg({ quality: 85, mozjpeg: true })
              : pipeline.webp({ quality: 78 })
          ).toBuffer({ resolveWithObject: true });
          return { spec, data, width: info.width, height: info.height };
        }),
      );
    } catch {
      return reject("unreadable_image");
    }

    const created = [];
    for (const { spec, data, width: w, height: h } of encoded) {
      const storageKey = `${asset.storageKey.replace(/\/original$/, "")}/${spec.kind}.${spec.ext}`;
      await storage.put(storageKey, data, spec.mimeType);
      created.push({
        kind: spec.kind,
        storageKey,
        mimeType: spec.mimeType,
        width: w,
        height: h,
        size: data.length,
      });
    }

    await db.$transaction([
      db.assetVariant.deleteMany({ where: { assetId: asset.id } }),
      db.assetVariant.createMany({ data: created.map((v) => ({ ...v, assetId: asset.id })) }),
      db.asset.update({
        where: { id: asset.id },
        data: {
          status: "ready",
          error: null,
          mimeType: detected.mime,
          size: original.length,
          width,
          height,
          hadGps,
          takenAt,
        },
      }),
    ]);
    return { status: "ready" };
  } catch (error) {
    console.error("asset processing failed", asset.id, error);
    await db.asset.update({
      where: { id: asset.id },
      data: { status: "failed", error: "processing_failed" },
    });
    return { status: "failed", error: "processing_failed" };
  }
}
