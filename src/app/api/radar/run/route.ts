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
      prompt?: string;
      source?: LeadSource | "Semua";
    };
    const prompt = String(body.prompt || "").trim();
    if (!prompt) {
      return NextResponse.json(
        { error: "Masukkan perintah pencarian atau target prospek terlebih dahulu." },
        { status: 400 }
      );
    }

    const result = await runRadarSearch({
      prompt,
      source: body.source || "Semua",
      ownerId: user.uid,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Radar AI gagal dijalankan." },
      { status: 500 }
    );
  }
}
