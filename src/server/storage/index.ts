import "server-only";
import { localStorage } from "./local";
import { createS3Storage } from "./s3";
import type { StorageProvider } from "./types";

let cached: StorageProvider | undefined;

/** STORAGE_PROVIDER=local (default in development and tests) | s3 (Cloudflare R2 or another S3). */
export function getStorage(): StorageProvider {
  if (cached) return cached;
  const provider = process.env.STORAGE_PROVIDER ?? "local";
  if (provider === "s3") cached = createS3Storage();
  else if (provider === "local") cached = localStorage;
  else throw new Error(`Unknown STORAGE_PROVIDER "${provider}"`);
  return cached;
}

export type { StorageProvider } from "./types";
