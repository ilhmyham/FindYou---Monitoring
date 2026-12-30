import { ADMIN_ROLES, requireWebPageSession } from "@/lib/auth/guards";
import { ReconciliationClient } from "@/components/reconciliation/reconciliation-client";

export default async function RekonsiliasiPage() {
  await requireWebPageSession(ADMIN_ROLES);

  return <ReconciliationClient />;
}
