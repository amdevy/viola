import type { InlineKeyboard } from "@/lib/telegram";
import type { OrderStatus } from "@/types";

/** Ukrainian labels, the same words the admin panel uses. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Очікує",
  paid: "Оплачено",
  processing: "Обробляється",
  shipped: "Відправлено",
  delivered: "Доставлено",
  cancelled: "Скасовано",
};

/**
 * Buttons under an order message. callback_data is capped at 64 bytes, so a
 * one-letter action plus the full order uuid: `o:<action>:<uuid>`.
 *  p/s/d — set processing / shipped / delivered
 *  x     — ask to cancel (shows the confirm row; nothing changes yet)
 *  X     — cancel, confirmed
 *  b     — back from the confirm row
 */
export type OrderAction = "p" | "s" | "d" | "x" | "X" | "b";

const ACTION_STATUS: Partial<Record<OrderAction, OrderStatus>> = {
  p: "processing",
  s: "shipped",
  d: "delivered",
  X: "cancelled",
};

export function statusForAction(action: OrderAction): OrderStatus | null {
  return ACTION_STATUS[action] ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseOrderCallback(data: unknown): { action: OrderAction; orderId: string } | null {
  if (typeof data !== "string") return null;
  const m = /^o:([psdxXb]):(.+)$/.exec(data);
  if (!m || !UUID.test(m[2])) return null;
  return { action: m[1] as OrderAction, orderId: m[2] };
}

/**
 * Opens the Mini App from any chat, the shop group included. A `web_app`
 * button only works in a private chat with the bot, so order messages carry a
 * plain t.me link instead; it needs the Mini App enabled for the bot in
 * BotFather (Bot Settings → Configure Mini App → https://<site>/tg).
 */
export const MINI_APP_LINK = process.env.TELEGRAM_MINI_APP_LINK ?? "https://t.me/Viola_Order_Bot?startapp";

export function orderKeyboard(orderId: string, current?: OrderStatus | null): InlineKeyboard {
  const btn = (label: string, action: OrderAction, status?: OrderStatus) => ({
    text: status && status === current ? `• ${label}` : label,
    callback_data: `o:${action}:${orderId}`,
  });
  return {
    inline_keyboard: [
      [btn("🔄 В обробці", "p", "processing"), btn("📦 Відправлено", "s", "shipped")],
      [btn("✅ Доставлено", "d", "delivered"), btn("❌ Скасувати", "x", "cancelled")],
      [{ text: "📱 Адмінка", url: MINI_APP_LINK }],
    ],
  };
}

export function cancelConfirmKeyboard(orderId: string): InlineKeyboard {
  return {
    inline_keyboard: [
      [
        { text: "Так, скасувати замовлення", callback_data: `o:X:${orderId}` },
        { text: "← Назад", callback_data: `o:b:${orderId}` },
      ],
    ],
  };
}

/** The line the webhook keeps at the bottom of an order message. */
export const STATUS_LINE_MARKER = "\n\n🔄 Статус: ";

type MessageEntity = { offset: number; length: number; [k: string]: unknown };

/**
 * The message text with its status line replaced. The bot reads the message
 * back as plain text plus entities (the bold labels), so editing keeps those
 * entities and drops any that belonged to the old status line.
 */
export function withStatusLine(
  text: string,
  entities: MessageEntity[] | undefined,
  line: string
): { text: string; entities: MessageEntity[] } {
  const cut = text.lastIndexOf(STATUS_LINE_MARKER);
  const base = cut === -1 ? text : text.slice(0, cut);
  const kept = (entities ?? []).filter((e) => e.offset + e.length <= base.length);
  return { text: base + STATUS_LINE_MARKER + line, entities: kept };
}
