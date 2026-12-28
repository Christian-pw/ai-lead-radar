import { NextRequest, NextResponse } from "next/server";
import { hydrateUserFromFirestore, listLeads } from "@/lib/db";
import { sendTelegramDigest } from "@/lib/radar-engine";
import { requireAuth } from "@/lib/auth-server";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  const leads = listLeads(undefined, user.uid);
  const result = await sendTelegramDigest(leads, user.uid);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
