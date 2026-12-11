import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Deprecated: Telegram login verification is now handled directly by the Telegram bot
 * against the shared database, eliminating the HTTP verify attack surface.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      message:
        "این مسیر غیرفعال شده است. تأیید ورود مستقیماً توسط ربات تلگرام انجام می‌شود.",
    },
    { status: 410 }
  );
}
