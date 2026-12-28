import { NextRequest, NextResponse } from "next/server";
import { runRadarSearch } from "@/lib/radar-engine";
import type { LeadSource } from "@/lib/types";
import { requireAuth } from "@/lib/auth-server";
import { hydrateUserFromFirestore } from "@/lib/db";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const body = (await req.json()) as {
      days?: number;
      minScore?: number;
      minBudget?: number;
      global?: boolean;
      scheduled?: boolean;
      prompt?: string;
      source?: LeadSource | "Semua";
    };
    const prompt = String(body.prompt || "").trim();
    if (
      ![
        "Semua",
        "LinkedIn",
        "Threads",
        "X",
        "Instagram",
        "Google Maps",
        "E-Commerce",
      ].includes(body.source || "Semua") ||
      ![0, 1, 7, 30].includes(body.days ?? 0) ||
      ![body.minScore ?? 0, body.minBudget ?? 0].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ) ||
      (body.minScore || 0) > 100
    )
      return NextResponse.json(
        { error: "Filter tidak valid" },
        { status: 400 },
      );
    if (!prompt) {
      return NextResponse.json(
        {
          error:
            "Masukkan perintah pencarian atau target prospek terlebih dahulu.",
        },
        { status: 400 },
      );
    }

    const result = await runRadarSearch({
      prompt,
      filters: {
        days: body.days,
        minScore: body.minScore,
        minBudget: body.minBudget,
        global: body.global === true,
        scheduled: body.scheduled === true,
      },
      source: body.source || "Semua",
      ownerId: user.uid,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Radar AI gagal dijalankan.",
      },
      { status: 500 },
    );
  }
}
