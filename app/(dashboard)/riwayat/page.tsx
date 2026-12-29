import { ADMIN_ROLES, requireWebPageSession } from "@/lib/auth/guards";
import { AuditClient } from "@/components/audit/audit-client";

export default async function RiwayatPage() {
  await requireWebPageSession(ADMIN_ROLES);
  return <AuditClient />;
}
