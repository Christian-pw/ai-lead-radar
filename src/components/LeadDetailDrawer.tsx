"use client";

import React, { useEffect, useRef, useState } from "react";
import type { Lead, LeadNote, LeadStatus, MessageTone } from "@/lib/types";
import { authFetch } from "@/lib/firebase-client";
import { ArcGauge, SourceBadge, StatusBadge } from "./VisualWidgets";
import {
  Check,
  Copy,
  ExternalLink,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
  Star,
  ThumbsDown,
  X,
} from "lucide-react";

const STATUS_OPTIONS: { value: LeadStatus; label: string }[] = [
  { value: "BARU", label: "Baru" },
  { value: "SIAP_KIRIM", label: "Siap Kirim" },
  { value: "DIKONTAK", label: "Sudah Dikontak" },
  { value: "DIBALAS", label: "Dibalas" },
  { value: "MEETING", label: "Jadwal Meeting" },
  { value: "CLOSING", label: "Closing" },
  { value: "SKIP", label: "Tidak Cocok (Skip)" },
];

export function LeadDetailDrawer({
  lead,
  onClose,
  onUpdated,
  onShowToast,
}: {
  lead: Lead | null;
  onClose: () => void;
  onUpdated: (updated: Lead) => void;
  onShowToast: (msg: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeTab, setActiveTab] = useState<"pesan" | "bukti" | "catatan">("pesan");
  const [channel, setChannel] = useState<"wa" | "email" | "reply">("wa");
  const [tone, setTone] = useState<MessageTone>("santai");
  const [draftWa, setDraftWa] = useState(lead?.draft_wa || "");
  const [draftEmail, setDraftEmail] = useState(lead?.draft_email || "");
  const [draftReply, setDraftReply] = useState(lead?.draft_reply || "");
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [noteText, setNoteText] = useState("");
  const [notFitInput, setNotFitInput] = useState(lead?.not_fit_reason || "");
  const [showNotFitBox, setShowNotFitBox] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [copied, setCopied] = useState(false);

  // Open/close native <dialog> via showModal() + light-dismiss fallback when closedby isn't supported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (lead) {
      if (!dialog.open) {
        dialog.showModal();
      }

      authFetch(`/api/leads/${lead.id}`)
        .then((r) => r.json())
        .then((data) => {
          if (Array.isArray(data.notes)) setNotes(data.notes);
        })
        .catch(() => {});
    } else if (dialog.open) {
      dialog.close();
    }
  }, [lead]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };

    dialog.addEventListener("close", handleClose);

    // Fallback click-outside dismiss for browsers without closedby="any"
    let cleanupFallback: (() => void) | undefined;
    if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupFallback = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  const currentDraft =
    channel === "wa" ? draftWa : channel === "email" ? draftEmail : draftReply;

  const setCurrentDraft = (val: string) => {
    if (channel === "wa") setDraftWa(val);
    else if (channel === "email") setDraftEmail(val);
    else setDraftReply(val);
  };

  async function patchLead(patch: Partial<Lead>, successMsg?: string) {
    if (!lead) return;
    const res = await authFetch(`/api/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.lead) {
        onUpdated(data.lead);
        if (successMsg) onShowToast(successMsg);
      }
    }
  }

  async function handleSaveDraft() {
    setSavingDraft(true);
    await patchLead(
      { draft_wa: draftWa, draft_email: draftEmail, draft_reply: draftReply },
      "Draf pesan berhasil disimpan."
    );
    setSavingDraft(false);
  }

  async function handleRegenerate(nextTone: MessageTone) {
    if (!lead) return;
    setTone(nextTone);
    setRegenerating(true);
    try {
      const res = await authFetch(`/api/leads/${lead.id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tone: nextTone }),
      });
      const data = await res.json();
      if (res.ok && data.lead) {
        setDraftWa(data.lead.draft_wa);
        setDraftEmail(data.lead.draft_email);
        setDraftReply(data.lead.draft_reply);
        onUpdated(data.lead);
        onShowToast(
          data.mode === "live"
            ? `Ajakan dipilih oleh Gemini AI (gaya ${nextTone}).`
            : `Draf diperbarui dengan templat netral (gaya ${nextTone}).`
        );
      }
    } finally {
      setRegenerating(false);
    }
  }

  async function handleSendWhatsApp() {
    if (!lead) return;
    const phone = lead.whatsapp.replace(/\D/g, "");
    if (!phone) {
      onShowToast("Nomor WhatsApp tidak tersedia. Gunakan salin pesan atau kirim via Email.");
      return;
    }
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(draftWa)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    onShowToast("Setelah pesan terkirim, pilih status Sudah Dikontak.");

  }

  async function handleSendEmail() {
    if (!lead?.email) {
      onShowToast("Alamat email tidak tersedia pada prospek ini.");
      return;
    }
    const lines = draftEmail.split("\n");
    const firstLine = lines[0] || "";
    const hasSubject = firstLine.toLowerCase().startsWith("subjek:");
    const subject = hasSubject
      ? firstLine.replace(/^subjek:\s*/i, "").trim()
      : `Ide singkat untuk ${lead.company}`;
    const body = hasSubject ? lines.slice(1).join("\n").trim() : draftEmail;
    window.open(
      `mailto:${lead.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
      "_blank"
    );
    onShowToast("Setelah pesan terkirim, pilih status Sudah Dikontak.");

  }

  async function handleCopy() {
    if (!currentDraft) return;
    await navigator.clipboard.writeText(currentDraft);
    setCopied(true);
    onShowToast("Draf pesan disalin ke clipboard.");
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleMarkNotFit() {
    if (!lead) return;
    await patchLead(
      {
        status: "SKIP",
        not_fit_reason: notFitInput.trim() || "Tidak sesuai kriteria ICP",
      },
      "Ditandai Tidak Cocok — AI akan menghindari pola serupa pada radar berikutnya."
    );
    setShowNotFitBox(false);
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!lead || !noteText.trim()) return;
    const res = await authFetch(`/api/leads/${lead.id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: noteText.trim() }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.note) {
        setNotes((prev) => [data.note, ...prev]);
        setNoteText("");
      }
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="drawer-lead-title"
      className="lead-drawer"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      {lead && (
        <div className="flex h-full w-full flex-col bg-white shadow-2xl border-l border-[#EAECEF]">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#EAECEF] px-6 py-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <StatusBadge status={lead.status} />
                <SourceBadge source={lead.source} />
              </div>
              <h1
                id="drawer-lead-title"
                className="font-heading mt-2 truncate text-[19px] font-semibold text-[#111827]"
              >
                {lead.company}
              </h1>
              <p className="mt-0.5 text-sm text-[#6B7280]">
                {lead.name}
                {lead.role ? ` · ${lead.role}` : ""}
                {lead.city ? ` · ${lead.city}` : ""}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  patchLead(
                    { is_favorite: !lead.is_favorite },
                    lead.is_favorite ? "Dihapus dari favorit." : "Ditambahkan ke favorit."
                  )
                }
                aria-label="Tandai favorit"
                className={`rounded-lg border p-2 transition-colors ${
                  lead.is_favorite
                    ? "border-[#FDBA74] bg-[#FFF4EC] text-[#F97316]"
                    : "border-[#E5E7EB] bg-white text-[#6B7280] hover:bg-[#F9FAFB]"
                }`}
              >
                <Star className={`h-4 w-4 ${lead.is_favorite ? "fill-[#F97316]" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label="Tutup panel detail"
                className="rounded-lg border border-[#E5E7EB] bg-white p-2 text-[#6B7280] hover:bg-[#F9FAFB] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* Score + Problem Card (Milkinside ambient glow feel) */}
            <div className="ambient-card-orange rounded-2xl border border-[#EAECEF] bg-white p-4">
              <div className="flex items-center gap-4">
                <div className="shrink-0">
                  {lead.fit_score ? <ArcGauge
                    value={lead.fit_score}
                    size={96}
                    label="Cocok ICP"
                    color={lead.fit_score >= 85 ? "#16A34A" : "#F97316"}
                  /> : <span>Belum dinilai</span>}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Bukti dan penilaian
                  </p>
                  <p className="text-sm font-medium text-[#111827] leading-snug">
                    {lead.detected_problem}
                  </p>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    {lead.fit_reason}
                  </p>
                </div>
              </div>

              <details className="rw mt-3">
                <summary>Jadwal, nilai transaksi dan portofolio</summary>
                <form className="rrow" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void patchLead({follow_up:String(f.get("date")),deal_value:Number(f.get("amount"))},"Transaksi disimpan")}}>
                <label>Tindak lanjut<input name="date" type="date" defaultValue={lead.follow_up}/></label>
                <label>Nilai (Rp)<input type="number" name="amount" min="0" defaultValue={lead.deal_value||0}/></label>
                <button>Simpan</button></form>
                <button onClick={async()=>{
                  try{
                    const u=new URL((await (await authFetch("/api/icp")).json()).icp.website_url);
                    if(u.protocol!=="https:"||u.username||u.password||u.hostname==="portfolio-christian.vercel.app")throw Error();
                    const insert=(s:string)=>s.includes(u.href)?s:s.replace(/https:\/\/portfolio-christian\.vercel\.app\/?/gi,"").trim()+"\n\nPortofolio: "+u.href;
                    setDraftWa(insert);setDraftEmail(insert);setDraftReply(insert);onShowToast("Periksa lalu simpan draf.");
                  }catch{onShowToast("Periksa URL HTTPS di Target & ICP.")}
                }}>Sisipkan portofolio di semua draf</button>
              </details>
              {/* Status & Quick Contact Strip */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F3F5] pt-3">
                <div className="flex items-center gap-2 text-xs text-[#4B5563]">
                  <label htmlFor="drawer-status-select" className="text-[#9CA3AF] font-medium">
                    Status:
                  </label>
                  <select
                    id="drawer-status-select"
                    value={lead.status}
                    onChange={(e) =>
                      patchLead(
                        { status: e.target.value as LeadStatus },
                        "Status prospek diperbarui."
                      )
                    }
                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-[#111827] focus:border-[#F97316] focus:outline-none"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  {lead.signal_url && (
                    <a
                      href={lead.signal_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F9FAFB]"
                    >
                      Sumber Asli
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {lead.website_url && (
                    <a
                      href={lead.website_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F9FAFB]"
                    >
                      Website
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* Conceptzilla-style Drawer Tabs */}
            <div className="flex items-center gap-5 border-b border-[#EAECEF]">
              {(
                [
                  { id: "pesan", label: "Draf Pesan AI" },
                  { id: "bukti", label: "Bukti & Kontak" },
                  { id: "catatan", label: `Catatan (${notes.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`pb-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
                    activeTab === t.id
                      ? "border-[#F97316] text-[#111827]"
                      : "border-transparent text-[#6B7280] hover:text-[#111827]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tab 1: AI Outreach Draft */}
            {activeTab === "pesan" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl bg-[#F4F5F7] p-1">
                    {(
                      [
                        { id: "wa", label: "WhatsApp" },
                        { id: "email", label: "Email" },
                        { id: "reply", label: "Balas Komentar" },
                      ] as const
                    ).map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setChannel(ch.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                          channel === ch.id
                            ? "bg-white text-[#111827] shadow-xs"
                            : "text-[#6B7280] hover:text-[#111827]"
                        }`}
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(["santai", "profesional", "singkat"] as MessageTone[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        disabled={regenerating}
                        onClick={() => handleRegenerate(t)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                          tone === t
                            ? "border-[#FDBA74] bg-[#FFF4EC] text-[#EA580C]"
                            : "border-[#E5E7EB] bg-white text-[#6B7280] hover:bg-[#F9FAFB]"
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <textarea
                    rows={7}
                    value={currentDraft}
                    onChange={(e) => setCurrentDraft(e.target.value)}
                    placeholder="Draf pesan personal..."
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#FAFAFB] p-3.5 text-sm leading-relaxed text-[#111827] focus:border-[#F97316] focus:bg-white focus:outline-none"
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={regenerating}
                      onClick={() => handleRegenerate(tone)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#F97316]" />
                      {regenerating ? "Menulis ulang..." : "Buat Ulang AI"}
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
                      >
                        {copied ? (
                          <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copied ? "Tersalin" : "Salin"}
                      </button>
                      <button
                        type="button"
                        disabled={savingDraft}
                        onClick={handleSaveDraft}
                        className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F9FAFB]"
                      >
                        {savingDraft ? "Menyimpan..." : "Simpan Draf"}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Anti-Ban 1-Click Action Buttons */}
                <div className="rounded-xl border border-[#FFEDD5] bg-[#FFF9F5] p-3.5 space-y-3">
                  <p className="text-xs text-[#9A3412]">
                    <strong>Kirim Aman Anti-Ban:</strong> Pesan dibuka langsung di aplikasi WA/Email
                    Anda agar dikirim manual dengan tempo manusia (disarankan maks. 15/hari).
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSendWhatsApp}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
                    >
                      <MessageSquare className="h-4 w-4" />
                      Kirim via WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={handleSendEmail}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5 text-sm font-medium text-[#111827] hover:bg-[#F9FAFB]"
                    >
                      <Mail className="h-4 w-4 text-[#4B5563]" />
                      Email
                    </button>
                  </div>
                </div>

                {/* Mark Not a Fit feedback loop */}
                <div className="border-t border-[#F1F3F5] pt-3">
                  {!showNotFitBox ? (
                    <button
                      type="button"
                      onClick={() => setShowNotFitBox(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280] hover:text-[#DC2626]"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      Tandai &ldquo;Tidak Cocok&rdquo; (Latih Filter AI)
                    </button>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-3">
                      <label className="block text-xs font-medium text-[#991B1B]">
                        Alasan tidak cocok (akan dibaca AI di pencarian berikutnya):
                      </label>
                      <input
                        type="text"
                        value={notFitInput}
                        onChange={(e) => setNotFitInput(e.target.value)}
                        placeholder="Misal: Skala terlalu kecil / sesama kompetitor"
                        className="w-full rounded-lg border border-[#FECACA] bg-white px-3 py-1.5 text-xs text-[#111827] focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowNotFitBox(false)}
                          className="rounded-lg px-2.5 py-1 text-xs text-[#6B7280] hover:text-[#111827]"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleMarkNotFit}
                          className="rounded-lg bg-[#DC2626] px-3 py-1 text-xs font-medium text-white hover:bg-[#B91C1C]"
                        >
                          Simpan &amp; Skip
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Evidence & Contact Details */}
            {activeTab === "bukti" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#EAECEF] bg-[#FAFAFB] p-4 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Sinyal Publik Ditemukan
                  </p>
                  <p className="text-sm font-semibold text-[#111827]">{lead.signal_title}</p>
                  {lead.signal_excerpt && (
                    <blockquote className="border-l-2 border-[#F97316] pl-3 text-xs italic text-[#4B5563] leading-relaxed">
                      &ldquo;{lead.signal_excerpt}&rdquo;
                    </blockquote>
                  )}
                </div>

                <div className="divide-y divide-[#F1F3F5] rounded-xl border border-[#EAECEF] bg-white">
                  {[
                    { label: "WhatsApp / Telepon", value: lead.whatsapp ? `+${lead.whatsapp}` : "Belum tersedia" },
                    { label: "Email Bisnis", value: lead.email || "Belum tersedia" },
                    { label: "Akun Medsos", value: lead.social_handle || "—" },
                    { label: "Website", value: lead.website_url || "Belum terdeteksi" },
                    { label: "Kota / Lokasi", value: lead.city || "Indonesia" },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between px-4 py-2.5 text-xs">
                      <span className="text-[#6B7280]">{row.label}</span>
                      <span className="font-medium text-[#111827] font-mono text-[12px]">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tab 3: Notes & Activity */}
            {activeTab === "catatan" && (
              <div className="space-y-4">
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    type="text"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Tulis catatan hasil chat atau jadwal follow-up..."
                    className="flex-1 rounded-xl border border-[#E5E7EB] bg-[#FAFAFB] px-3.5 py-2 text-sm text-[#111827] focus:border-[#F97316] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Simpan catatan"
                    className="inline-flex items-center justify-center rounded-xl bg-[#F97316] px-3.5 py-2 text-white hover:bg-[#EA580C]"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>

                {notes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#E5E7EB] py-8 text-center text-xs text-[#9CA3AF]">
                    Belum ada catatan untuk prospek ini.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-[#EAECEF] bg-[#FAFAFB] p-3.5"
                      >
                        <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                          <span className="font-semibold text-[#374151]">{n.author}</span>
                          <span>
                            {new Date(n.created_at).toLocaleString("id-ID", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-[#111827] leading-relaxed">{n.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
