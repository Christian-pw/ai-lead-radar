"use client";

import React from "react";
import type { LeadSource, LeadStatus } from "@/lib/types";
import {
  AtSign,
  Briefcase,
  Camera,
  Globe,
  MapPin,
  ShoppingBag,
} from "lucide-react";

export function Sparkline({
  values,
  color = "#F97316",
}: {
  values: number[];
  color?: string;
}) {
  if (values.length < 2) return null;
  const width = 88;
  const height = 30;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;

  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 4 - ((v - min) / range) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function ArcGauge({
  value,
  size = 112,
  label = "Rata-rata Skor",
  color = "#F97316",
}: {
  value: number;
  size?: number;
  label?: string;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 240 / 360;
  const arcLength = circumference * arcFraction;
  const dashOffset = arcLength * (1 - clamped / 100);

  return (
    <div
      className="relative inline-flex flex-col items-center justify-center"
      style={{ width: size, height: size * 0.84 }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
        aria-label={`${label}: ${clamped}%`}
      >
        <g transform={`rotate(150 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#EEF0F4"
            strokeWidth={stroke}
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeLinecap="round"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-1">
        <span className="text-[22px] font-semibold leading-none text-[#111827] tabular-nums">
          {clamped}%
        </span>
        <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-[#9CA3AF]">
          {label}
        </span>
      </div>
    </div>
  );
}

export function ScoreTicks({ score }: { score: number }) {
  if (!score) return <span className="text-xs text-gray-500">Belum dinilai</span>;
  const filled = Math.max(1, Math.min(10, Math.round(score / 10)));

  return (
    <div
      className="inline-flex items-center gap-2"
      title={`Skor kecocokan AI: ${score}%`}
    >
      <div className="inline-flex items-center gap-[2.5px]" aria-hidden="true">
        {Array.from({ length: 10 }, (_, idx) => {
          const active = idx < filled;
          let barColor = "bg-[#E5E7EB]";
          if (active) {
            if (score >= 85) {
              barColor = idx >= 7 ? "bg-[#16A34A]" : "bg-[#22C55E]";
            } else if (score >= 70) {
              barColor = "bg-[#F97316]";
            } else {
              barColor = "bg-[#F59E0B]";
            }
          }
          return (
            <span
              key={idx}
              className={`h-3.5 w-[3px] rounded-full transition-colors ${barColor}`}
            />
          );
        })}
      </div>
      <span className="text-xs font-semibold text-[#111827] tabular-nums">
        {score}%
      </span>
    </div>
  );
}

const STATUS_META: Record<
  LeadStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  BARU: {
    label: "BARU",
    dotClass: "bg-[#9CA3AF]",
    textClass: "text-[#4B5563]",
  },
  SIAP_KIRIM: {
    label: "SIAP KIRIM",
    dotClass: "bg-[#F97316]",
    textClass: "text-[#111827]",
  },
  DIKONTAK: {
    label: "DIKONTAK",
    dotClass: "bg-[#3B82F6]",
    textClass: "text-[#374151]",
  },
  DIBALAS: {
    label: "DIBALAS",
    dotClass: "bg-[#16A34A]",
    textClass: "text-[#15803D]",
  },
  MEETING: {
    label: "MEETING",
    dotClass: "bg-[#16A34A]",
    textClass: "text-[#15803D]",
  },
  CLOSING: {
    label: "CLOSING",
    dotClass: "bg-[#059669]",
    textClass: "text-[#047857]",
  },
  SKIP: {
    label: "SKIP",
    dotClass: "bg-[#D1D5DB]",
    textClass: "text-[#9CA3AF]",
  },
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  const meta = STATUS_META[status] || STATUS_META.BARU;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10px] font-semibold tracking-wide whitespace-nowrap ${meta.textClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

export function SourceBadge({ source }: { source: LeadSource }) {
  const iconProps = { className: "h-3.5 w-3.5 text-[#6B7280] shrink-0" };
  let icon = <Globe {...iconProps} />;

  if (source === "Google Maps") icon = <MapPin {...iconProps} />;
  else if (source === "Threads") icon = <AtSign {...iconProps} />;
  else if (source === "LinkedIn") icon = <Briefcase {...iconProps} />;
  else if (source === "Instagram") icon = <Camera {...iconProps} />;
  else if (source === "E-Commerce") icon = <ShoppingBag {...iconProps} />;

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#374151] whitespace-nowrap">
      {icon}
      <span>{source}</span>
    </span>
  );
}

export function TrendAreaChart({
  data,
}: {
  data: { label: string; found: number; qualified: number }[];
}) {
  if (!data.length) return null;
  const w = 520;
  const h = 175;
  const padX = 24;
  const padY = 18;
  const maxVal = Math.max(...data.map((d) => d.found), 10);

  const coords = (key: "found" | "qualified") =>
    data.map((d, i) => {
      const x = padX + (i / (data.length - 1)) * (w - padX * 2);
      const y = h - padY - (d[key] / maxVal) * (h - padY * 2);
      return { x, y, v: d[key] };
    });

  const foundPts = coords("found");
  const qualPts = coords("qualified");

  const linePath = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");

  const areaPath = (pts: { x: number; y: number }[]) =>
    `${linePath(pts)} L ${pts[pts.length - 1].x.toFixed(1)} ${(h - padY).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(h - padY).toFixed(1)} Z`;

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${w} ${h + 22}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label="Grafik tren prospek 7 hari terakhir"
      >
        <defs>
          <linearGradient id="orangeAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F97316" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#F97316" stopOpacity="0.0" />
          </linearGradient>
          <linearGradient id="emeraldAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22C55E" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#22C55E" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((frac, idx) => {
          const y = padY + frac * (h - padY * 2);
          return (
            <line
              key={idx}
              x1={padX}
              x2={w - padX}
              y1={y}
              y2={y}
              stroke="#F1F3F5"
              strokeWidth="1"
            />
          );
        })}

        <path d={areaPath(foundPts)} fill="url(#orangeAreaGrad)" />
        <path
          d={linePath(foundPts)}
          fill="none"
          stroke="#F97316"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <path d={areaPath(qualPts)} fill="url(#emeraldAreaGrad)" />
        <path
          d={linePath(qualPts)}
          fill="none"
          stroke="#22C55E"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {foundPts.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="3" fill="#FFFFFF" stroke="#F97316" strokeWidth="1.8" />
            <text
              x={p.x}
              y={h + 8}
              textAnchor="middle"
              className="fill-[#9CA3AF] text-[10px] font-medium"
            >
              {data[i].label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
