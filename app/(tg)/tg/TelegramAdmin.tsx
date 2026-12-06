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

const STATUS_TONE: Record<OrderStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  paid: "bg-emerald-100 text-emerald-800",
  processing: "bg-sky-100 text-sky-800",
  shipped: "bg-indigo-100 text-indigo-800",
  delivered: "bg-neutral-200 text-neutral-700",
  cancelled: "bg-red-100 text-red-700",
};

const uah = (n: number) => `${Number(n).toLocaleString("uk-UA")} ₴`;

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

type Tab = "orders" | "products";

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
        <Notice title="Відкрийте через Telegram">
          Ця сторінка працює лише всередині бота магазину: надішліть боту /admin.
        </Notice>
      </Screen>
    );
  }
  if (denied) {
    return (
      <Screen>
        <Notice title="Немає доступу">
          Ваш Telegram ID: <b>{tg()?.initDataUnsafe.user?.id ?? "—"}</b>. Щоб отримати доступ, його треба додати
          до списку адмінів магазину (TELEGRAM_ADMIN_IDS).
        </Notice>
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
            ) : (
              <ProductsTab onOpen={setEditingId} onDenied={onDenied} />
            )}
          </main>
          {/* Bottom tabs: within thumb reach. */}
          <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-2 border-t border-[var(--line)] bg-[var(--card)] pb-[env(safe-area-inset-bottom)]">
            {(
              [
                ["orders", "Замовлення", "📦"],
                ["products", "Товари", "🧴"],
              ] as const
            ).map(([key, label, icon]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-xs font-medium ${
                  tab === key ? "text-[var(--accent)]" : "text-[var(--muted)]"
                }`}
              >
                <span className="text-lg leading-none">{icon}</span>
                {label}
              </button>
            ))}
          </nav>
        </>
      )}
    </Screen>
  );
}

function Screen({ children }: { children?: React.ReactNode }) {
  return (
    <div
      className="min-h-dvh bg-[var(--bg)] text-[var(--text)]"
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

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-4 mt-10 rounded-lg bg-[var(--card)] p-5 text-sm leading-relaxed">
      <h1 className="mb-2 text-base font-semibold">{title}</h1>
      <p className="text-[var(--muted)]">{children}</p>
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
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm ${
            value === key
              ? "bg-[var(--accent)] text-[var(--accent-text)]"
              : "bg-[var(--card)] text-[var(--text)]"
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
        <ul className="space-y-3 px-4">
          {data.map((o) => (
            <OrderCard key={o.id} order={o} onStatus={(s) => setStatus(o, s)} />
          ))}
        </ul>
      )}
    </>
  );
}

const short = (id: string) => id.slice(0, 8).toUpperCase();

function OrderCard({ order: o, onStatus }: { order: Order; onStatus: (s: OrderStatus) => void }) {
  const cardUnpaid = o.payment_type === "card" && o.status === "pending";
  const paidMismatch = o.paid_amount !== null && Math.abs(Number(o.paid_amount) - Number(o.total)) >= 0.01;
  const next: OrderStatus[] = ["processing", "shipped", "delivered", "cancelled"];

  return (
    <li className="rounded-lg bg-[var(--card)] p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-[var(--muted)]">
          {short(o.id)} · {new Date(o.created_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
        </span>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_TONE[o.status]}`}>
          {STATUS_LABEL[o.status]}
        </span>
      </div>

      <p className="font-semibold">{o.customer_name}</p>
      <a href={`tel:${o.customer_phone.replace(/[^\d+]/g, "")}`} className="text-sm text-[var(--accent)]">
        📞 {o.customer_phone}
      </a>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {o.city}, {o.nova_poshta_address}
      </p>

      <ul className="my-3 space-y-1 border-y border-[var(--line)] py-2 text-sm">
        {o.order_items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3">
            <span>
              {i.product?.name ?? "—"} <span className="text-[var(--muted)]">× {i.quantity}</span>
            </span>
            <span className="shrink-0">{uah(i.price * i.quantity)}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">{uah(o.total)}</span>
        <span className={cardUnpaid ? "text-red-600" : "text-[var(--muted)]"}>
          {o.payment_type === "card" ? (cardUnpaid ? "💳 картка не оплачена" : "💳 картка") : "📞 зворотній дзвінок"}
        </span>
      </div>
      {paidMismatch && (
        <p className="mt-1 text-sm font-medium text-red-600">
          Сплачено {uah(Number(o.paid_amount))} — не відправляйте, перевірте платіж
        </p>
      )}
      {o.notes && <p className="mt-2 rounded bg-[var(--bg)] p-2 text-sm">📝 {o.notes}</p>}

      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {next.map((s) => (
          <button
            key={s}
            onClick={() => onStatus(s)}
            className={`rounded py-2 text-xs font-medium ${
              o.status === s
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : s === "cancelled"
                  ? "bg-[var(--bg)] text-red-600"
                  : "bg-[var(--bg)] text-[var(--text)]"
            }`}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
    </li>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-[var(--muted)]">{children}</p>;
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
          className="w-full rounded-lg bg-[var(--card)] px-3.5 py-2.5 text-base outline-none placeholder:text-[var(--muted)]"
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
        <ul className="mx-4 divide-y divide-[var(--line)] overflow-hidden rounded-lg bg-[var(--card)]">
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
                    className="h-14 w-14 shrink-0 rounded bg-white object-contain"
                  />
                ) : (
                  <span className="h-14 w-14 shrink-0 rounded bg-[var(--bg)]" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-medium">{p.name}</span>
                  <span className="mt-0.5 block text-sm">
                    {uah(p.price)}
                    {p.compare_price != null && (
                      <span className="ml-1.5 text-xs text-[var(--muted)] line-through">{uah(p.compare_price)}</span>
                    )}
                  </span>
                </span>
                {/* Only the exceptions are marked; most products are in stock. */}
                {p.is_coming_soon ? (
                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">скоро</span>
                ) : !p.in_stock ? (
                  <span className="shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-[11px] text-red-700">немає</span>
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
              <Image src={src} alt="" width={96} height={96} sizes="96px" className="h-24 w-24 rounded bg-white object-contain" />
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
          <label className="flex h-24 w-24 shrink-0 cursor-pointer flex-col items-center justify-center rounded border border-dashed border-[var(--line)] text-xs text-[var(--muted)]">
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
          className="w-full rounded-lg bg-[var(--accent)] py-3 text-base font-semibold text-[var(--accent-text)] disabled:opacity-40"
        >
          {saving ? "Зберігаю…" : dirty ? "Зберегти" : "Збережено"}
        </button>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-4 mt-4 space-y-3 rounded-lg bg-[var(--card)] p-4">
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
