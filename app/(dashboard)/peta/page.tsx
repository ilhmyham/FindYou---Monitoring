import * as React from "react";
import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { TrackingClient } from "@/components/tracking/tracking-client";
import { Skeleton } from "@/components/ui/skeleton";

function TrackingFallback() {
  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100vh-32px)] lg:flex-row">
      <div className="w-full shrink-0 space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 lg:w-[330px]">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <div className="space-y-2 pt-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      </div>
      <div className="flex-1 rounded-xl border border-[#E2E8F0] bg-white p-4">
        <Skeleton className="h-full min-h-[420px] w-full rounded-lg" />
      </div>
    </div>
  );
}

export default async function PetaPage() {
  const session = await requireWebPageSession(WEB_ROLES);

  return (
    <React.Suspense fallback={<TrackingFallback />}>
      <TrackingClient
        currentUserId={session.user.id}
        currentUserRole={session.user.role}
      />
    </React.Suspense>
  );
}
