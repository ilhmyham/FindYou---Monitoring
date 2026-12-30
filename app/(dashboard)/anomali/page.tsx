import * as React from "react";
import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { AnomaliesClient } from "@/components/anomalies/anomalies-client";
import { Skeleton } from "@/components/ui/skeleton";

function AnomaliesFallback() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-9 w-56" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
        <Skeleton className="h-10 w-full" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default async function AnomaliPage() {
  const session = await requireWebPageSession(WEB_ROLES);

  return (
    <React.Suspense fallback={<AnomaliesFallback />}>
      <AnomaliesClient
        currentUserId={session.user.id}
        currentUserRole={session.user.role}
      />
    </React.Suspense>
  );
}
