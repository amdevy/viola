import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Who may act through the bot: the order buttons in the shop chat and the
 * Mini App. A comma-separated list of numeric Telegram user ids in
 * TELEGRAM_ADMIN_IDS. Empty or missing means nobody — the Mini App and the
 * buttons write to the production database with the service role, so they
 * never fall back to "anyone who can see the chat".
 */
export function telegramAdminIds(raw = process.env.TELEGRAM_ADMIN_IDS): Set<number> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isSafeInteger(n) && n > 0)
  );
}

export function isTelegramAdmin(userId: unknown, raw?: string): boolean {
  return typeof userId === "number" && telegramAdminIds(raw).has(userId);
}

export type TelegramWebAppUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
};

/** A Mini App session lasts this long before the page must be reopened from the bot. */
const MAX_AGE_SECONDS = 24 * 60 * 60;

/**
 * Checks the `initData` string Telegram hands a Mini App and returns its user,
 * or null. This signature is the Mini App's whole login: Telegram signs the
 * data with a key derived from the bot token, so only a page opened from our
 * bot can produce it.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(
  initData: string,
  botToken: string | undefined = process.env.TELEGRAM_BOT_TOKEN,
  nowSeconds = Math.floor(Date.now() / 1000)
): TelegramWebAppUser | null {
  if (!botToken || !initData) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(dataCheckString).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || nowSeconds - authDate > MAX_AGE_SECONDS) return null;

  try {
    const user = JSON.parse(params.get("user") ?? "null") as TelegramWebAppUser | null;
    return user && typeof user.id === "number" ? user : null;
  } catch {
    return null;
  }
}

/**
 * The admin behind a Mini App API request, or null. The page sends its
 * initData as `Authorization: tma <initData>`.
 */
export function telegramAdminFromRequest(req: Request): TelegramWebAppUser | null {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("tma ")) return null;
  const user = verifyInitData(header.slice(4));
  return user && isTelegramAdmin(user.id) ? user : null;
}
