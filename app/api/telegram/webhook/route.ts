import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { telegramApi } from "@/lib/telegram";
import { isTelegramAdmin } from "@/lib/telegram-auth";
import {
  ORDER_STATUS_LABELS,
  cancelConfirmKeyboard,
  orderKeyboard,
  parseOrderCallback,
  statusForAction,
  withStatusLine,
} from "@/lib/telegram-orders";
import type { OrderStatus } from "@/types";

type TgUser = { id: number; first_name?: string; username?: string };
type TgMessage = {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  entities?: { offset: number; length: number }[];
};
type TgUpdate = {
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; message?: TgMessage; data?: string };
};

function secretMatches(given: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function db() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

const kyivTime = () =>
  new Date().toLocaleString("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Telegram calls this for every update to the bot (set up once with
 * scripts/telegram-setup.mjs). Only Telegram knows the secret header, and only
 * the ids in TELEGRAM_ADMIN_IDS can change anything.
 *
 * Always answers 200 once the secret matches: a non-2xx makes Telegram resend
 * the same update over and over.
 */
export async function POST(req: NextRequest) {
  if (!secretMatches(req.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  try {
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message) await handleMessage(update.message);
  } catch (err) {
    console.error("telegram webhook: handler failed", err);
  }
  return NextResponse.json({ ok: true });
}

async function handleCallback(q: NonNullable<TgUpdate["callback_query"]>) {
  const answer = (text: string, alert = false) =>
    telegramApi("answerCallbackQuery", { callback_query_id: q.id, text, show_alert: alert });

  const parsed = parseOrderCallback(q.data);
  if (!parsed || !q.message) return answer("Невідома кнопка");
  if (!isTelegramAdmin(q.from.id)) return answer("Немає доступу до замовлень", true);

  const { action, orderId } = parsed;
  const target = { chat_id: q.message.chat.id, message_id: q.message.message_id };

  if (action === "x") {
    await telegramApi("editMessageReplyMarkup", { ...target, reply_markup: cancelConfirmKeyboard(orderId) });
    return answer("Підтвердіть скасування");
  }

  const supabase = db();

  if (action === "b") {
    const { data } = await supabase.from("orders").select("status").eq("id", orderId).maybeSingle();
    await telegramApi("editMessageReplyMarkup", {
      ...target,
      reply_markup: orderKeyboard(orderId, (data?.status as OrderStatus) ?? null),
    });
    return answer("");
  }

  const status = statusForAction(action);
  if (!status) return answer("Невідома кнопка");

  // .select() so a missing order is noticed: an update matching no row
  // returns no error.
  const { data, error } = await supabase
    .from("orders")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", orderId)
    .select("id");
  if (error || data?.length !== 1) {
    console.error("telegram webhook: status update failed", orderId, error);
    return answer("Не вдалося змінити статус. Спробуйте в адмінці.", true);
  }

  const who = q.from.first_name ?? q.from.username ?? "адмін";
  const line = `${ORDER_STATUS_LABELS[status]} — ${who}, ${kyivTime()}`;
  const edited = withStatusLine(q.message.text ?? "", q.message.entities, line);
  await telegramApi("editMessageText", {
    ...target,
    text: edited.text,
    entities: edited.entities,
    reply_markup: orderKeyboard(orderId, status),
  });
  return answer(`Статус: ${ORDER_STATUS_LABELS[status]}`);
}

async function handleMessage(msg: TgMessage) {
  if (msg.chat.type !== "private" || !msg.from) return;
  const command = (msg.text ?? "").trim().split(/[\s@]/)[0];

  if (command === "/id") {
    await telegramApi("sendMessage", { chat_id: msg.chat.id, text: `Ваш Telegram ID: ${msg.from.id}` });
    return;
  }

  if (command === "/start" || command === "/admin") {
    if (!isTelegramAdmin(msg.from.id)) {
      await telegramApi("sendMessage", {
        chat_id: msg.chat.id,
        text: "Вітаємо! Це службовий бот магазину Viola. Каталог: https://violamukachevo.com/shop",
      });
      return;
    }
    const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://violamukachevo.com").replace(/\/$/, "");
    await telegramApi("sendMessage", {
      chat_id: msg.chat.id,
      text: "Замовлення й товари — у кнопці нижче.",
      reply_markup: {
        inline_keyboard: [[{ text: "Відкрити адмінку", web_app: { url: `${site}/tg` } }]],
      },
    });
  }
}
