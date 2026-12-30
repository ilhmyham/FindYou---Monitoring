import * as React from "react";
import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { AttendanceClient } from "@/components/attendance/attendance-client";
import { Skeleton } from "@/components/ui/skeleton";

function AttendanceFallback() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-9 w-56" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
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

export default async function AbsenPage() {
  const session = await requireWebPageSession(WEB_ROLES);

  return (
    <React.Suspense fallback={<AttendanceFallback />}>
      <AttendanceClient
        currentUserId={session.user.id}
        currentUserRole={session.user.role}
      />
    </React.Suspense>
  );
}
