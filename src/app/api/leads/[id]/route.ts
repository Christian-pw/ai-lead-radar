import { NextRequest, NextResponse } from "next/server";
import { deleteLeads, getLeadById, getNotesForLead, updateLead } from "@/lib/db";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const lead = getLeadById(id);
  if (!lead) {
    return NextResponse.json({ error: "Prospek tidak ditemukan." }, { status: 404 });
  }
  const notes = getNotesForLead(id);
  return NextResponse.json({ lead, notes });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const updated = updateLead(id, body);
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
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const deleted = deleteLeads([id]);
  return NextResponse.json({ deleted });
}
