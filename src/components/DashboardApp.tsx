"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AppSettings,
  DashboardStats,
  Lead,
  LeadSource,
  LeadStatus,
  RadarRun,
} from "@/lib/types";
import {
  ScoreTicks,
  SourceBadge,
  Sparkline,
  StatusBadge,
} from "./VisualWidgets";
import { LeadDetailDrawer } from "./LeadDetailDrawer";
import { AddLeadModal } from "./AddLeadModal";
import {
  IcpProfileView,
  OutreachQueueView,
  OverviewView,
  SettingsView,
} from "./ViewsSecondary";
import {
  Download,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Plus,
  Radar,
  Search,
  Send,
  Settings,
  Sparkles,
  Star,
  Target,
  Trash2,
  Users,
  X,
} from "lucide-react";

type NavPage = "overview" | "leads" | "queue" | "icp" | "settings";

const PAGE_TITLES: Record<NavPage, string> = {
  overview: "Ringkasan",
  leads: "Prospek",
  queue: "Antrean Kirim",
  icp: "Target & ICP",
  settings: "Pengaturan API",
};

const LEAD_TABS = [
  { id: "semua", label: "Semua" },
  { id: "panas", label: "Panas ≥85%" },
  { id: "favorit", label: "Favorit" },
  { id: "baru", label: "Baru" },
  { id: "siap_kirim", label: "Siap Kirim" },
  { id: "dibalas", label: "Dibalas" },
  { id: "skip", label: "Skip" },
] as const;

const SOURCES: (LeadSource | "Semua")[] = [
  "Semua",
  "Google Maps",
  "Threads",
  "X",
  "LinkedIn",
  "Instagram",
  "E-Commerce",
];

export function DashboardApp({
  initialLeads,
  initialStats,
  initialRuns,
  initialSettings,
}: {
  initialLeads: Lead[];
  initialStats: DashboardStats;
  initialRuns: RadarRun[];
  initialSettings: AppSettings;
}) {
  const [activePage, setActivePage] = useState<NavPage>("leads");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [leads, setLeads] = useState<Lead[]>(initialLeads);
  const [stats, setStats] = useState<DashboardStats>(initialStats);
  const [runs, setRuns] = useState<RadarRun[]>(initialRuns);
  const [settings, setSettings] = useState<AppSettings>(initialSettings);

  // Filters on Prospek page
  const [activeTab, setActiveTab] = useState<string>("semua");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // AI Command Bar state
  const [radarPrompt, setRadarPrompt] = useState("");
  const [radarSource, setRadarSource] = useState<LeadSource | "Semua">("Semua");
  const [runningRadar, setRunningRadar] = useState(false);

  // Selection, Drawer, Modal, Toast
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshData = useCallback(async () => {
    const res = await fetch("/api/leads");
    if (res.ok) {
      const data = await res.json();
      setLeads(data.leads || []);
      if (data.stats) setStats(data.stats);
      if (data.runs) setRuns(data.runs);
    }
    const sRes = await fetch("/api/settings");
    if (sRes.ok) {
      const sData = await sRes.json();
      if (sData.settings) setSettings(sData.settings);
    }
  }, []);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (sourceFilter !== "ALL" && l.source !== sourceFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${l.name} ${l.company} ${l.city} ${l.detected_problem} ${l.signal_title}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      switch (activeTab) {
        case "panas":
          return l.fit_score >= 85 && l.status !== "SKIP";
        case "favorit":
          return l.is_favorite;
        case "baru":
          return l.status === "BARU";
        case "siap_kirim":
          return l.status === "SIAP_KIRIM";
        case "dibalas":
          return ["DIBALAS", "MEETING", "CLOSING"].includes(l.status);
        case "skip":
          return l.status === "SKIP";
        default:
          return true;
      }
    });
  }, [leads, sourceFilter, searchQuery, activeTab]);

  async function handleRunRadar(e: React.FormEvent) {
    e.preventDefault();
    const promptToRun =
      radarPrompt.trim() ||
      "Klinik kecantikan di Jakarta Selatan belum punya website dan admin WA lambat";
    setRunningRadar(true);
    try {
      const res = await fetch("/api/radar/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptToRun, source: radarSource }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Gagal menjalankan Radar AI.");
        return;
      }
      await refreshData();
      setRadarPrompt("");
      setActiveTab("semua");
      showToast(data.notice || `${data.leads?.length || 0} prospek baru ditambahkan.`);
    } catch {
      showToast("Terjadi kesalahan jaringan saat menjalankan Radar AI.");
    } finally {
      setRunningRadar(false);
    }
  }

  async function handleQuickSendWa(lead: Lead) {
    const phone = lead.whatsapp.replace(/\D/g, "");
    if (!phone) {
      setSelectedLead(lead);
      showToast("Nomor WA belum tersedia — buka detail untuk kirim via Email atau salin pesan.");
      return;
    }
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(lead.draft_wa)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    const res = await fetch(`/api/leads/${lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "DIKONTAK" }),
    });
    if (res.ok) {
      await refreshData();
      showToast(`WhatsApp dibuka untuk ${lead.company} & ditandai DIKONTAK.`);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (selectedIds.length === filteredLeads.length && filteredLeads.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredLeads.map((l) => l.id));
    }
  }

  async function handleBulkStatus(status: LeadStatus) {
    if (!selectedIds.length) return;
    const res = await fetch("/api/leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selectedIds, status }),
    });
    if (res.ok) {
      setSelectedIds([]);
      await refreshData();
      showToast(`Status ${selectedIds.length} prospek diperbarui ke ${status}.`);
    }
  }

  async function handleBulkDelete() {
    if (!selectedIds.length) return;
    const res = await fetch("/api/leads", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selectedIds }),
    });
    if (res.ok) {
      setSelectedIds([]);
      await refreshData();
      showToast(`${selectedIds.length} prospek dihapus.`);
    }
  }

  function handleExportCsv() {
    const target = selectedIds.length
      ? leads.filter((l) => selectedIds.includes(l.id))
      : filteredLeads;

    const headers = [
      "Bisnis",
      "Kontak",
      "Sumber",
      "Kota",
      "Skor AI",
      "Status",
      "Masalah Terdeteksi",
      "WhatsApp",
      "Email",
      "Draf WhatsApp",
    ];
    const escape = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      headers.join(","),
      ...target.map((l) =>
        [
          l.company,
          l.name,
          l.source,
          l.city,
          `${l.fit_score}%`,
          l.status,
          l.detected_problem,
          l.whatsapp,
          l.email,
          l.draft_wa,
        ]
          .map(escape)
          .join(",")
      ),
    ];

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `radarlead-prospek-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${target.length} prospek berhasil diekspor ke CSV.`);
  }

  const navItems: {
    id: NavPage;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: "overview", label: "Ringkasan", icon: LayoutDashboard },
    { id: "leads", label: "Prospek", icon: Users, badge: stats.totalLeads },
    { id: "queue", label: "Antrean Kirim", icon: Send, badge: stats.readyToSend },
    { id: "icp", label: "Target & ICP", icon: Target },
    { id: "settings", label: "Pengaturan API", icon: Settings },
  ];

  const isLiveMode = Boolean(settings.has_serper_key);

  return (
    <div className="flex min-h-screen bg-[#F7F7F9] text-[#111827]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Consistent 240px Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[240px] flex-col border-r border-[#EAECEF] bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-[#F1F3F5] px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#18181B] text-white">
              <Radar className="h-4 w-4 text-[#F97316]" />
            </div>
            <div>
              <p className="font-heading text-sm font-bold leading-none text-[#111827]">
                RadarLead AI
              </p>
              <p className="mt-0.5 text-[10px] font-medium text-[#9CA3AF]">
                Versi Gratis Rp0
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu"
            className="rounded-lg p-1 text-[#6B7280] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Links (100% consistent across all screens) */}
        <nav aria-label="Menu utama" className="flex-1 space-y-1 px-3 py-4">
          <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Menu Utama
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActivePage(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[#F97316] text-white shadow-xs"
                    : "text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${active ? "text-white" : "text-[#6B7280]"}`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-[#F3F4F6] text-[#4B5563]"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Mode & Safe Quota Indicator */}
        <div className="border-t border-[#F1F3F5] p-3.5 space-y-3">
          <button
            type="button"
            onClick={() => setActivePage("settings")}
            className="w-full rounded-xl border border-[#EAECEF] bg-[#FAFAFB] p-3 text-left transition-colors hover:border-[#FDBA74]"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#111827]">
                {isLiveMode ? "Mode Live Aktif" : "Mode Simulasi"}
              </span>
              <span
                className={`h-2 w-2 rounded-full ${
                  isLiveMode ? "bg-[#16A34A]" : "bg-[#F97316]"
                }`}
              />
            </div>
            <p className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
              Kirim aman: {stats.sentToday}/{stats.dailySafeLimit} hari ini
            </p>
          </button>

          <div className="flex items-center gap-2.5 px-1.5">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[#FFF4EC] text-xs font-bold text-[#EA580C]">
              CP
              <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#16A34A]" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#111827]">Christian</p>
              <p className="truncate text-[11px] text-[#9CA3AF]">AI Builder Workspace</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean 56px Minimalist Top Navbar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#EAECEF] bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="rounded-lg border border-[#E5E7EB] p-1.5 text-[#4B5563] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-heading text-[18px] font-semibold text-[#111827]">
              {PAGE_TITLES[activePage]}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-full border border-[#EAECEF] bg-[#FAFAFB] px-3 py-1 text-xs font-medium text-[#4B5563] sm:inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLiveMode ? "bg-[#16A34A]" : "bg-[#F97316]"
                }`}
              />
              {isLiveMode ? "API Live" : "Mode Simulasi Rp0"}
            </span>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 space-y-5">
          {activePage === "overview" && (
            <OverviewView
              stats={stats}
              runs={runs}
              onGoToLeads={() => setActivePage("leads")}
            />
          )}

          {activePage === "queue" && (
            <OutreachQueueView
              leads={leads}
              stats={stats}
              onSelectLead={(l) => setSelectedLead(l)}
              onQuickSendWa={handleQuickSendWa}
            />
          )}

          {activePage === "icp" && <IcpProfileView onShowToast={showToast} />}

          {activePage === "settings" && (
            <SettingsView
              settings={settings}
              onSettingsSaved={(s) => setSettings(s)}
              onShowToast={showToast}
            />
          )}

          {activePage === "leads" && (
            <div className="space-y-5">
              {/* Milkinside-inspired AI Natural Language Radar Bar */}
              <form
                onSubmit={handleRunRadar}
                className="ambient-ai-bar rounded-2xl border border-[#EAECEF] bg-white p-3.5 shadow-[0_6px_24px_rgba(17,24,39,0.03)]"
              >
                <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
                  <div className="flex flex-1 items-center gap-2.5 rounded-xl border border-[#EAECEF] bg-[#FAFAFB] px-3.5 py-2.5 focus-within:border-[#F97316] focus-within:bg-white">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#F97316]" />
                    <input
                      type="text"
                      value={radarPrompt}
                      onChange={(e) => setRadarPrompt(e.target.value)}
                      placeholder="Ketik target prospek, misal: Klinik kecantikan Jakarta Selatan belum punya website..."
                      className="w-full bg-transparent text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Pilih sumber radar"
                      value={radarSource}
                      onChange={(e) =>
                        setRadarSource(e.target.value as LeadSource | "Semua")
                      }
                      className="rounded-xl border border-[#EAECEF] bg-white px-3 py-2.5 text-xs font-medium text-[#374151] focus:border-[#F97316] focus:outline-none"
                    >
                      {SOURCES.map((s) => (
                        <option key={s} value={s}>
                          Sumber: {s}
                        </option>
                      ))}
                    </select>

                    <button
                      type="submit"
                      disabled={runningRadar}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Radar className={`h-4 w-4 ${runningRadar ? "animate-spin" : ""}`} />
                      {runningRadar ? "Memindai..." : "Jalankan Radar AI"}
                    </button>
                  </div>
                </div>
              </form>

              {/* Conceptzilla 4-Column Hairline KPI Strip */}
              <div className="grid grid-cols-1 divide-y divide-[#EAECEF] overflow-hidden rounded-2xl border border-[#EAECEF] bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
                <div className="ambient-card-orange p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#6B7280]">Prospek Baru (24 Jam)</p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div>
                      <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                        {stats.newToday}
                      </span>
                      <span className="ml-2 text-xs font-semibold text-[#16A34A]">↗ +18%</span>
                    </div>
                    <Sparkline values={[2, 4, 3, 5, 4, 6, Math.max(stats.newToday, 3)]} />
                  </div>
                </div>

                <div className="ambient-card-emerald p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#6B7280]">Lolos Saringan AI ≥80%</p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div>
                      <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                        {stats.qualifiedCount}
                      </span>
                      <span className="ml-2 text-xs font-medium text-[#6B7280]">
                        avg {stats.avgScore}%
                      </span>
                    </div>
                    <Sparkline values={[4, 5, 5, 7, 7, 8, stats.qualifiedCount]} color="#22C55E" />
                  </div>
                </div>

                <div className="ambient-card-amber p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#6B7280]">Siap Kirim Hari Ini</p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div>
                      <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                        {stats.readyToSend}
                      </span>
                      <span className="ml-2 text-xs font-medium text-[#F97316]">draf siap</span>
                    </div>
                    <Sparkline values={[1, 3, 2, 4, 3, 5, stats.readyToSend]} color="#F59E0B" />
                  </div>
                </div>

                <div className="p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#6B7280]">Tingkat Balasan</p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div>
                      <span className="text-2xl font-semibold text-[#111827] tabular-nums">
                        {stats.replyRate}%
                      </span>
                      <span className="ml-2 text-xs font-medium text-[#6B7280]">
                        {stats.repliedCount}/{stats.contactedCount}
                      </span>
                    </div>
                    <Sparkline values={[10, 15, 18, 22, 24, 28, stats.replyRate || 25]} color="#16A34A" />
                  </div>
                </div>
              </div>

              {/* Unified Lead Table Card */}
              <section className="overflow-hidden rounded-2xl border border-[#EAECEF] bg-white">
                {/* Conceptzilla View Tabs */}
                <div className="flex items-center gap-5 overflow-x-auto overflow-y-hidden border-b border-[#EAECEF] px-5 pt-3">
                  {LEAD_TABS.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`whitespace-nowrap border-b-2 pb-3 text-sm font-medium transition-colors ${
                          active
                            ? "border-[#F97316] text-[#111827]"
                            : "border-transparent text-[#6B7280] hover:text-[#111827]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Search, Filter & Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F5] px-5 py-3.5">
                  <div className="flex flex-1 flex-wrap items-center gap-2.5">
                    <div className="relative min-w-[220px] flex-1 max-w-sm">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari bisnis, kontak, kota, atau masalah..."
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#FAFAFB] py-1.5 pl-8.5 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#F97316] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <select
                      aria-label="Filter sumber prospek"
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="ALL">Semua Sumber</option>
                      {SOURCES.filter((s) => s !== "Semua").map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Ekspor CSV
                    </button>

                    <button
                      type="button"
                      onClick={() => setAddModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF4EC] px-3.5 py-1.5 text-xs font-semibold text-[#EA580C] transition-colors hover:bg-[#FFEDD5]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Prospek
                    </button>
                  </div>
                </div>

                {/* Responsive Semantic Table */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby="leads-table-caption"
                  className="lead-table-wrapper"
                >
                  <table>
                    <caption id="leads-table-caption" className="sr-only">
                      Daftar prospek calon klien hasil saringan AI Lead Radar
                    </caption>
                    <thead className="bg-[#FAFAFB]">
                      <tr className="border-b border-[#EAECEF] text-left text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                        <th className="w-10 border-b border-[#EAECEF] py-3 pl-5 pr-2">
                          <input
                            type="checkbox"
                            aria-label="Pilih semua prospek"
                            checked={
                              filteredLeads.length > 0 &&
                              selectedIds.length === filteredLeads.length
                            }
                            onChange={toggleSelectAll}
                            className="h-4 w-4 rounded border-[#D1D5DB] accent-[#F97316]"
                          />
                        </th>
                        <th className="border-b border-[#EAECEF] px-3 py-3">Prospek &amp; Bisnis</th>
                        <th className="border-b border-[#EAECEF] px-3 py-3">Sumber</th>
                        <th className="border-b border-[#EAECEF] px-3 py-3">Masalah Terdeteksi</th>
                        <th className="border-b border-[#EAECEF] px-3 py-3">Status</th>
                        <th className="border-b border-[#EAECEF] px-3 py-3">Skor AI</th>
                        <th className="border-b border-[#EAECEF] py-3 pl-3 pr-5 text-right">
                          Aksi
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[#F1F3F5] text-sm">
                      {filteredLeads.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-xs text-[#9CA3AF]">
                            Tidak ada prospek yang cocok dengan filter ini.
                          </td>
                        </tr>
                      ) : (
                        filteredLeads.map((lead) => {
                          const checked = selectedIds.includes(lead.id);
                          return (
                            <tr
                              key={lead.id}
                              onClick={() => setSelectedLead(lead)}
                              className={`cursor-pointer transition-colors hover:bg-[#FAFAFB] ${
                                checked ? "bg-[#FFF9F5]" : "bg-white"
                              }`}
                            >
                              <td
                                className="py-3.5 pl-5 pr-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  aria-label={`Pilih ${lead.company}`}
                                  checked={checked}
                                  onChange={() => toggleSelect(lead.id)}
                                  className="h-4 w-4 rounded border-[#D1D5DB] accent-[#F97316]"
                                />
                              </td>

                              <th
                                scope="row"
                                className="px-3 py-3.5 text-left font-normal"
                              >
                                <div className="flex items-center gap-2.5">
                                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F4F5F7] text-xs font-semibold text-[#374151]">
                                    {lead.company
                                      .split(" ")
                                      .slice(0, 2)
                                      .map((w) => w[0])
                                      .join("")
                                      .toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate font-semibold text-[#111827]">
                                        {lead.company}
                                      </span>
                                      {lead.is_favorite && (
                                        <Star className="h-3 w-3 shrink-0 fill-[#F97316] text-[#F97316]" />
                                      )}
                                    </div>
                                    <p className="truncate text-xs text-[#6B7280]">
                                      {lead.name} · {lead.city}
                                    </p>
                                  </div>
                                </div>
                              </th>

                              <td data-label="Sumber" className="px-3 py-3.5">
                                <SourceBadge source={lead.source} />
                              </td>

                              <td
                                data-label="Masalah"
                                className="max-w-[300px] px-3 py-3.5"
                              >
                                <p className="truncate text-xs font-medium text-[#374151]">
                                  {lead.detected_problem}
                                </p>
                                <p className="truncate text-[11px] text-[#9CA3AF]">
                                  {lead.whatsapp ? `WA +${lead.whatsapp}` : lead.email || lead.social_handle || "Cek bukti sinyal"}
                                </p>
                              </td>

                              <td data-label="Status" className="px-3 py-3.5">
                                <StatusBadge status={lead.status} />
                              </td>

                              <td data-label="Skor AI" className="px-3 py-3.5">
                                <ScoreTicks score={lead.fit_score} />
                              </td>

                              <td
                                data-label="Aksi"
                                className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleQuickSendWa(lead)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#FFF4EC] px-2.5 py-1.5 text-xs font-semibold text-[#EA580C] transition-colors hover:bg-[#F97316] hover:text-white"
                                  >
                                    <MessageSquare className="h-3.5 w-3.5" />
                                    WA
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedLead(lead)}
                                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
                                  >
                                    Detail
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Conceptzilla Signature Floating Dark Bulk-Action Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-2xl bg-[#18181B] px-4 py-2.5 text-xs text-white shadow-2xl">
          <span className="font-semibold tabular-nums pr-2 border-r border-white/15">
            Terpilih: {selectedIds.length}
          </span>
          <button
            type="button"
            onClick={() => handleBulkStatus("SIAP_KIRIM")}
            className="rounded-lg px-2.5 py-1 font-medium text-white/90 hover:bg-white/10"
          >
            Siap Kirim
          </button>
          <button
            type="button"
            onClick={() => handleBulkStatus("DIKONTAK")}
            className="rounded-lg px-2.5 py-1 font-medium text-white/90 hover:bg-white/10"
          >
            Dikontak
          </button>
          <button
            type="button"
            onClick={() => handleBulkStatus("SKIP")}
            className="rounded-lg px-2.5 py-1 font-medium text-white/90 hover:bg-white/10"
          >
            Skip
          </button>
          <button
            type="button"
            onClick={handleBulkDelete}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium text-[#FCA5A5] hover:bg-white/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="ml-1 rounded-lg bg-white px-3 py-1 font-semibold text-[#111827] hover:bg-[#F3F4F6]"
          >
            Batal
          </button>
        </div>
      )}

      {/* Slide-Over Lead Detail Drawer */}
      <LeadDetailDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onUpdated={(updated) => {
          setSelectedLead(updated);
          setLeads((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          refreshData();
        }}
        onShowToast={showToast}
      />

      {/* Add Lead Modal */}
      <AddLeadModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onCreated={() => {
          refreshData();
          showToast("Prospek baru berhasil ditambahkan.");
        }}
      />

      {/* Crisp Floating Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-white/10 bg-[#18181B] px-4 py-3 text-xs font-medium text-white shadow-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
