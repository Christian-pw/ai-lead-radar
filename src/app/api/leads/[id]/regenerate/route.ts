import { NextRequest, NextResponse } from "next/server";
import { getLeadById, updateLead } from "@/lib/db";
import { regenerateDraftsForLead } from "@/lib/radar-engine";
import type { MessageTone } from "@/lib/types";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const lead = getLeadById(id);
    if (!lead) {
      return NextResponse.json({ error: "Prospek tidak ditemukan." }, { status: 404 });
    }
    const body = (await req.json()) as { tone?: MessageTone };
    const tone: MessageTone = body.tone || "santai";
    const result = await regenerateDraftsForLead(lead, tone);

    const updated = updateLead(id, {
      draft_wa: result.draft_wa,
      draft_email: result.draft_email,
      draft_reply: result.draft_reply,
    });

    return NextResponse.json({ lead: updated, mode: result.mode });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal membuat ulang draf AI." },
      { status: 500 }
    );
  }
}
