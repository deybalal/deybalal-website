import { Temporal } from "@js-temporal/polyfill";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleGenerate(request);
}

export async function GET(request: Request) {
  return handleGenerate(request);
}

async function handleGenerate(request: Request) {
  try {
    const url = new URL(request.url);
    const replaceParam = url.searchParams.get("replace");
    let isReplace =
      replaceParam === "yes" || replaceParam === "true" || replaceParam === "1";

    let password = url.searchParams.get("password");

    if (!password && request.method === "POST") {
      try {
        const body = await request.json();
        if (body) {
          if (body.password) password = body.password;
          if (body.replace !== undefined && !replaceParam) {
            isReplace = body.replace === true || body.replace === "yes";
          }
        }
      } catch {
        // Body might not be JSON or empty
      }
    }

    if (!password) {
      const authHeader = request.headers.get("Authorization");
      if (authHeader) {
        password = authHeader.replace(/^Bearer\s+/i, "");
      }
    }

    if (!password) {
      password = request.headers.get("x-radio-password");
    }

    if (password !== process.env.RADIO_PASSWORD) {
      return NextResponse.json(
        { success: false, message: "رمز عبور اشتباه است" },
        { status: 401 }
      );
    }

    // Target date: 00:00:00 local today (if replace=yes) or tomorrow (default)
    const now = Temporal.Now.zonedDateTimeISO();
    const targetLocal = isReplace
      ? now.toPlainDate()
      : now.toPlainDate().add({ days: 1 });

    const targetStart = targetLocal.toZonedDateTime({
      timeZone: now.timeZoneId,
      plainTime: "00:00:00",
    });

    // Convert to standard Date for Prisma
    const targetDate = new Date(targetStart.epochMilliseconds);

    // Fetch active songs
    const activeSongs = await prisma.song.findMany({
      where: {
        isActive: true,
        isDisabled: false,
      },
      select: {
        id: true,
        duration: true,
      },
    });

    if (activeSongs.length === 0) {
      return NextResponse.json(
        { success: false, message: "هیچ آهنگ فعالی یافت نشد" },
        { status: 400 }
      );
    }

    // Shuffle songs (Fisher-Yates)
    const shuffledSongs = [...activeSongs];
    for (let i = shuffledSongs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledSongs[i], shuffledSongs[j]] = [
        shuffledSongs[j],
        shuffledSongs[i],
      ];
    }

    let totalDuration = 0;
    const tracksToCreate = [];

    for (let i = 0; i < shuffledSongs.length; i++) {
      const song = shuffledSongs[i];
      tracksToCreate.push({
        songId: song.id,
        order: i,
        duration: song.duration,
        startOffset: totalDuration,
      });
      totalDuration += song.duration;

      // Stop if we exceed 24 hours (86400 seconds)
      if (totalDuration >= 86400) break;
    }

    // Delete existing playlist for that date if any
    const dayStart = new Date(targetDate);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    await prisma.radioPlaylist.deleteMany({
      where: {
        OR: [
          { date: targetDate },
          {
            date: {
              gte: dayStart,
              lt: dayEnd,
            },
          },
        ],
      },
    });

    const cutoff = new Date(
      Temporal.Now.zonedDateTimeISO()
        .subtract({ days: 5 })
        .startOfDay().epochMilliseconds
    );

    await prisma.radioPlaylist.deleteMany({
      where: {
        date: {
          lt: cutoff,
        },
      },
    });

    // Create new playlist
    const playlist = await prisma.radioPlaylist.create({
      data: {
        date: targetDate,
        startTime: targetDate,
        totalDuration,
        tracks: {
          create: tracksToCreate.map((track) => ({
            songId: track.songId,
            order: track.order,
            duration: track.duration,
            startOffset: track.startOffset,
          })),
        },
      },
      include: {
        tracks: {
          orderBy: {
            order: "asc",
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      message: isReplace
        ? `لیست پخش رادیو برای تاریخ امروز ${targetDate.toISOString().split("T")[0]} مجدداً ایجاد و جایگزین شد`
        : `لیست پخش رادیو برای تاریخ فردا ${targetDate.toISOString().split("T")[0]} ایجاد شد`,
      data: {
        id: playlist.id,
        date: playlist.date,
        startTime: playlist.startTime,
        isReplaced: isReplace,
        trackCount: playlist.tracks.length,
        totalDuration: playlist.totalDuration,
      },
    });
  } catch (error) {
    console.error("Error generating radio:", error);
    return NextResponse.json(
      { success: false, message: "خطای سرور" },
      { status: 500 }
    );
  }
}
