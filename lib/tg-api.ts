import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { telegramAdminFromRequest, type TelegramWebAppUser } from "@/lib/telegram-auth";

/**
 * Shared by the Mini App API routes (/api/tg/*). Every route starts with
 * `const auth = tgAuth(req); if (auth instanceof NextResponse) return auth;`
 * — the service-role client is only handed out after the Telegram signature
 * and the admin allow-list both check out.
 */
export function tgAuth(req: Request) {
  const user = telegramAdminFromRequest(req);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return { user, db: serviceClient() } as { user: TelegramWebAppUser; db: ReturnType<typeof serviceClient> };
}

function serviceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** No caching anywhere: these answers are per-admin and change on every edit. */
export const NO_STORE = { headers: { "Cache-Control": "no-store" } };
