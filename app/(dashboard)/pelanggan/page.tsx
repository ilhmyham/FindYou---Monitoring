import * as React from "react";
import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { CustomersListClient } from "@/components/customers/customers-list-client";
import { Skeleton } from "@/components/ui/skeleton";

function CustomersListFallback() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-9 w-44" />
      </div>
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
        <Skeleton className="h-10 w-full" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-9 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default async function PelangganPage() {
  const session = await requireWebPageSession(WEB_ROLES);

  return (
    <React.Suspense fallback={<CustomersListFallback />}>
      <CustomersListClient
        currentUserId={session.user.id}
        currentUserRole={session.user.role}
      />
    </React.Suspense>
  );
}
