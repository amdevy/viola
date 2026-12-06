import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, UUID_RE, tgAuth } from "@/lib/tg-api";
import type { OrderStatus } from "@/types";

const STATUSES: OrderStatus[] = ["pending", "paid", "processing", "shipped", "delivered", "cancelled"];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
  const status = body?.status as OrderStatus;
  if (!UUID_RE.test(id) || !STATUSES.includes(status)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const { data, error } = await auth.db
    .from("orders")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id, status");
  if (error || data?.length !== 1) {
    console.error("tg/orders: status update failed", id, error);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }
  return NextResponse.json({ order: data[0] }, NO_STORE);
}
