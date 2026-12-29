import * as React from "react";
import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { ApprovalsClient } from "@/components/approvals/approvals-client";
import { Skeleton } from "@/components/ui/skeleton";

function ApprovalsFallback() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-9 w-48" />
      </div>
      <Skeleton className="h-10 w-80" />
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
        <Skeleton className="h-10 w-full" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-10 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default async function PengesahanPage() {
  const session = await requireWebPageSession(WEB_ROLES);

  return (
    <React.Suspense fallback={<ApprovalsFallback />}>
      <ApprovalsClient
        currentUserId={session.user.id}
        currentUserRole={session.user.role}
      />
    </React.Suspense>
  );
}
