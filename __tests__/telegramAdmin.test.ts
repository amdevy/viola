import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { isTelegramAdmin, verifyInitData } from "@/lib/telegram-auth";
import { orderKeyboard, parseOrderCallback, withStatusLine, STATUS_LINE_MARKER } from "@/lib/telegram-orders";

const TOKEN = "123456:TEST-token";
const ORDER = "0f8b2c1e-1234-4abc-9def-0123456789ab";

function sign(fields: Record<string, string>, token = TOKEN) {
  const dcs = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

const now = 1_800_000_000;
const user = JSON.stringify({ id: 42, first_name: "Віола" });

describe("verifyInitData", () => {
  it("accepts data signed with the bot token", () => {
    const data = sign({ auth_date: String(now - 60), user, query_id: "AAA" });
    expect(verifyInitData(data, TOKEN, now)?.id).toBe(42);
  });

  it("rejects data signed with another token", () => {
    const data = sign({ auth_date: String(now), user }, "999:other");
    expect(verifyInitData(data, TOKEN, now)).toBeNull();
  });

  it("rejects tampered data", () => {
    const data = sign({ auth_date: String(now), user }).replace("42", "43");
    expect(verifyInitData(data, TOKEN, now)).toBeNull();
  });

  it("rejects data older than a day", () => {
    const data = sign({ auth_date: String(now - 2 * 86400), user });
    expect(verifyInitData(data, TOKEN, now)).toBeNull();
  });

  it("rejects empty input and a missing token", () => {
    expect(verifyInitData("", TOKEN, now)).toBeNull();
    expect(verifyInitData(sign({ auth_date: String(now), user }), undefined, now)).toBeNull();
  });
});

describe("isTelegramAdmin", () => {
  it("only allows listed ids, and nobody when the list is empty", () => {
    expect(isTelegramAdmin(42, "1, 42")).toBe(true);
    expect(isTelegramAdmin(7, "1, 42")).toBe(false);
    expect(isTelegramAdmin(42, "")).toBe(false);
    expect(isTelegramAdmin("42", "42")).toBe(false);
  });
});

describe("order buttons", () => {
  it("fits Telegram's 64-byte callback_data limit and round-trips", () => {
    for (const row of orderKeyboard(ORDER, "paid").inline_keyboard) {
      for (const b of row) {
        if (b.url) continue; // the "Адмінка" link row carries no callback
        expect(Buffer.byteLength(b.callback_data!)).toBeLessThanOrEqual(64);
        expect(parseOrderCallback(b.callback_data)?.orderId).toBe(ORDER);
      }
    }
  });

  it("rejects malformed callback data", () => {
    expect(parseOrderCallback("o:z:" + ORDER)).toBeNull();
    expect(parseOrderCallback("o:s:not-a-uuid")).toBeNull();
    expect(parseOrderCallback(undefined)).toBeNull();
  });

  it("replaces the status line instead of stacking them", () => {
    const first = withStatusLine("Замовлення", [{ offset: 0, length: 10 }], "Відправлено");
    const second = withStatusLine(first.text, first.entities, "Доставлено");
    expect(second.text).toBe("Замовлення" + STATUS_LINE_MARKER + "Доставлено");
    expect(second.entities).toEqual([{ offset: 0, length: 10 }]);
  });
});
