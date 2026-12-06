"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";

const noopSubscribe = () => () => {};

/* ------------------------------------------------------------------ */
/* Telegram WebApp bridge (window.Telegram.WebApp from telegram-web-app.js) */
/* ------------------------------------------------------------------ */

type TgWebApp = {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name?: string } };
  colorScheme: "light" | "dark";
  ready(): void;
  expand(): void;
  showConfirm(message: string, cb: (ok: boolean) => void): void;
  openLink?(url: string): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: { notificationOccurred(type: "success" | "error" | "warning"): void };
};

function tg(): TgWebApp | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp ?? null;
}

function haptic(type: "success" | "error") {
  tg()?.HapticFeedback?.notificationOccurred(type);
}

function confirmTg(message: string): Promise<boolean> {
  const app = tg();
  if (!app?.showConfirm) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => app.showConfirm(message, resolve));
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
      Authorization: `tma ${tg()?.initData ?? ""}`,
    },
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `http_${res.status}`), { status: res.status });
  return body as T;
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type OrderStatus = "pending" | "paid" | "processing" | "shipped" | "delivered" | "cancelled";

type Order = {
  id: string;
  status: OrderStatus;
  customer_name: string;
  customer_phone: string;
  city: string;
  nova_poshta_address: string;
  total: number;
  paid_amount: number | null;
  payment_type: string | null;
  notes: string | null;
  created_at: string;
  order_items: { id: string; quantity: number; price: number; product: { name: string } | null }[];
};

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  price: number;
  compare_price: number | null;
  volume: string | null;
  images: string[];
  in_stock: boolean;
  is_new: boolean;
  is_bestseller: boolean;
  is_coming_soon: boolean;
  category: { name: string } | null;
};

type Product = ProductRow & {
  description: string | null;
  ingredients: string | null;
  how_to_use: string | null;
  benefits: string[];
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Очікує",
  paid: "Оплачено",
  processing: "В обробці",
  shipped: "Відправлено",
  delivered: "Доставлено",
  cancelled: "Скасовано",
};

/** Mid-tone colours that read on both Telegram's light and dark themes. */
const STATUS_COLOR: Record<OrderStatus, string> = {
  pending: "#F59E0B",
  paid: "#14B8A6",
  processing: "#3B82F6",
  shipped: "#8B5CF6",
  delivered: "#22C55E",
  cancelled: "#EF4444",
};

function StatusBadge({ status }: { status: OrderStatus }) {
  const c = STATUS_COLOR[status];
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ color: c, background: `color-mix(in srgb, ${c} 16%, transparent)` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

const uah = (n: number) => `${Number(n).toLocaleString("uk-UA")} ₴`;

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

type Tab = "orders" | "products" | "stats";

export default function TelegramAdmin() {
  // "server" until hydrated; then whether the page was opened from the bot.
  const env = useSyncExternalStore(
    noopSubscribe,
    () => (tg()?.initData ? "telegram" : "browser"),
    () => "server"
  );
  const [denied, setDenied] = useState(false);
  const [tab, setTab] = useState<Tab>("orders");
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (env !== "telegram") return;
    tg()?.ready();
    tg()?.expand();
  }, [env]);

  const onDenied = useCallback(() => setDenied(true), []);

  if (env === "server") return <Screen />;
  if (env === "browser") {
    return (
      <Screen>
        <div className="h-10" />
        <Notice title="Відкрийте через Telegram">
          Ця сторінка працює лише всередині бота магазину: надішліть боту /admin.
        </Notice>
      </Screen>
    );
  }
  if (denied) {
    return (
      <Screen>
        <div className="h-10" />
        <Notice title="Немає доступу" />
      </Screen>
    );
  }

  return (
    <Screen>
      {editingId ? (
        <ProductEditor id={editingId} onClose={() => setEditingId(null)} onDenied={onDenied} />
      ) : (
        <>
          <main className="pb-24">
            {tab === "orders" ? (
              <OrdersTab onDenied={onDenied} />
            ) : tab === "products" ? (
              <ProductsTab onOpen={setEditingId} onDenied={onDenied} />
            ) : (
              <StatsTab onDenied={onDenied} />
            )}
          </main>
          {/* Bottom tabs: within thumb reach. */}
          <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--line)] bg-[var(--card)] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["orders", "Замовлення", <IconBox key="i" />],
                  ["products", "Товари", <IconTag key="i" />],
                  ["stats", "Статистика", <IconChart key="i" />],
                ] as const
              ).map(([key, label, icon]) => (
                <button
                  key={key}
                  onClick={() => setTab(key)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-xs font-semibold transition-colors ${
                    tab === key
                      ? "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-[var(--accent)]"
                      : "text-[var(--muted)]"
                  }`}
                >
                  {icon}
                  {label}
                </button>
              ))}
            </div>
          </nav>
        </>
      )}
    </Screen>
  );
}

function Screen({ children }: { children?: React.ReactNode }) {
  return (
    <div
      className="flow-root min-h-dvh bg-[var(--bg)] text-[var(--text)]"
      style={
        {
          "--bg": "var(--tg-theme-secondary-bg-color, #F5F3EF)",
          "--card": "var(--tg-theme-bg-color, #FFFFFF)",
          "--text": "var(--tg-theme-text-color, #1A1A1A)",
          "--muted": "var(--tg-theme-hint-color, #6B6B6B)",
          "--accent": "var(--tg-theme-button-color, #A8875E)",
          "--accent-text": "var(--tg-theme-button-text-color, #FFFFFF)",
          "--line": "color-mix(in srgb, var(--tg-theme-hint-color, #6B6B6B) 25%, transparent)",
        } as React.CSSProperties
      }
    >
      {children}
    </div>
  );
}

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mx-4 rounded-2xl bg-[var(--card)] p-5 text-sm leading-relaxed">
      <h1 className="text-base font-semibold">{title}</h1>
      {children && <p className="mt-2 text-[var(--muted)]">{children}</p>}
    </div>
  );
}

function Chips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
      {options.map(([key, label]) => (
        <button
          key={key}
          onClick={() => onChange(key)}
          className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
            value === key
              ? "bg-[var(--accent)] text-[var(--accent-text)]"
              : "bg-[var(--card)] text-[var(--muted)]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function useLoad<T>(load: () => Promise<T>, deps: unknown[], onDenied: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    setLoading(true);
    setError(false);
    load()
      .then(setData)
      .catch((e: { status?: number }) => {
        if (e.status === 401) onDenied();
        else setError(true);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(reload, [reload]);
  return { data, setData, error, loading, reload };
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

const ORDER_FILTERS = [
  ["new", "Нові"],
  ["work", "В обробці"],
  ["shipped", "Відправлені"],
  ["all", "Усі"],
] as const;
type OrderFilter = (typeof ORDER_FILTERS)[number][0];

function OrdersTab({ onDenied }: { onDenied: () => void }) {
  const [filter, setFilter] = useState<OrderFilter>("new");
  const { data, setData, error, loading, reload } = useLoad(
    () => api<{ orders: Order[] }>(`/api/tg/orders?filter=${filter}`).then((r) => r.orders),
    [filter],
    onDenied
  );

  const setStatus = async (order: Order, status: OrderStatus) => {
    if (status === order.status) return;
    if (status === "cancelled" && !(await confirmTg(`Скасувати замовлення ${short(order.id)}?`))) return;
    try {
      await api(`/api/tg/orders/${order.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setData((list) => list?.map((o) => (o.id === order.id ? { ...o, status } : o)) ?? null);
      haptic("success");
    } catch {
      haptic("error");
      alert("Не вдалося змінити статус");
    }
  };

  return (
    <>
      <Chips value={filter} options={ORDER_FILTERS} onChange={setFilter} />
      {loading && !data ? (
        <Hint>Завантаження…</Hint>
      ) : error ? (
        <Hint>
          Не вдалося завантажити.{" "}
          <button className="text-[var(--accent)] underline" onClick={reload}>
            Ще раз
          </button>
        </Hint>
      ) : !data?.length ? (
        <Hint>Замовлень немає</Hint>
      ) : (
        <>
          <p className="px-5 pb-2 text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
            {data.length} {plural(data.length, "замовлення", "замовлення", "замовлень")}
          </p>
          <ul className="space-y-3 px-4">
            {data.map((o) => (
              <OrderCard key={o.id} order={o} onStatus={(s) => setStatus(o, s)} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const short = (id: string) => id.slice(0, 8).toUpperCase();

function plural(n: number, one: string, few: string, many: string) {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

function payment(o: Order): { text: string; color?: string } {
  if (o.payment_type === "card") {
    if (o.status === "pending") return { text: "Картка — не оплачено", color: STATUS_COLOR.cancelled };
    return { text: "Оплачено карткою", color: STATUS_COLOR.paid };
  }
  return { text: "Передзвонити клієнту", color: STATUS_COLOR.pending };
}

function OrderCard({ order: o, onStatus }: { order: Order; onStatus: (s: OrderStatus) => void }) {
  const [more, setMore] = useState(false);
  const paidMismatch = o.paid_amount !== null && Math.abs(Number(o.paid_amount) - Number(o.total)) >= 0.01;
  const pay = payment(o);
  // "Оплачено" is set by the payment, not by hand; it is listed only while it is the current status.
  const all: OrderStatus[] = [
    ...(o.status === "paid" ? (["paid"] as const) : (["pending"] as const)),
    "processing",
    "shipped",
    "delivered",
    "cancelled",
  ];
  const itemCount = o.order_items.reduce((n, i) => n + i.quantity, 0);

  return (
    <li
      className="overflow-hidden rounded-2xl bg-[var(--card)] shadow-sm"
      style={{ borderLeft: `4px solid ${STATUS_COLOR[o.status]}` }}
    >
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[17px] font-semibold leading-tight">{o.customer_name}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              №{short(o.id)} ·{" "}
              {new Date(o.created_at).toLocaleString("uk-UA", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          </div>
          <StatusBadge status={o.status} />
        </div>

        {/* What and how much: the first thing to check. */}
        <div className="mt-3 rounded-xl bg-[var(--bg)] p-3">
          <ul className="space-y-1.5 text-sm">
            {o.order_items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {i.product?.name ?? "—"}
                  {i.quantity > 1 && <span className="font-semibold"> × {i.quantity}</span>}
                </span>
                <span className="shrink-0 tabular-nums text-[var(--muted)]">{uah(i.price * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2.5 flex items-end justify-between gap-3 border-t border-[var(--line)] pt-2.5">
            <span className="text-xs font-semibold" style={{ color: pay.color }}>
              {pay.text}
            </span>
            <span className="text-right">
              {itemCount > 1 && <span className="mr-1.5 text-xs text-[var(--muted)]">{itemCount} шт ·</span>}
              <span className="text-lg font-bold tabular-nums">{uah(o.total)}</span>
            </span>
          </div>
        </div>

        {paidMismatch && (
          <p className="mt-2 rounded-xl p-2.5 text-sm font-medium" style={{ color: STATUS_COLOR.cancelled, background: `color-mix(in srgb, ${STATUS_COLOR.cancelled} 14%, transparent)` }}>
            ⚠️ Сплачено {uah(Number(o.paid_amount))}, а не {uah(o.total)}. Не відправляйте, перевірте платіж.
          </p>
        )}

        <div className="mt-3 space-y-2 text-sm">
          <a
            href={`tel:${o.customer_phone.replace(/[^\d+]/g, "")}`}
            className="flex items-center gap-2.5 font-medium text-[var(--accent)]"
          >
            <IconPhone />
            {o.customer_phone}
          </a>
          <p className="flex gap-2.5 text-[var(--text)]">
            <IconPin />
            <span>
              <span className="font-medium">{o.city}</span>
              <span className="text-[var(--muted)]"> · {o.nova_poshta_address}</span>
            </span>
          </p>
          {o.notes && (
            <p className="flex gap-2.5">
              <IconNote />
              <span className="italic">{o.notes}</span>
            </p>
          )}
        </div>
      </div>

      {/* Day-to-day status changes happen under the bot's messages; here it is a correction, so it stays quiet. */}
      <div className="border-t border-[var(--line)] p-3">
        <button
          onClick={() => setMore((v) => !v)}
          aria-expanded={more}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--bg)] py-2.5 text-sm font-medium text-[var(--muted)]"
        >
          Змінити статус
          <span className={`transition-transform ${more ? "rotate-180" : ""}`}>▾</span>
        </button>
        {more && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {all.map((s) => {
              const current = s === o.status;
              const c = STATUS_COLOR[s];
              return (
                <button
                  key={s}
                  disabled={current}
                  onClick={() => {
                    setMore(false);
                    onStatus(s);
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium"
                  style={
                    current
                      ? { color: c, background: `color-mix(in srgb, ${c} 16%, transparent)`, boxShadow: `inset 0 0 0 1.5px ${c}` }
                      : { background: "var(--bg)", color: s === "cancelled" ? c : undefined }
                  }
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c }} />
                  {s === "cancelled" && !current ? "Скасувати" : STATUS_LABEL[s]}
                  {current && <span className="ml-auto">✓</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </li>
  );
}

/* Small line icons, stroke follows the text colour. */
const svg = "h-[18px] w-[18px] shrink-0";
function IconPhone() {
  return (
    <svg className={svg} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}
function IconPin() {
  return (
    <svg className={`${svg} text-[var(--muted)]`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}
function IconNote() {
  return (
    <svg className={`${svg} text-[var(--muted)]`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}
function IconBox() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="m3 8 9 5 9-5M12 13v8" />
    </svg>
  );
}
function IconChart() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 3v18h18" />
      <path d="M7 15v2M12 10v7M17 6v11" />
    </svg>
  );
}
function IconTag() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z" />
      <circle cx="7" cy="7" r="1.5" />
    </svg>
  );
}

function Pill({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span
      className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ color, background: `color-mix(in srgb, ${color} 16%, transparent)` }}
    >
      {children}
    </span>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-[var(--muted)]">{children}</p>;
}

/* ------------------------------------------------------------------ */
/* Stats                                                               */
/* ------------------------------------------------------------------ */

type Summary = { orders: number; revenue: number; avg: number; cancelled: number; card: number; callback: number };
type Stats = {
  days: number;
  current: Summary;
  previous: Summary | null;
  series: { day: string; orders: number; revenue: number }[];
  top: { name: string; qty: number; revenue: number }[];
  attention: { callback: number; unpaidCard: number; toProcess: number; shipped: number };
};

const STATS_PERIODS = [
  ["1", "Сьогодні"],
  ["7", "7 днів"],
  ["30", "30 днів"],
  ["0", "Весь час"],
] as const;
type StatsPeriod = (typeof STATS_PERIODS)[number][0];

function StatsTab({ onDenied }: { onDenied: () => void }) {
  const [period, setPeriod] = useState<StatsPeriod>("7");
  const { data, error, loading, reload } = useLoad(
    () => api<Stats>(`/api/tg/stats?days=${period}`),
    [period],
    onDenied
  );

  return (
    <>
      <Chips value={period} options={STATS_PERIODS} onChange={setPeriod} />
      {loading && !data ? (
        <Hint>Завантаження…</Hint>
      ) : error || !data ? (
        <Hint>
          Не вдалося завантажити.{" "}
          <button className="text-[var(--accent)] underline" onClick={reload}>
            Ще раз
          </button>
        </Hint>
      ) : (
        <div className={`space-y-3 px-4 transition-opacity ${loading ? "opacity-50" : ""}`}>
          <RevenueCard data={data} />
          <AttentionCard a={data.attention} />
          <PaymentCard s={data.current} />
          <TopCard top={data.top} />
        </div>
      )}
    </>
  );
}

const cardCls = "rounded-2xl bg-[var(--card)] p-4 shadow-sm";

function CardTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{children}</h2>;
}

function Delta({ now, before }: { now: number; before: number }) {
  if (before === 0 && now === 0) return null;
  if (before === 0) return <span className="text-xs font-semibold" style={{ color: STATUS_COLOR.delivered }}>нове ▲</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  return (
    <span className="text-xs font-semibold" style={{ color: up ? STATUS_COLOR.delivered : STATUS_COLOR.cancelled }}>
      {up ? "▲" : "▼"} {Math.abs(pct)}%
    </span>
  );
}

function RevenueCard({ data }: { data: Stats }) {
  const { current: c, previous: p, series, days } = data;
  const max = Math.max(1, ...series.map((d) => d.revenue));
  const allTime = days === 0;
  const prevLabel = days === 1 ? "вчора" : `попередні ${days} днів`;
  // Day buckets are YYYY-MM-DD, month buckets (all time) YYYY-MM.
  const fmtDay = (d: string) =>
    d.length === 7
      ? new Date(`${d}-15T12:00:00Z`).toLocaleDateString("uk-UA", { month: "short", year: "numeric", timeZone: "UTC" })
      : new Date(`${d}T12:00:00Z`).toLocaleDateString("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <section className={cardCls}>
      <CardTitle>Виручка</CardTitle>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-bold tabular-nums">{uah(Math.round(c.revenue))}</span>
        {p && <Delta now={c.revenue} before={p.revenue} />}
      </div>
      <p className="mt-1 text-xs text-[var(--muted)]">
        {p ? `${prevLabel}: ${uah(Math.round(p.revenue))}` : `з ${fmtDay(series[0]?.day ?? "")} · по місяцях`}
      </p>

      {series.length > 1 && (
        <div className="mt-4">
          <div className="flex h-24 items-end gap-[3px]">
            {series.map((d) => (
              <div key={d.day} className="flex h-full flex-1 items-end" title={`${fmtDay(d.day)}: ${uah(d.revenue)}`}>
                <div
                  className="w-full rounded-t-[3px]"
                  style={{
                    height: d.revenue ? `${Math.max(6, (d.revenue / max) * 100)}%` : "3px",
                    background: d.revenue ? "var(--accent)" : "var(--line)",
                  }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-[var(--muted)]">
            <span>{fmtDay(series[0].day)}</span>
            <span>{allTime ? "цей місяць" : "сьогодні"}</span>
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--line)] pt-3 text-center">
        <Metric label="замовлень" value={String(c.orders)} />
        <Metric label="середній чек" value={c.avg ? uah(Math.round(c.avg)) : "—"} />
        <Metric label="скасовано" value={String(c.cancelled)} color={c.cancelled ? STATUS_COLOR.cancelled : undefined} />
      </div>
    </section>
  );
}

function Metric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <p className="text-lg font-bold tabular-nums" style={{ color }}>
        {value}
      </p>
      <p className="text-[11px] text-[var(--muted)]">{label}</p>
    </div>
  );
}

function AttentionCard({ a }: { a: Stats["attention"] }) {
  const rows = [
    { label: "Очікують · дзвінок", n: a.callback, color: STATUS_COLOR.pending },
    { label: "Очікують · картка не оплачена", n: a.unpaidCard, color: STATUS_COLOR.cancelled },
    { label: "Оплачено або в обробці", n: a.toProcess, color: STATUS_COLOR.processing },
    { label: "В дорозі", n: a.shipped, color: STATUS_COLOR.shipped },
  ];
  return (
    <section className={cardCls}>
      <CardTitle>Відкриті замовлення · за весь час</CardTitle>
      <div className="grid grid-cols-2 gap-2">
        {rows.map((r) => (
          <div
            key={r.label}
            className="rounded-xl p-3"
            style={{ background: r.n ? `color-mix(in srgb, ${r.color} 14%, transparent)` : "var(--bg)" }}
          >
            <p className="text-2xl font-bold tabular-nums" style={{ color: r.n ? r.color : "var(--muted)" }}>
              {r.n}
            </p>
            <p className="text-xs text-[var(--muted)]">{r.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function PaymentCard({ s }: { s: Summary }) {
  const total = s.card + s.callback;
  if (!total) return null;
  const cardPct = Math.round((s.card / total) * 100);
  return (
    <section className={cardCls}>
      <CardTitle>Як замовляють</CardTitle>
      <div className="flex h-3 overflow-hidden rounded-full bg-[var(--bg)]">
        <div style={{ width: `${cardPct}%`, background: STATUS_COLOR.paid }} />
        <div style={{ width: `${100 - cardPct}%`, background: STATUS_COLOR.pending }} />
      </div>
      <div className="mt-2 flex justify-between text-sm">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR.paid }} />
          Картка <b className="tabular-nums">{s.card}</b>
        </span>
        <span className="flex items-center gap-1.5">
          Дзвінок <b className="tabular-nums">{s.callback}</b>
          <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR.pending }} />
        </span>
      </div>
    </section>
  );
}

function TopCard({ top }: { top: Stats["top"] }) {
  const max = Math.max(1, ...top.map((t) => t.qty));
  return (
    <section className={cardCls}>
      <CardTitle>Топ товарів</CardTitle>
      {!top.length ? (
        <p className="text-sm text-[var(--muted)]">За цей період замовлень немає</p>
      ) : (
        <ol className="space-y-3">
          {top.map((t, i) => (
            <li key={t.name}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="min-w-0">
                  <span className="mr-1.5 font-semibold text-[var(--muted)]">{i + 1}.</span>
                  {t.name}
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{t.qty} шт</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--bg)]">
                <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${(t.qty / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Products list                                                       */
/* ------------------------------------------------------------------ */

const PRODUCT_FILTERS = [
  ["all", "Усі"],
  ["out", "Немає в наявності"],
  ["soon", "Скоро"],
  ["sale", "Зі знижкою"],
] as const;
type ProductFilter = (typeof PRODUCT_FILTERS)[number][0];

function ProductsTab({ onOpen, onDenied }: { onOpen: (id: string) => void; onDenied: () => void }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<ProductFilter>("all");
  const { data, error, loading, reload } = useLoad(
    () => api<{ products: ProductRow[] }>("/api/tg/products").then((r) => r.products),
    [],
    onDenied
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter((p) => {
      if (needle && !p.name.toLowerCase().includes(needle)) return false;
      if (filter === "out") return !p.in_stock;
      if (filter === "soon") return p.is_coming_soon;
      if (filter === "sale") return p.compare_price != null;
      return true;
    });
  }, [data, q, filter]);

  return (
    <>
      <div className="px-4 pt-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Пошук товару"
          className="w-full rounded-xl bg-[var(--card)] px-4 py-3 text-base shadow-sm outline-none placeholder:text-[var(--muted)]"
        />
      </div>
      <Chips value={filter} options={PRODUCT_FILTERS} onChange={setFilter} />
      {loading && !data ? (
        <Hint>Завантаження…</Hint>
      ) : error ? (
        <Hint>
          Не вдалося завантажити.{" "}
          <button className="text-[var(--accent)] underline" onClick={reload}>
            Ще раз
          </button>
        </Hint>
      ) : !shown.length ? (
        <Hint>Нічого не знайдено</Hint>
      ) : (
        <ul className="mx-4 divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-[var(--card)] shadow-sm">
          {shown.map((p) => (
            <li key={p.id}>
              <button onClick={() => onOpen(p.id)} className="flex w-full items-center gap-3 p-3 text-left">
                {p.images[0] ? (
                  // Originals are ~2600 px; the optimizer sends a thumbnail.
                  <Image
                    src={p.images[0]}
                    alt=""
                    width={56}
                    height={56}
                    sizes="56px"
                    className="h-14 w-14 shrink-0 rounded-xl bg-white object-contain"
                  />
                ) : (
                  <span className="h-14 w-14 shrink-0 rounded-xl bg-[var(--bg)]" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-medium">{p.name}</span>
                  <span className="mt-0.5 block text-sm font-semibold tabular-nums">
                    {uah(p.price)}
                    {p.compare_price != null && (
                      <span className="ml-1.5 text-xs text-[var(--muted)] line-through">{uah(p.compare_price)}</span>
                    )}
                  </span>
                </span>
                {/* Only the exceptions are marked; most products are in stock. */}
                {p.is_coming_soon ? (
                  <Pill color={STATUS_COLOR.pending}>скоро</Pill>
                ) : !p.in_stock ? (
                  <Pill color={STATUS_COLOR.cancelled}>немає</Pill>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Product editor                                                      */
/* ------------------------------------------------------------------ */

type Form = {
  name: string;
  price: string;
  compare_price: string;
  volume: string;
  description: string;
  ingredients: string;
  how_to_use: string;
  benefits: string;
  images: string[];
  in_stock: boolean;
  is_new: boolean;
  is_bestseller: boolean;
  is_coming_soon: boolean;
};

function toForm(p: Product): Form {
  return {
    name: p.name,
    price: String(p.price),
    compare_price: p.compare_price != null ? String(p.compare_price) : "",
    volume: p.volume ?? "",
    description: p.description ?? "",
    ingredients: p.ingredients ?? "",
    how_to_use: p.how_to_use ?? "",
    benefits: (p.benefits ?? []).join("\n"),
    images: p.images ?? [],
    in_stock: p.in_stock,
    is_new: p.is_new,
    is_bestseller: p.is_bestseller,
    is_coming_soon: p.is_coming_soon,
  };
}

/** Only the fields that changed, in the shape the API takes. */
function diff(before: Form, after: Form): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  (Object.keys(after) as (keyof Form)[]).forEach((k) => {
    if (JSON.stringify(before[k]) === JSON.stringify(after[k])) return;
    const v = after[k];
    if (k === "price" || k === "compare_price") out[k] = num(v as string);
    else if (k === "benefits")
      out[k] = (v as string)
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    else out[k] = v;
  });
  return out;
}

/** Phone photos are several MB; Vercel takes at most 4.5 MB per request. */
async function shrinkImage(file: File, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode_failed"))), "image/jpeg", 0.86)
  );
}

function ProductEditor({ id, onClose, onDenied }: { id: string; onClose: () => void; onDenied: () => void }) {
  const { data: product, error, loading } = useLoad(
    () => api<{ product: Product }>(`/api/tg/products/${id}`).then((r) => r.product),
    [id],
    onDenied
  );
  const [initial, setInitial] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (product) {
      const f = toForm(product);
      setInitial(f);
      setForm(f);
    }
  }, [product]);

  const changes = useMemo(() => (initial && form ? diff(initial, form) : {}), [initial, form]);
  const dirty = Object.keys(changes).length > 0;

  const close = useCallback(async () => {
    if (dirty && !(await confirmTg("Вийти без збереження?"))) return;
    onClose();
  }, [dirty, onClose]);

  // Telegram's own back arrow in the header.
  useEffect(() => {
    const back = tg()?.BackButton;
    if (!back) return;
    back.show();
    back.onClick(close);
    return () => {
      back.offClick(close);
      back.hide();
    };
  }, [close]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  const save = async () => {
    if (!form || !dirty) return;
    const price = Number(form.price.replace(",", "."));
    if (!form.name.trim() || !(price > 0)) {
      alert("Вкажіть назву і ціну");
      return;
    }
    const compare = form.compare_price.trim() ? Number(form.compare_price.replace(",", ".")) : null;
    if (compare != null && !(compare > price)) {
      alert("Стара ціна має бути більшою за нову (або порожньою)");
      return;
    }
    setSaving(true);
    try {
      // Price and old price travel together so the server can check them as a pair.
      const body = { ...changes };
      if ("price" in body || "compare_price" in body) Object.assign(body, { price, compare_price: compare });
      const r = await api<{ product: Product }>(`/api/tg/products/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      const f = toForm(r.product);
      setInitial(f);
      setForm(f);
      haptic("success");
    } catch {
      haptic("error");
      alert("Не вдалося зберегти");
    } finally {
      setSaving(false);
    }
  };

  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", await shrinkImage(file), "photo.jpg");
      const { url } = await api<{ url: string }>("/api/tg/upload", { method: "POST", body: fd });
      setForm((f) => (f ? { ...f, images: [...f.images, url] } : f));
    } catch {
      haptic("error");
      alert("Не вдалося завантажити фото");
    } finally {
      setUploading(false);
    }
  };

  const moveImage = (from: number, to: number) =>
    setForm((f) => {
      if (!f || to < 0 || to >= f.images.length) return f;
      const images = [...f.images];
      const [img] = images.splice(from, 1);
      images.splice(to, 0, img);
      return { ...f, images };
    });

  if (loading && !form) return <Hint>Завантаження…</Hint>;
  if (error || !form || !product)
    return (
      <Hint>
        Не вдалося відкрити товар.{" "}
        <button className="text-[var(--accent)] underline" onClick={onClose}>
          Назад
        </button>
      </Hint>
    );

  return (
    <div className="pb-28">
      <div className="flex items-center gap-2 px-4 pt-3">
        <button onClick={close} className="text-sm text-[var(--accent)]">
          ← Товари
        </button>
        {product.category?.name && (
          <span className="ml-auto truncate text-xs text-[var(--muted)]">{product.category.name}</span>
        )}
      </div>

      {/* Photos: first one is the main photo in the shop. */}
      <Section title="Фото">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {form.images.map((src, i) => (
            <div key={src} className="relative shrink-0">
              <Image src={src} alt="" width={96} height={96} sizes="96px" className="h-24 w-24 rounded-xl bg-white object-contain" />
              {i === 0 && (
                <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">головне</span>
              )}
              <div className="absolute inset-x-0 bottom-0 flex justify-between p-1">
                <IconBtn label="Ліворуч" onClick={() => moveImage(i, i - 1)} hidden={i === 0}>
                  ‹
                </IconBtn>
                <IconBtn
                  label="Видалити"
                  onClick={async () => {
                    if (await confirmTg("Прибрати це фото з товару?"))
                      set(
                        "images",
                        form.images.filter((_, j) => j !== i)
                      );
                  }}
                >
                  ✕
                </IconBtn>
                <IconBtn label="Праворуч" onClick={() => moveImage(i, i + 1)} hidden={i === form.images.length - 1}>
                  ›
                </IconBtn>
              </div>
            </div>
          ))}
          <label className="flex h-24 w-24 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--line)] text-xs text-[var(--muted)]">
            {uploading ? "Завантаження…" : (
              <>
                <span className="text-2xl leading-none">＋</span>фото
              </>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                addPhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </Section>

      <Section title="Основне">
        <Field label="Назва">
          <textarea rows={2} value={form.name} onChange={(e) => set("name", e.target.value)} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ціна, ₴">
            <input inputMode="decimal" value={form.price} onChange={(e) => set("price", e.target.value)} className={inputCls} />
          </Field>
          <Field label="Стара ціна, ₴">
            <input
              inputMode="decimal"
              value={form.compare_price}
              placeholder="без знижки"
              onChange={(e) => set("compare_price", e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>
        <Field label="Об'єм">
          <input value={form.volume} placeholder="напр. 250 мл" onChange={(e) => set("volume", e.target.value)} className={inputCls} />
        </Field>
      </Section>

      <Section title="Статус">
        <Toggle label="В наявності" checked={form.in_stock} onChange={(v) => set("in_stock", v)} />
        <Toggle label="Скоро в продажу" checked={form.is_coming_soon} onChange={(v) => set("is_coming_soon", v)} />
        <Toggle label="Новинка" checked={form.is_new} onChange={(v) => set("is_new", v)} />
        <Toggle label="Хіт продажу" checked={form.is_bestseller} onChange={(v) => set("is_bestseller", v)} />
      </Section>

      <Section title="Тексти">
        <Field label="Опис">
          <textarea rows={6} value={form.description} onChange={(e) => set("description", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Переваги — кожна з нового рядка">
          <textarea rows={4} value={form.benefits} onChange={(e) => set("benefits", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Застосування">
          <textarea rows={4} value={form.how_to_use} onChange={(e) => set("how_to_use", e.target.value)} className={inputCls} />
        </Field>
        <Field label="Склад">
          <textarea rows={4} value={form.ingredients} onChange={(e) => set("ingredients", e.target.value)} className={inputCls} />
        </Field>
        <p className="text-xs text-[var(--muted)]">
          Англійські тексти, категорію, адресу сторінки й догляд-ритуал редагуйте у веб-адмінці.
        </p>
      </Section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--line)] bg-[var(--card)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          onClick={save}
          disabled={!dirty || saving || uploading}
          className="w-full rounded-xl bg-[var(--accent)] py-3.5 text-base font-semibold text-[var(--accent-text)] disabled:opacity-40"
        >
          {saving ? "Зберігаю…" : dirty ? "Зберегти" : "Збережено"}
        </button>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-4 mt-4 space-y-3 rounded-2xl bg-[var(--card)] p-4 shadow-sm">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-[var(--muted)]">{label}</span>
      {children}
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between py-1 text-left text-base"
    >
      {label}
      <span className={`relative h-7 w-12 rounded-full transition-colors ${checked ? "bg-[var(--accent)]" : "bg-[var(--line)]"}`}>
        <span
          className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`}
        />
      </span>
    </button>
  );
}

function IconBtn({
  label,
  onClick,
  hidden,
  children,
}: {
  label: string;
  onClick: () => void;
  hidden?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`h-6 w-6 rounded-full bg-black/60 text-xs leading-none text-white ${hidden ? "invisible" : ""}`}
    >
      {children}
    </button>
  );
}
