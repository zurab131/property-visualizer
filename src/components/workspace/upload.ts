import { checkDeclaredFile, type AssetKind } from "@/config/uploads";

export const knownErrors = [
  "unsupported_type",
  "too_large",
  "empty",
  "unreadable_image",
  "processing_failed",
  "too_many_files",
  "not_found",
  "upload_failed",
  "forbidden",
  "generic",
] as const;
export type UploadErrorCode = (typeof knownErrors)[number];

export function toErrorCode(value: unknown): UploadErrorCode {
  if (value === "FORBIDDEN") return "forbidden";
  return (knownErrors as readonly unknown[]).includes(value) ? (value as UploadErrorCode) : "generic";
}

class UploadFailure extends Error {
  constructor(public readonly code: UploadErrorCode) {
    super(code);
  }
}

async function postJson(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new UploadFailure(toErrorCode(data.error));
  return data;
}

function put(url: string, file: File, headers: Record<string, string>, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new UploadFailure("upload_failed")));
    xhr.onerror = () => reject(new UploadFailure("upload_failed"));
    xhr.send(file);
  });
}

/** Register → upload straight to storage (with progress) → confirm. Throws an UploadFailure code. */
export async function uploadFile(
  file: File,
  target: { unitId: string; roomId: string | null; kind: AssetKind },
  onProgress: (share: number) => void,
) {
  const problem = checkDeclaredFile(target.kind, file);
  if (problem) throw new UploadFailure(problem);
  const { assetId, upload } = await postJson("/api/assets", {
    ...target,
    name: file.name,
    type: file.type,
    size: file.size,
  });
  await put(upload.url, file, upload.headers, onProgress);
  return postJson(`/api/assets/${assetId}/complete`) as Promise<{ id: string; status: string }>;
}

export function failureCode(error: unknown): UploadErrorCode {
  return error instanceof UploadFailure ? error.code : "upload_failed";
}

/** Runs tasks with at most `limit` at a time. */
export async function runPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length) await task(queue.shift()!);
    }),
  );
}
