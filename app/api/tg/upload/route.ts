import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { NO_STORE, tgAuth } from "@/lib/tg-api";

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
// Vercel refuses request bodies over 4.5 MB; the Mini App shrinks photos to
// ~1600 px before sending, which lands well under this.
const MAX_BYTES = 4 * 1024 * 1024;

/** Stores a product photo taken in the Mini App; returns its public URL. */
export async function POST(req: NextRequest) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !TYPES[file.type]) {
    return NextResponse.json({ error: "bad_file_type" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "too_large" }, { status: 413 });
  }

  const path = `${Date.now()}-${randomUUID().slice(0, 8)}.${TYPES[file.type]}`;
  const { error } = await auth.db.storage
    .from("products")
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type });
  if (error) {
    console.error("tg/upload: failed", error);
    return NextResponse.json({ error: "upload_failed" }, { status: 500 });
  }
  const { data } = auth.db.storage.from("products").getPublicUrl(path);
  return NextResponse.json({ url: data.publicUrl }, NO_STORE);
}
