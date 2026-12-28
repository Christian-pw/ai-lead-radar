import { NextRequest, NextResponse } from "next/server";
import { addNoteToLead, getLeadById } from "@/lib/db";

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
    const body = (await req.json()) as { content?: string; author?: string };
    const content = String(body.content || "").trim();
    if (!content) {
      return NextResponse.json({ error: "Isi catatan tidak boleh kosong." }, { status: 400 });
    }
    const note = addNoteToLead(id, content, body.author || "Anda");
    return NextResponse.json({ note }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyimpan catatan." },
      { status: 500 }
    );
  }
}
