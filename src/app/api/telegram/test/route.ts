import { NextResponse } from "next/server";
import { listLeads } from "@/lib/db";
import { sendTelegramDigest } from "@/lib/radar-engine";

export async function POST() {
  const leads = listLeads();
  const result = await sendTelegramDigest(leads);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
