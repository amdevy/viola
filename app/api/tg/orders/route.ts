import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, tgAuth } from "@/lib/tg-api";

export const dynamic = "force-dynamic";

/** Which orders each Mini App tab shows. "new" = still waiting for the owner. */
const FILTERS: Record<string, string[] | null> = {
  new: ["pending", "paid"],
  work: ["processing"],
  shipped: ["shipped"],
  all: null,
};

export async function GET(req: NextRequest) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;

  const filter = req.nextUrl.searchParams.get("filter") ?? "new";
  const statuses = filter in FILTERS ? FILTERS[filter] : FILTERS.new;

  let query = auth.db
    .from("orders")
    .select(
      "id, status, customer_name, customer_phone, city, nova_poshta_address, total, paid_amount, payment_type, notes, created_at, order_items(id, quantity, price, product:products(name, images))"
    )
    .order("created_at", { ascending: false })
    .limit(60);
  if (statuses) query = query.in("status", statuses);

  const { data, error } = await query;
  if (error) {
    console.error("tg/orders: list failed", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ orders: data }, NO_STORE);
}
