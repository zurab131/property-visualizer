import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { PresignedRequest, StorageProvider } from "./types";

// Not traced into the build: files live outside the bundle.
const root = resolve(
  /*turbopackIgnore: true*/ process.cwd(),
  process.env.STORAGE_LOCAL_DIR ?? ".data/storage",
);

function secret() {
  const value = process.env.STORAGE_SIGNING_SECRET ?? process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("STORAGE_SIGNING_SECRET or BETTER_AUTH_SECRET is required for local storage");
  return value;
}

export function signLocal(op: "put" | "get", key: string, expires: number) {
  return createHmac("sha256", secret()).update(`${op}\n${key}\n${expires}`).digest("base64url");
}

export function verifyLocal(op: "put" | "get", key: string, expires: number, signature: string) {
  if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;
  const expected = Buffer.from(signLocal(op, key, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function localPath(key: string) {
  const path = resolve(/*turbopackIgnore: true*/ root, key);
  if (!path.startsWith(root + sep)) throw new Error("Invalid storage key");
  return path;
}

function signedUrl(op: "put" | "get", key: string, ttlSeconds: number, extra = "") {
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const query = new URLSearchParams({ op, key, exp: String(expires), sig: signLocal(op, key, expires) });
  return `/api/storage/local?${query}${extra}`;
}

/** Files on the server's disk. For development and tests only: serverless hosts have no lasting disk. */
export const localStorage: StorageProvider = {
  name: "local",
  async presignPut(key, contentType, ttlSeconds = 900): Promise<PresignedRequest> {
    return {
      method: "PUT",
      url: signedUrl("put", key, ttlSeconds),
      headers: { "Content-Type": contentType },
    };
  },
  async presignGet(key, ttlSeconds = 300, downloadName) {
    return signedUrl("get", key, ttlSeconds, downloadName ? `&name=${encodeURIComponent(downloadName)}` : "");
  },
  async put(key, body) {
    const path = localPath(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  },
  async get(key) {
    return readFile(localPath(key));
  },
  async head(key) {
    try {
      return (await stat(localPath(key))).size;
    } catch {
      return null;
    }
  },
  async delete(keys) {
    await Promise.all(keys.map((key) => rm(localPath(key), { force: true })));
  },
};
