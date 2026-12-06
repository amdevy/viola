import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, tgAuth } from "@/lib/tg-api";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;

  const { data, error } = await auth.db
    .from("products")
    .select("id, slug, name, price, compare_price, volume, images, in_stock, is_new, is_bestseller, is_coming_soon, category:categories(name)")
    .order("name");
  if (error) {
    console.error("tg/products: list failed", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
  return NextResponse.json({ products: data }, NO_STORE);
}
