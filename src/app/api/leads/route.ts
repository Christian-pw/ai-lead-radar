import { NextRequest, NextResponse } from "next/server";
import {
  bulkUpdateLeadStatus,
  createLead,
  deleteLeads,
  getDashboardStats,
  hydrateUserFromFirestore,
  listLeads,
  listRadarRuns,
} from "@/lib/db";
import type { LeadSource, LeadStatus } from "@/lib/types";
import { normalizeIndonesianPhone } from "@/lib/radar-engine";
import { requireAuth } from "@/lib/auth-server";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;

  await hydrateUserFromFirestore(user.uid, user.email);

  const { searchParams } = new URL(req.url);
  const tab = searchParams.get("tab") || "semua";
  const source = searchParams.get("source") || "ALL";
  const search = searchParams.get("search") || "";

  const leads = listLeads({ tab, source, search }, user.uid);
  const stats = getDashboardStats(user.uid);
  const runs = listRadarRuns(8, user.uid);

  return NextResponse.json({ leads, stats, runs });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;

  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const company = String(body.company || "").trim();
    const name = String(body.name || "").trim() || `Tim ${company}`;

    if (!company) {
      return NextResponse.json({ error: "Nama bisnis/perusahaan wajib diisi." }, { status: 400 });
    }

    const whatsapp = normalizeIndonesianPhone(String(body.whatsapp || ""));
    const detectedProblem =
      String(body.detected_problem || "").trim() ||
      "Potensi peningkatan konversi & otomasi layanan pelanggan";

    const lead = createLead(
      {
        name,
        company,
        role: String(body.role || "Pemilik Bisnis").trim(),
        source: (body.source as LeadSource) || "Google Maps",
        city: String(body.city || "Jakarta").trim(),
        signal_title: String(body.signal_title || `Prospek manual — ${company}`).trim(),
        signal_excerpt: String(body.signal_excerpt || "").trim(),
        signal_url: String(body.signal_url || "").trim(),
        website_url: String(body.website_url || "").trim(),
        detected_problem: detectedProblem,
        whatsapp,
        email: String(body.email || "").trim(),
        social_handle: String(body.social_handle || "").trim(),
        fit_score: Math.max(0, Math.min(100, Number(body.fit_score ?? 85))),
        fit_reason: String(body.fit_reason || "Ditambahkan secara manual oleh pengguna.").trim(),
        status: (body.status as LeadStatus) || "SIAP_KIRIM",
        draft_wa:
          String(body.draft_wa || "").trim() ||
          `Halo ${name} / Tim ${company}, salam kenal! Saya melihat peluang untuk membantu di bagian ${detectedProblem.toLowerCase()}. Boleh saya kirimkan demo singkat 1 menit sebagai gambaran gratis?`,
        draft_email:
          String(body.draft_email || "").trim() ||
          `Subjek: Ide singkat untuk ${company}\n\nHalo ${name},\n\nSaya tertarik berbagi demo singkat 1 menit untuk membantu ${detectedProblem.toLowerCase()}.\n\nSalam hangat.`,
        draft_reply: String(body.draft_reply || "").trim(),
        is_favorite: Boolean(body.is_favorite),
        not_fit_reason: "",
      },
      user.uid
    );

    return NextResponse.json({ lead }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal membuat prospek." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;

  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const body = (await req.json()) as { ids?: string[]; status?: LeadStatus };
    if (!Array.isArray(body.ids) || !body.status) {
      return NextResponse.json({ error: "Parameter ids dan status wajib diisi." }, { status: 400 });
    }
    const updated = bulkUpdateLeadStatus(body.ids, body.status, user.uid);
    return NextResponse.json({ updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memperbarui status." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { user } = auth;

  await hydrateUserFromFirestore(user.uid, user.email);

  try {
    const body = (await req.json()) as { ids?: string[] };
    if (!Array.isArray(body.ids)) {
      return NextResponse.json({ error: "Parameter ids wajib berupa array." }, { status: 400 });
    }
    const deleted = deleteLeads(body.ids, user.uid);
    return NextResponse.json({ deleted });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menghapus prospek." },
      { status: 500 }
    );
  }
}
