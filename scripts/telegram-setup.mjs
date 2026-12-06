#!/usr/bin/env node
/**
 * Connects the shop bot to the site, once per bot token / domain:
 *  - points the bot's webhook at <site>/api/telegram/webhook (needed for the
 *    order buttons and the /admin command);
 *  - puts an "Адмінка" menu button (opens the Mini App) into each admin's
 *    private chat with the bot.
 *
 * Reads TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, TELEGRAM_ADMIN_IDS and
 * NEXT_PUBLIC_SITE_URL from the environment, e.g.:
 *   node --env-file=.env.local scripts/telegram-setup.mjs          # shows what it would do
 *   node --env-file=.env.local scripts/telegram-setup.mjs --apply  # does it
 *
 * Note: a bot with a webhook can no longer be read with getUpdates. If some
 * other program polls this bot, it stops receiving updates.
 */

const apply = process.argv.includes("--apply");
const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://violamukachevo.com").replace(/\/$/, "");
const admins = (process.env.TELEGRAM_ADMIN_IDS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

if (!token || !secret) {
  console.error("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET");
  process.exit(1);
}
if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  console.error("TELEGRAM_WEBHOOK_SECRET may only contain A-Z a-z 0-9 _ - (Telegram's rule)");
  process.exit(1);
}

async function call(method, payload = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`${method}: ${body.description}`);
  return body.result;
}

const me = await call("getMe");
const info = await call("getWebhookInfo");
console.log(`Bot: @${me.username}`);
console.log(`Current webhook: ${info.url || "(none — the bot is not connected)"}`);

const webhookUrl = `${site}/api/telegram/webhook`;
const appUrl = `${site}/tg`;
console.log(`\nWill set webhook → ${webhookUrl}`);
console.log(`Will add "Адмінка" menu button → ${appUrl} for admins: ${admins.join(", ") || "(none)"}`);

if (!apply) {
  console.log("\nDry run. Re-run with --apply to make these changes.");
  process.exit(0);
}

await call("setWebhook", {
  url: webhookUrl,
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
  drop_pending_updates: true,
});
for (const id of admins) {
  try {
    await call("setChatMenuButton", {
      chat_id: Number(id),
      menu_button: { type: "web_app", text: "Адмінка", web_app: { url: appUrl } },
    });
  } catch (err) {
    // Telegram only knows a private chat after the person pressed Start.
    console.warn(`Menu button for ${id} not set (${err.message}). Ask them to send /start to @${me.username}, then re-run.`);
  }
}
console.log("\nDone.");
