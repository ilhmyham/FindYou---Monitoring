import { cn } from "@/lib/utils";
import type {
  AnomalyType,
  FieldStatus,
  RequestStatus,
  ReviewStatus,
  Stage,
  UserRole,
} from "@/db/schema";
import type { AuditAction } from "@/lib/audit";
import {
  ACCOUNT_STATUS_META,
  ANOMALY_TYPE_META,
  AUDIT_ACTION_META,
  BADGE_TONE_CLASSES,
  FIELD_STATUS_META,
  RECON_STATUS_META,
  REQUEST_STATUS_META,
  REVIEW_STATUS_META,
  STAGE_META,
  USER_ROLE_META,
  type BadgeTone,
} from "@/lib/domain/constants";

interface StatusBadgeProps {
  label: string;
  tone: BadgeTone;
  className?: string;
}

export function StatusBadge({ label, tone, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        BADGE_TONE_CLASSES[tone],
        className
      )}
    >
      {label}
    </span>
  );
}

export function RoleBadge({
  role,
  className,
}: {
  role: UserRole;
  className?: string;
}) {
  const meta = USER_ROLE_META[role];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function AccountStatusBadge({
  isActive,
  deletedAt,
  className,
}: {
  isActive: boolean;
  deletedAt?: string | Date | null;
  className?: string;
}) {
  const active = isActive && !deletedAt;
  const meta = active ? ACCOUNT_STATUS_META.active : ACCOUNT_STATUS_META.inactive;
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function AuditActionBadge({
  action,
  className,
}: {
  action: AuditAction;
  className?: string;
}) {
  const meta = AUDIT_ACTION_META[action];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function StageBadge({
  stage,
  className,
}: {
  stage: Stage;
  className?: string;
}) {
  const meta = STAGE_META[stage];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function ReviewStatusBadge({
  status,
  className,
}: {
  status: ReviewStatus;
  className?: string;
}) {
  const meta = REVIEW_STATUS_META[status];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function RequestStatusBadge({
  status,
  className,
}: {
  status: RequestStatus;
  className?: string;
}) {
  const meta = REQUEST_STATUS_META[status];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function FieldStatusBadge({
  status,
  className,
}: {
  status: FieldStatus;
  className?: string;
}) {
  const meta = FIELD_STATUS_META[status];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function AnomalyTypeBadge({
  type,
  className,
}: {
  type: AnomalyType;
  className?: string;
}) {
  const meta = ANOMALY_TYPE_META[type];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}

export function ReconStatusBadge({
  status,
  className,
}: {
  status: keyof typeof RECON_STATUS_META;
  className?: string;
}) {
  const meta = RECON_STATUS_META[status];
  return <StatusBadge label={meta.label} tone={meta.tone} className={className} />;
}
