import { readFile } from "node:fs/promises";
import { connection, type NextRequest } from "next/server";
import { uploadRules } from "@/config/uploads";
import { localPath, verifyLocal } from "@/server/storage/local";
import { getStorage } from "@/server/storage";

/** Signed upload/download endpoint for the local disk storage (development and tests). */
function check(request: NextRequest, op: "put" | "get") {
  if (getStorage().name !== "local") return null;
  const q = request.nextUrl.searchParams;
  const key = q.get("key") ?? "";
  if (q.get("op") !== op || !verifyLocal(op, key, Number(q.get("exp")), q.get("sig") ?? "")) return null;
  return key;
}

const maxBytes = Math.max(...Object.values(uploadRules).map((r) => r.maxBytes));

export async function PUT(request: NextRequest) {
  await connection();
  const key = check(request, "put");
  if (!key) return new Response("Forbidden", { status: 403 });
  const body = Buffer.from(await request.arrayBuffer());
  // Like a real object store: accept up to the largest allowed size; the app checks the rest.
  if (body.length > maxBytes + 1024) return new Response("Too large", { status: 413 });
  await getStorage().put(key, body, request.headers.get("content-type") ?? "application/octet-stream");
  return new Response(null, { status: 200 });
}

const types: Record<string, string> = { jpg: "image/jpeg", webp: "image/webp" };

export async function GET(request: NextRequest) {
  await connection();
  const key = check(request, "get");
  if (!key) return new Response("Forbidden", { status: 403 });
  try {
    const data = await readFile(localPath(key));
    const name = request.nextUrl.searchParams.get("name");
    return new Response(data, {
      headers: {
        "Content-Type": types[key.split(".").pop() ?? ""] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=300",
        ...(name
          ? { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` }
          : {}),
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
