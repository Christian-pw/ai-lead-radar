import { NextRequest, NextResponse } from "next/server";
import { getIcpProfile, updateIcpProfile } from "@/lib/db";

export async function GET() {
  return NextResponse.json({ icp: getIcpProfile() });
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const icp = updateIcpProfile(body);
    return NextResponse.json({ icp });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyimpan profil ICP." },
      { status: 500 }
    );
  }
}
