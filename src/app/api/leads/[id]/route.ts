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
