import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NO_STORE, UUID_RE, tgAuth } from "@/lib/tg-api";

/**
 * The fields the Mini App may change. Slug, category, English texts, hair
 * types and the care ritual stay in the web admin: they are set once when a
 * product is created and are easy to break from a phone.
 */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.trim() || null)
    .nullable();

const ProductPatch = z
  .object({
    name: z.string().trim().min(1).max(200),
    price: z.number().positive().max(1_000_000),
    compare_price: z.number().positive().max(1_000_000).nullable(),
    volume: text(50),
    description: text(20_000),
    ingredients: text(20_000),
    how_to_use: text(20_000),
    benefits: z.array(z.string().trim().min(1).max(500)).max(30),
    images: z
      .array(z.string().url().max(1000))
      .max(20)
      .refine(
        (urls) => urls.every((u) => u.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/products/`)),
        "images must live in the products bucket"
      ),
    in_stock: z.boolean(),
    is_new: z.boolean(),
    is_bestseller: z.boolean(),
    is_coming_soon: z.boolean(),
  })
  .partial()
  .strict();

const FULL_FIELDS =
  "id, slug, name, price, compare_price, volume, description, ingredients, how_to_use, benefits, images, in_stock, is_new, is_bestseller, is_coming_soon, category:categories(name)";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const { data, error } = await auth.db.from("products").select(FULL_FIELDS).eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "server_error" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ product: data }, NO_STORE);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const parsed = ProductPatch.safeParse(await req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    return NextResponse.json({ error: "bad_request", issues: parsed.error?.issues }, { status: 400 });
  }
  const patch = parsed.data;
  if (patch.price != null && patch.compare_price != null && patch.compare_price <= patch.price) {
    return NextResponse.json({ error: "compare_price_not_higher" }, { status: 400 });
  }

  const { data, error } = await auth.db.from("products").update(patch).eq("id", id).select(FULL_FIELDS);
  if (error || data?.length !== 1) {
    console.error("tg/products: update failed", id, error);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }

  // Shop pages are cached for an hour; a price or stock change from the phone
  // should show up on the next visit, not an hour later.
  revalidatePath("/[locale]/shop/[slug]", "page");
  revalidatePath("/[locale]/shop", "page");
  revalidatePath("/[locale]/shop/category/[slug]", "page");
  revalidatePath("/[locale]", "page");

  return NextResponse.json({ product: data[0] }, NO_STORE);
}
