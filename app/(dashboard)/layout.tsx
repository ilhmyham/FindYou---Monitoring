import { AppShell } from "@/components/layout/app-shell";
import { requireWebPageSession } from "@/lib/auth/guards";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireWebPageSession();

  return <AppShell user={session.user}>{children}</AppShell>;
}
