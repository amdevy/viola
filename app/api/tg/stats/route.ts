import { NextRequest, NextResponse } from "next/server";
import { NO_STORE, tgAuth } from "@/lib/tg-api";
import { REVENUE_STATUSES } from "@/lib/utils";

export const dynamic = "force-dynamic";

type OrderRow = { id: string; total: number; status: string; payment_type: string | null; created_at: string };
type ItemRow = { order_id: string; quantity: number; price: number; products: { name: string } | null };

const TZ = "Europe/Kyiv";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD

/** The last `n` Kyiv calendar days, oldest first, ending today. */
function lastDays(n: number): string[] {
  // Step through calendar dates at UTC noon so DST never skips or repeats a day.
  const today = new Date(`${dayKey(new Date())}T12:00:00Z`).getTime();
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(today - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

const isRevenue = (s: string) => (REVENUE_STATUSES as readonly string[]).includes(s);

/**
 * Same rules as the web admin's /admin/stats: revenue = paid, processing,
 * shipped, delivered; "orders" = everything not cancelled. Days are Kyiv days.
 * Supabase orders are the source of truth — GA misses paid card orders.
 */
export async function GET(req: NextRequest) {
  const auth = tgAuth(req);
  if (auth instanceof NextResponse) return auth;

  const raw = Number(req.nextUrl.searchParams.get("days"));
  // 0 = all time: no previous period, bars by month.
  const days = [0, 1, 7, 30].includes(raw) ? raw : 7;
  const allTime = days === 0;

  let ordersQuery = auth.db
    .from("orders")
    .select("id,total,status,payment_type,created_at")
    .order("created_at", { ascending: true });
  // Two periods back, for "compared with the previous period".
  if (!allTime) ordersQuery = ordersQuery.gte("created_at", new Date(Date.now() - (days * 2 + 1) * 86_400_000).toISOString());
  const [ordersRes, openRes] = await Promise.all([
    ordersQuery,
    auth.db.from("orders").select("status,payment_type").in("status", ["pending", "paid", "processing", "shipped"]),
  ]);
  if (ordersRes.error || openRes.error) {
    console.error("tg/stats: query failed", ordersRes.error ?? openRes.error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const orders = (ordersRes.data ?? []) as OrderRow[];
  const withDay = orders.map((o) => ({ ...o, day: dayKey(new Date(o.created_at)) }));

  let cur = withDay;
  let prev: typeof withDay | null = null;
  let buckets: { key: string; match: (day: string) => boolean }[];
  if (allTime) {
    // Calendar months from the first order to this one.
    const months: string[] = [];
    const first = withDay[0]?.day.slice(0, 7) ?? dayKey(new Date()).slice(0, 7);
    const last = dayKey(new Date()).slice(0, 7);
    let [y, m] = first.split("-").map(Number);
    for (let key = first; key <= last; ) {
      months.push(key);
      if (++m > 12) [y, m] = [y + 1, 1];
      key = `${y}-${String(m).padStart(2, "0")}`;
    }
    buckets = months.map((key) => ({ key, match: (day: string) => day.startsWith(key) }));
  } else {
    const both = lastDays(days * 2);
    const current = new Set(both.slice(-days));
    const previous = new Set(both.slice(0, -days));
    cur = withDay.filter((o) => current.has(o.day));
    prev = withDay.filter((o) => previous.has(o.day));
    buckets = [...current].map((key) => ({ key, match: (day: string) => day === key }));
  }

  const summarize = (rows: typeof cur) => {
    const earned = rows.filter((o) => isRevenue(o.status));
    const revenue = earned.reduce((s, o) => s + Number(o.total), 0);
    return {
      orders: rows.filter((o) => o.status !== "cancelled").length,
      revenue,
      avg: earned.length ? revenue / earned.length : 0,
      cancelled: rows.filter((o) => o.status === "cancelled").length,
      card: rows.filter((o) => o.status !== "cancelled" && o.payment_type === "card").length,
      callback: rows.filter((o) => o.status !== "cancelled" && o.payment_type !== "card").length,
    };
  };

  const series = buckets.map(({ key, match }) => {
    const rows = cur.filter((o) => match(o.day));
    return {
      day: key,
      orders: rows.filter((o) => o.status !== "cancelled").length,
      revenue: rows.filter((o) => isRevenue(o.status)).reduce((s, o) => s + Number(o.total), 0),
    };
  });

  // Top products: every order in the period that was not cancelled ("замовлено", not "продано").
  const activeIds = cur.filter((o) => o.status !== "cancelled").map((o) => o.id);
  let top: { name: string; qty: number; revenue: number }[] = [];
  if (activeIds.length) {
    const { data, error } = await auth.db
      .from("order_items")
      .select("order_id,quantity,price,products(name)")
      .in("order_id", activeIds);
    if (error) console.error("tg/stats: items failed", error);
    const totals = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const i of (data ?? []) as unknown as ItemRow[]) {
      const name = i.products?.name ?? "— товар видалено —";
      const e = totals.get(name) ?? { name, qty: 0, revenue: 0 };
      e.qty += i.quantity;
      e.revenue += Number(i.price) * i.quantity;
      totals.set(name, e);
    }
    top = [...totals.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 5);
  }

  // What is open right now, whatever the period.
  const open = (openRes.data ?? []) as { status: string; payment_type: string | null }[];
  const attention = {
    callback: open.filter((o) => o.status === "pending" && o.payment_type !== "card").length,
    unpaidCard: open.filter((o) => o.status === "pending" && o.payment_type === "card").length,
    toProcess: open.filter((o) => o.status === "paid" || o.status === "processing").length,
    shipped: open.filter((o) => o.status === "shipped").length,
  };

  return NextResponse.json(
    { days, current: summarize(cur), previous: prev ? summarize(prev) : null, series, top, attention },
    NO_STORE
  );
}
