// Telegram notifications are sent with parse_mode: "HTML", so every value
// interpolated into a message must be escaped — otherwise anyone who can reach
// a notify-* endpoint can render a clickable link inside a message the owner
// trusts. Values are coerced to string first: the old per-route helper called
// .replace() directly and threw on numbers.

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export type InlineKeyboard = {
  inline_keyboard: Array<
    Array<{ text: string; callback_data?: string; web_app?: { url: string }; url?: string }>
  >;
};

/**
 * Calls a Bot API method. Returns the parsed `result`, or null on any failure
 * (logged): every caller treats Telegram as best-effort.
 */
export async function telegramApi<T = unknown>(
  method: string,
  payload: Record<string, unknown>
): Promise<T | null> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    console.error(`telegramApi(${method}): TELEGRAM_BOT_TOKEN missing`);
    return null;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
    if (!res.ok || !body?.ok) {
      console.error(`telegramApi(${method}): error`, res.status, body?.description);
      return null;
    }
    return body.result ?? (true as T);
  } catch (err) {
    console.error(`telegramApi(${method}): request failed`, err);
    return null;
  }
}

export async function sendTelegram(
  text: string,
  options: { replyMarkup?: InlineKeyboard } = {}
): Promise<boolean> {
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!process.env.TELEGRAM_BOT_TOKEN || !chatId) {
    console.error("sendTelegram: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing");
    return false;
  }
  const result = await telegramApi("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...(options.replyMarkup && { reply_markup: options.replyMarkup }),
  });
  return result !== null;
}
