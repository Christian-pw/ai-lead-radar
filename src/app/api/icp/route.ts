import { NextRequest, NextResponse } from "next/server";
import { getIcpProfile, hydrateUserFromFirestore, updateIcpProfile } from "@/lib/db";
import { requireAuth } from "@/lib/auth-server";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  return NextResponse.json({ icp: getIcpProfile(user.uid) });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const body = await req.json();
    const icp = updateIcpProfile(body, user.uid);
    return NextResponse.json({ icp });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyimpan profil ICP." },
      { status: 500 }
    );
  }
}
