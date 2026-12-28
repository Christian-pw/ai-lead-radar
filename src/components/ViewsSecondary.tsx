"use client";

import React, { useEffect, useState } from "react";
import type {
  AppSettings,
  DashboardStats,
  IcpProfile,
  Lead,
  MessageTone,
  RadarRun,
} from "@/lib/types";
import { authFetch } from "@/lib/firebase-client";
import {
  ArcGauge,
  ScoreTicks,
  SourceBadge,
  Sparkline,
  TrendAreaChart,
} from "./VisualWidgets";
import {
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

/* =========================================================
   1. OVERVIEW VIEW (Milkinside Luminous White Bento Style)
   ========================================================= */
export function OverviewView({
  stats,
  runs,
  onGoToLeads,
}: {
  stats: DashboardStats;
  runs: RadarRun[];
  onGoToLeads: () => void;
}) {
  const safePercent = Math.min(
    100,
    Math.round((stats.sentToday / Math.max(1, stats.dailySafeLimit)) * 100)
  );

  return (
    <div className="space-y-5">
      {/* 4-Column Unified KPI Strip */}
      <div className="grid grid-cols-1 divide-y divide-[#EAECEF] overflow-hidden rounded-2xl border border-[#EAECEF] bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="ambient-card-orange p-5">
          <p className="text-xs font-medium text-[#6B7280]">Total Prospek Aktif</p>
          <div className="mt-2.5 flex items-end justify-between gap-2">
            <div>
              <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                {stats.totalLeads}
              </span>
              <span className="ml-2 text-xs font-semibold text-[#16A34A]">
                ↗ +{stats.newToday} baru
              </span>
            </div>
            <Sparkline values={[4, 6, 5, 8, 9, 10, stats.totalLeads]} color="#F97316" />
          </div>
        </div>

        <div className="ambient-card-emerald p-5">
          <p className="text-xs font-medium text-[#6B7280]">Lolos Saringan AI (≥80%)</p>
          <div className="mt-2.5 flex items-end justify-between gap-2">
            <div>
              <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                {stats.qualifiedCount}
              </span>
              <span className="ml-2 text-xs font-medium text-[#6B7280]">
                rata-rata {stats.avgScore}%
              </span>
            </div>
            <Sparkline values={[3, 4, 5, 6, 7, 8, stats.qualifiedCount]} color="#22C55E" />
          </div>
        </div>

        <div className="ambient-card-amber p-5">
          <p className="text-xs font-medium text-[#6B7280]">Antrean Siap Kirim</p>
          <div className="mt-2.5 flex items-end justify-between gap-2">
            <div>
              <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                {stats.readyToSend}
              </span>
              <span className="ml-2 text-xs font-medium text-[#F97316]">
                menunggu klik Anda
              </span>
            </div>
            <Sparkline values={[2, 5, 3, 6, 4, 5, stats.readyToSend]} color="#F59E0B" />
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-[#6B7280]">Tingkat Balasan (Reply)</p>
          <div className="mt-2.5 flex items-end justify-between gap-2">
            <div>
              <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                {stats.replyRate}%
              </span>
              <span className="ml-2 text-xs font-medium text-[#6B7280]">
                {stats.repliedCount}/{stats.contactedCount} kontak
              </span>
            </div>
            <Sparkline values={[12, 18, 20, 22, 26, 30, stats.replyRate || 25]} color="#16A34A" />
          </div>
        </div>
      </div>

      {/* Balanced 2-Column Executive Bento Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="flex flex-col justify-between rounded-2xl border border-[#EAECEF] bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
                Tren Penemuan Prospek (7 Hari)
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Perbandingan total sinyal ditemukan vs prospek lolos skor AI ≥ 80%
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-[#6B7280]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F97316]" /> Ditemukan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" /> Lolos AI
              </span>
            </div>
          </div>

          <div className="mt-5">
            <TrendAreaChart data={stats.dailyTrend} />
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* Arc Gauge Quality Card */}
          <div className="ambient-card-orange flex flex-1 items-center justify-between gap-4 rounded-2xl border border-[#EAECEF] bg-white p-6">
            <div className="space-y-1.5">
              <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
                Kualitas Kecocokan ICP
              </h2>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Skor rata-rata prospek yang lolos saringan AI terhadap profil jasa Anda.
              </p>
              <button
                type="button"
                onClick={onGoToLeads}
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#F97316] hover:text-[#EA580C]"
              >
                Lihat daftar prospek →
              </button>
            </div>
            <ArcGauge value={stats.avgScore || 88} size={112} label="Akurasi ICP" />
          </div>

          {/* Anti-Ban Daily Safe Counter */}
          <div className="rounded-2xl border border-[#EAECEF] bg-white p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
                <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
                  Batas Aman Kirim Harian
                </h2>
              </div>
              <span className="text-sm font-semibold text-[#111827] tabular-nums">
                {stats.sentToday} / {stats.dailySafeLimit}
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#F1F3F5]">
              <div
                className={`h-full rounded-full transition-all ${
                  safePercent >= 90 ? "bg-[#EF4444]" : "bg-[#16A34A]"
                }`}
                style={{ width: `${safePercent}%` }}
              />
            </div>
            <p className="mt-2.5 text-xs text-[#6B7280]">
              Menjaga tempo kirim manual 10–15 prospek/hari agar akun WhatsApp &amp; Email Anda
              tetap 100% aman dari blokir.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Balanced 2-Column Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-stretch">
        <div className="rounded-2xl border border-[#EAECEF] bg-white p-6">
          <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
            Performa per Sumber Sinyal
          </h2>
          <div className="mt-4 divide-y divide-[#F1F3F5]">
            {stats.sourceBreakdown.map((item) => (
              <div key={item.source} className="flex items-center justify-between py-2.5">
                <SourceBadge source={item.source} />
                <div className="flex items-center gap-4">
                  <span className="text-xs text-[#6B7280] tabular-nums">
                    {item.count} prospek
                  </span>
                  <ScoreTicks score={item.avgScore} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAECEF] bg-white p-6">
          <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
            Riwayat Pemindaian Radar AI
          </h2>
          <div className="mt-4 divide-y divide-[#F1F3F5]">
            {runs.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9CA3AF]">Belum ada riwayat radar.</p>
            ) : (
              runs.slice(0, 5).map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#111827]">{r.prompt}</p>
                    <p className="mt-0.5 text-[11px] text-[#9CA3AF]">
                      {r.source} · {r.mode === "live" ? "Mode Live" : "Simulasi"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md border border-[#E5E7EB] px-2 py-0.5 text-[11px] font-semibold text-[#374151] tabular-nums">
                    {r.total_qualified}/{r.total_found} cocok
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   2. OUTREACH QUEUE VIEW (Antrean Siap Kirim Anti-Ban)
   ========================================================= */
export function OutreachQueueView({
  leads,
  stats,
  onSelectLead,
  onQuickSendWa,
}: {
  leads: Lead[];
  stats: DashboardStats;
  onSelectLead: (lead: Lead) => void;
  onQuickSendWa: (lead: Lead) => void;
}) {
  const queue = leads.filter((l) => l.status === "SIAP_KIRIM" || l.status === "BARU");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#EAECEF] bg-white p-5">
        <div>
          <h2 className="font-heading text-[16px] font-semibold text-[#111827]">
            Antrean Kirim Manual (Human-in-the-Loop)
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Semua draf di bawah sudah disiapkan AI. Cek singkat, lalu klik kirim satu per satu agar
            aman dari blokir.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-[#DCFCE7] bg-[#F0FDF4] px-3.5 py-2 text-xs font-medium text-[#15803D]">
          <ShieldCheck className="h-4 w-4" />
          <span>
            Terkirim hari ini:{" "}
            <strong className="tabular-nums">
              {stats.sentToday}/{stats.dailySafeLimit}
            </strong>
          </span>
        </div>
      </div>

      {queue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-white py-14 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-[#16A34A]" />
          <p className="mt-3 text-sm font-semibold text-[#111827]">
            Semua antrean hari ini sudah beres!
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Jalankan Radar AI lagi di menu Prospek untuk mencari calon klien baru.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-stretch">
          {queue.map((lead) => (
            <div
              key={lead.id}
              className="flex flex-col justify-between rounded-2xl border border-[#EAECEF] bg-white p-5 transition-shadow hover:shadow-sm"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-heading text-[15px] font-semibold text-[#111827]">
                      {lead.company}
                    </h3>
                    <p className="text-xs text-[#6B7280]">
                      {lead.name} · {lead.city}
                    </p>
                  </div>
                  <ScoreTicks score={lead.fit_score} />
                </div>

                <p className="text-xs font-medium text-[#374151]">{lead.detected_problem}</p>

                <div className="rounded-xl border border-[#F1F3F5] bg-[#FAFAFB] p-3 text-xs leading-relaxed text-[#4B5563] line-clamp-4">
                  {lead.draft_wa || lead.draft_email}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F1F3F5] pt-3.5">
                <SourceBadge source={lead.source} />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectLead(lead)}
                    className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
                  >
                    Edit Pesan
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickSendWa(lead)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Kirim WA
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* =========================================================
   3. TARGET & ICP PROFILE VIEW
   ========================================================= */
export function IcpProfileView({
  onShowToast,
}: {
  onShowToast: (msg: string) => void;
}) {
  const [icp, setIcp] = useState<IcpProfile | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    authFetch("/api/icp")
      .then((r) => r.json())
      .then((d) => setIcp(d.icp))
      .catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!icp) return;
    setSaving(true);
    try {
      const res = await authFetch("/api/icp", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(icp),
      });
      if (res.ok) {
        const d = await res.json();
        setIcp(d.icp);
        onShowToast("Profil Target & ICP berhasil disimpan permanen ke Firestore.");
      }
    } finally {
      setSaving(false);
    }
  }

  if (!icp) {
    return (
      <div className="rounded-2xl border border-[#EAECEF] bg-white p-8 text-center text-sm text-[#6B7280]">
        Memuat profil ICP...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-stretch">
        <div className="flex flex-col justify-between rounded-2xl border border-[#EAECEF] bg-white p-6 space-y-4">
          <div className="space-y-4">
            <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
              Identitas Bisnis &amp; Jasa Anda
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Nama Bisnis / Agensi Anda
              </label>
              <input
                type="text"
                value={icp.business_name}
                onChange={(e) => setIcp({ ...icp, business_name: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                URL Website / Portofolio
              </label>
              <input
                type="url"
                value={icp.website_url}
                onChange={(e) => setIcp({ ...icp, website_url: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Jasa / Solusi Utama yang Dijual
              </label>
              <textarea
                rows={3}
                value={icp.service_offer}
                onChange={(e) => setIcp({ ...icp, service_offer: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Gaya Bahasa Default Pesan AI
              </label>
              <select
                value={icp.tone}
                onChange={(e) => setIcp({ ...icp, tone: e.target.value as MessageTone })}
                className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              >
                <option value="santai">Santai &amp; Ramah (Cocok untuk WhatsApp UMKM)</option>
                <option value="profesional">Profesional B2B (Cocok untuk Email/LinkedIn)</option>
                <option value="singkat">Singkat &amp; Padat (2–3 kalimat langsung inti)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[#EAECEF] bg-white p-6 space-y-4">
          <div className="space-y-4">
            <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
              Kriteria Klien Ideal (ICP)
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Target Industri / Niche
              </label>
              <input
                type="text"
                value={icp.target_niche}
                onChange={(e) => setIcp({ ...icp, target_niche: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Kota / Wilayah Fokus
              </label>
              <input
                type="text"
                value={icp.target_locations}
                onChange={(e) => setIcp({ ...icp, target_locations: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Kata Kunci Sinyal Butuh Jasa (pisahkan koma)
              </label>
              <textarea
                rows={2}
                value={icp.target_keywords}
                onChange={(e) => setIcp({ ...icp, target_keywords: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Kata Kunci yang Harus Dihindari AI
              </label>
              <textarea
                rows={2}
                value={icp.avoid_keywords}
                onChange={(e) => setIcp({ ...icp, avoid_keywords: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#F97316] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#EA580C] disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {saving ? "Menyimpan..." : "Simpan Profil ICP"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

/* =========================================================
   4. SETTINGS & FREE QUOTA VIEW (Pengaturan API Rp0)
   ========================================================= */
export function SettingsView({
  settings,
  onSettingsSaved,
  onShowToast,
}: {
  settings: AppSettings;
  onSettingsSaved: (s: AppSettings) => void;
  onShowToast: (msg: string) => void;
}) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [testingTg, setTestingTg] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        const d = await res.json();
        onSettingsSaved(d.settings);
        onShowToast("Pengaturan API & batas harian tersimpan permanen di Firestore.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleTestTelegram() {
    setTestingTg(true);
    try {
      const res = await authFetch("/api/telegram/test", { method: "POST" });
      const d = await res.json();
      onShowToast(d.message || "Selesai uji Telegram.");
    } finally {
      setTestingTg(false);
    }
  }

  const serperRemaining = Math.max(0, form.serper_limit - form.serper_used);
  const serperRemainingPct = Math.min(
    100,
    Math.round((serperRemaining / Math.max(1, form.serper_limit)) * 100)
  );

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-stretch">
        {/* Left: API Keys Form */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#EAECEF] bg-white p-6 space-y-4">
          <div className="space-y-4">
            <div>
              <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
                Kunci API Gratis (Rp0 — Tersimpan Aman per Akun Google)
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Tanpa API key pun aplikasi tetap bisa dipakai di Mode Simulasi. Isi 2 kunci utama
                (Gemini + Serper) untuk beralih ke Mode Live — tersimpan otomatis di Cloud Firestore.
              </p>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-[#374151]">
                  Gemini API Key (Google AI Studio — Gratis)
                </label>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F97316] hover:underline"
                >
                  Ambil Gratis <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <input
                type="password"
                value={form.gemini_api_key}
                onChange={(e) => setForm({ ...form, gemini_api_key: e.target.value })}
                placeholder="AIza... atau AQ..."
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 font-mono text-xs text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                Model Gemini (Free Tier)
              </label>
              <select
                value={form.gemini_model}
                onChange={(e) => setForm({ ...form, gemini_model: e.target.value })}
                className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:outline-none"
              >
                <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite (Paling Hemat &amp; Cepat)</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Seimbang)</option>
                <option value="gemini-3.8-flash">gemini-3.8-flash (Analisis Paling Tajam)</option>
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-[#374151]">
                  Serper API Key (2.500 Pencarian Maps/Search Gratis)
                </label>
                <a
                  href="https://serper.dev/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F97316] hover:underline"
                >
                  Daftar Gratis <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <input
                type="password"
                value={form.serper_api_key}
                onChange={(e) => setForm({ ...form, serper_api_key: e.target.value })}
                placeholder="Masukkan Serper API Key..."
                className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2 font-mono text-xs text-[#111827] focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  Telegram Bot Token (Opsional)
                </label>
                <input
                  type="password"
                  value={form.telegram_bot_token}
                  onChange={(e) => setForm({ ...form, telegram_bot_token: e.target.value })}
                  placeholder="123456:ABC..."
                  className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#F97316] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  Telegram Chat ID
                </label>
                <input
                  type="text"
                  value={form.telegram_chat_id}
                  onChange={(e) => setForm({ ...form, telegram_chat_id: e.target.value })}
                  placeholder="Contoh: 987654321"
                  className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#F97316] focus:outline-none"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#EAECEF] bg-[#FAFAFB] p-3">
              <input
                type="checkbox"
                checked={Boolean(form.auto_telegram_digest)}
                onChange={(e) =>
                  setForm({ ...form, auto_telegram_digest: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] accent-[#F97316]"
              />
              <span className="text-xs leading-relaxed text-[#374151]">
                <strong className="text-[#111827]">Notifikasi Telegram Otomatis:</strong> Kirim
                ringkasan 5 prospek panas (skor ≥ 80%) langsung ke Telegram setiap selesai scan
                Radar Live.
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={testingTg}
              onClick={handleTestTelegram}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
            >
              <Send className="h-3.5 w-3.5" />
              {testingTg ? "Mengirim..." : "Tes Kirim Telegram"}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#F97316] px-5 py-2 text-sm font-semibold text-white hover:bg-[#EA580C] disabled:opacity-60"
            >
              {saving ? "Menyimpan..." : "Simpan Pengaturan"}
            </button>
          </div>
        </div>

        {/* Right: Connection Status & Quotas (clean 1-row-per-channel minimalist standard) */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#EAECEF] bg-white p-6 space-y-5">
          <div className="space-y-4">
            <h2 className="font-heading text-[15px] font-semibold text-[#111827]">
              Status Koneksi &amp; Monitor Kuota Gratis
            </h2>

            <div className="divide-y divide-[#F1F3F5] rounded-xl border border-[#EAECEF]">
              {[
                {
                  name: `Cloud Firestore (${settings.firestore_database_id || "radarlead-db"})`,
                  connected: Boolean(settings.has_firestore),
                },
                {
                  name: "Google Gemini AI (Free Tier)",
                  connected: Boolean(settings.has_gemini_key),
                },
                {
                  name: "Serper Google Search & Maps",
                  connected: Boolean(settings.has_serper_key),
                },
                {
                  name: "Notifikasi Bot Telegram",
                  connected: Boolean(settings.has_telegram),
                },
              ].map((ch) => (
                <div key={ch.name} className="flex items-center justify-between px-4 py-3 text-xs">
                  <span className="font-medium text-[#111827]">{ch.name}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      ch.connected
                        ? "bg-[#F0FDF4] text-[#15803D]"
                        : "bg-[#F3F4F6] text-[#6B7280]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        ch.connected ? "bg-[#16A34A]" : "bg-[#9CA3AF]"
                      }`}
                    />
                    {ch.connected ? "Terhubung (Live)" : "Mode Simulasi"}
                  </span>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[#EAECEF] bg-[#FAFAFB] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#374151]">Sisa Kuota Gratis Serper</span>
                <span className="font-semibold text-[#111827] tabular-nums">
                  {serperRemaining.toLocaleString("id-ID")} / {form.serper_limit.toLocaleString("id-ID")}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className="h-full rounded-full bg-[#F97316] transition-all"
                  style={{ width: `${serperRemainingPct}%` }}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#374151]">
                <span>Batas Aman Kirim Pesan per Hari (Anti-Ban)</span>
                <span className="font-semibold text-[#F97316] tabular-nums">
                  {form.daily_safe_limit} kontak / hari
                </span>
              </label>
              <input
                type="range"
                min={5}
                max={25}
                value={Math.min(25, Math.max(5, form.daily_safe_limit))}
                onChange={(e) =>
                  setForm({ ...form, daily_safe_limit: Number(e.target.value) })
                }
                className="w-full accent-[#F97316]"
              />
              <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                <span>5 (Sangat Aman)</span>
                <span>15 (Disarankan)</span>
                <span>25 (Maksimal)</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#FFEDD5] bg-[#FFF9F5] p-3.5 text-xs text-[#9A3412]">
            Semua prospek, catatan, profil ICP, dan API key Anda disinkronkan otomatis ke Cloud
            Firestore (<code className="font-mono">radarlead-db</code>) dan dikunci pribadi per
            akun Google, sehingga aman lintas restart Cloud Run.
          </div>
        </div>
      </div>
    </form>
  );
}
