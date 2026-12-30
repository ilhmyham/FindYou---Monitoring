import { ADMIN_ROLES, requireWebPageSession } from "@/lib/auth/guards";
import { SettingsClient } from "@/components/settings/settings-client";

export default async function PengaturanPage() {
  await requireWebPageSession(ADMIN_ROLES);

  return <SettingsClient />;
}
