import { asc } from "drizzle-orm";
import { db } from "@/db";
import { offices } from "@/db/schema";
import { ADMIN_ROLES, requireWebPageSession } from "@/lib/auth/guards";
import { UsersClient } from "@/components/users/users-client";

export default async function PenggunaPage() {
  const session = await requireWebPageSession(ADMIN_ROLES);

  const officeList = await db
    .select({
      id: offices.id,
      name: offices.name,
    })
    .from(offices)
    .orderBy(asc(offices.name));

  return (
    <UsersClient
      currentUserId={session.user.id}
      currentUserRole={session.user.role}
      initialOffices={officeList}
    />
  );
}
