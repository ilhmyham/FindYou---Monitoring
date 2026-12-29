ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_action_check";--> statement-breakpoint
CREATE INDEX "idx_edit_requests_report_status" ON "edit_requests" USING btree ("report_id","status");--> statement-breakpoint
CREATE INDEX "idx_report_edits_report_edited_at" ON "report_edits" USING btree ("report_id","edited_at");--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_action_check" CHECK ("audit_logs"."action" IN ('create', 'update', 'delete', 'read', 'unmask'));