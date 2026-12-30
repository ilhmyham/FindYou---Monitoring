import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { queryDashboardData } from "@/lib/dashboard/queries";
import { DashboardClient } from "@/components/dashboard/dashboard-client";

interface DashboardPageProps {
  searchParams: Promise<{
    error?: string;
    period?: string;
    scope?: string;
    coordinatorId?: string;
    dateFrom?: string;
    dateTo?: string;
  }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const session = await requireWebPageSession(WEB_ROLES);
  const params = await searchParams;

  const initialData = await queryDashboardData(session.user, {
    period: params.period,
    scope: params.scope,
    coordinatorId: params.coordinatorId,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
  });

  return (
    <DashboardClient
      initialData={initialData}
      userName={session.user.name}
      forbiddenNotice={params.error === "forbidden"}
    />
  );
}
