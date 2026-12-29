import { ADMIN_ROLES, requireWebPageSession } from "@/lib/auth/guards";
import { ImportClient } from "@/components/imports/import-client";

export default async function ImportPage() {
  await requireWebPageSession(ADMIN_ROLES);
  return <ImportClient />;
}
