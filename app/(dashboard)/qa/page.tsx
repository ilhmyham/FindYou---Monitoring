import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { queryCustomerFilterOptions } from "@/lib/customers/queries";
import { QaSpreadsheetClient } from "@/components/qa/qa-spreadsheet-client";

export default async function QaPage() {
  const session = await requireWebPageSession(WEB_ROLES);
  const filterOptions = await queryCustomerFilterOptions();

  return (
    <QaSpreadsheetClient
      currentUserId={session.user.id}
      currentUserRole={session.user.role}
      filterOptions={filterOptions}
    />
  );
}
