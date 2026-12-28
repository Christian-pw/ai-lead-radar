import { NextRequest, NextResponse } from "next/server";
import { getLeadById, hydrateUserFromFirestore, updateLead } from "@/lib/db";
import { regenerateDraftsForLead } from "@/lib/radar-engine";
import type { MessageTone } from "@/lib/types";
import { requireAuth } from "@/lib/auth-server";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const { id } = await context.params;
    const lead = getLeadById(id, user.uid);
    if (!lead) {
      return NextResponse.json({ error: "Prospek tidak ditemukan." }, { status: 404 });
    }
    const body = (await req.json()) as { tone?: MessageTone };
    const tone: MessageTone = body.tone || "santai";
    const result = await regenerateDraftsForLead(lead, tone, user.uid);

    const updated = updateLead(
      id,
      {
        draft_wa: result.draft_wa,
        draft_email: result.draft_email,
        draft_reply: result.draft_reply,
      },
      user.uid
    );

    return NextResponse.json({ lead: updated, mode: result.mode });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal membuat ulang draf AI." },
      { status: 500 }
    );
  }
}
