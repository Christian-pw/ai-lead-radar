import { NextRequest, NextResponse } from "next/server";
import { runRadarSearch } from "@/lib/radar-engine";
import type { LeadSource } from "@/lib/types";

export async function POST(req: NextRequest) {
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
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Radar AI gagal dijalankan." },
      { status: 500 }
    );
  }
}
