import { NextRequest, NextResponse } from "next/server";
import {
  deleteLeads,
  getLeadById,
  getNotesForLead,
  hydrateUserFromFirestore,
  updateLead,
} from "@/lib/db";
import { requireAuth } from "@/lib/auth-server";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  const { id } = await context.params;
  const lead = getLeadById(id, user.uid);
  if (!lead) {
    return NextResponse.json({ error: "Prospek tidak ditemukan." }, { status: 404 });
  }
  const notes = getNotesForLead(id, user.uid);
  return NextResponse.json({ lead, notes });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const { id } = await context.params;
    const body = await req.json();
    delete body.fit_score;
    delete body.fit_reason;
    delete body.published_at;
    delete body.evidence_kind;
    delete body.budget_idr;
    if (("deal_value" in body && (!Number.isSafeInteger(body.deal_value)||body.deal_value<0)) ||
        ("follow_up" in body && (typeof body.follow_up!=="string" || (body.follow_up && (!/^\d{4}-\d\d-\d\d$/.test(body.follow_up)||!Number.isFinite(Date.parse(body.follow_up)))))) ||
        ("status" in body && !["BARU","SIAP_KIRIM","DIKONTAK","DIBALAS","MEETING","CLOSING","SKIP"].includes(body.status)))
      return NextResponse.json({error:"Data transaksi tidak valid"},{status:400});
    const updated = updateLead(id, body, user.uid);
    if (!updated) {
      return NextResponse.json({ error: "Prospek tidak ditemukan." }, { status: 404 });
    }
    return NextResponse.json({ lead: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memperbarui prospek." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;
  await hydrateUserFromFirestore(user.uid, user.email);

  const { id } = await context.params;
  const deleted = deleteLeads([id], user.uid);
  return NextResponse.json({ deleted });
}
