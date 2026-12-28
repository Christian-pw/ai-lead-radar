import { NextRequest, NextResponse } from "next/server";
import { addNoteToLead, getLeadById, hydrateUserFromFirestore } from "@/lib/db";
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
    const body = (await req.json()) as { content?: string; author?: string };
    const content = String(body.content || "").trim();
    if (!content) {
      return NextResponse.json({ error: "Isi catatan tidak boleh kosong." }, { status: 400 });
    }
    const note = addNoteToLead(id, content, body.author || user.name || "Anda", user.uid);
    return NextResponse.json({ note }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyimpan catatan." },
      { status: 500 }
    );
  }
}
