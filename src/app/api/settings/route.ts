import { NextRequest, NextResponse } from "next/server";
import { getSettingsSafe, updateSettings } from "@/lib/db";

export async function GET() {
  return NextResponse.json({ settings: getSettingsSafe() });
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const settings = updateSettings(body);
    return NextResponse.json({ settings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyimpan pengaturan." },
      { status: 500 }
    );
  }
}
