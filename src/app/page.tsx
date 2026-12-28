import {
  getDashboardStats,
  getSettingsSafe,
  listLeads,
  listRadarRuns,
} from "@/lib/db";
import { DashboardApp } from "@/components/DashboardApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const leads = listLeads();
  const stats = getDashboardStats();
  const runs = listRadarRuns(8);
  const settings = getSettingsSafe();

  return (
    <DashboardApp
      initialLeads={leads}
      initialStats={stats}
      initialRuns={runs}
      initialSettings={settings}
    />
  );
}
