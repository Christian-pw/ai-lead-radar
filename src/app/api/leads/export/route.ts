import { NextRequest, NextResponse } from "next/server";
import { hydrateUserFromFirestore, listLeads } from "@/lib/db";
import { requireAuth } from "@/lib/auth-server";

function csvCell(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  return `"${str.replace(/"/g, '""')}"`;
}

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
  const headers = [
    "Bisnis",
    "Kontak",
    "Jabatan",
    "Sumber",
    "Kota",
    "Skor AI",
    "Status",
    "Masalah Terdeteksi",
    "WhatsApp",
    "Link Kirim WA",
    "Email",
    "Website",
    "URL Sinyal",
    "Draf WhatsApp",
  ];

  const rows = [
    headers.map(csvCell).join(","),
    ...leads.map((l) => {
      const cleanWa = (l.whatsapp || "").replace(/\D/g, "");
      const waLink = cleanWa
        ? `https://wa.me/${cleanWa}?text=${encodeURIComponent(l.draft_wa)}`
        : "";
      return [
        l.company,
        l.name,
        l.role,
        l.source,
        l.city,
        l.fit_score ? `${l.fit_score}%` : "Belum dinilai",
        l.status,
        l.detected_problem,
        cleanWa ? `+${cleanWa}` : "",
        waLink,
        l.email,
        l.website_url,
        l.signal_url,
        l.draft_wa,
      ]
        .map(csvCell)
        .join(",");
    }),
  ];

  // UTF-8 BOM ensures Excel and Google Sheets render Indonesian characters cleanly
  const csvBody = `\uFEFF${rows.join("\n")}`;
  const dateStr = new Date().toISOString().slice(0, 10);

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="radarlead-prospek-${dateStr}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
