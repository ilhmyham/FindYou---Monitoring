-- Perluas CHECK constraint audit_logs.action untuk mendukung pencatatan ekspor Excel & cetak PDF (Tahap 7)
ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_action_check";
--> statement-breakpoint
ALTER TABLE "audit_logs"
ADD CONSTRAINT "audit_logs_action_check"
CHECK ("audit_logs"."action" IN ('create', 'update', 'delete', 'read', 'unmask', 'export'));
