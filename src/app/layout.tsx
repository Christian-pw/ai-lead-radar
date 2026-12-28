import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import "./workspace.css";

export const metadata: Metadata = {
  title: "RadarLead AI — Dashboard Pencari Calon Klien Otomatis",
  description:
    "Sistem AI Lead Generation berbasis sinyal publik Google Maps, Threads, X, LinkedIn, Instagram, dan E-Commerce.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full bg-[#F7F7F9] text-[#111827] font-sans selection:bg-[#FFEDD5] selection:text-[#9A3412]">
        {children}
      </body>
    </html>
  );
}
