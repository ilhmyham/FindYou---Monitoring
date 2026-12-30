CREATE TYPE "public"."payment_match_status" AS ENUM('cocok', 'selisih', 'tidak_ditemukan', 'perlu_pilih_periode');--> statement-breakpoint
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_action_check";--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "bl_akhir" char(6);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "match_status" "payment_match_status" DEFAULT 'cocok' NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "match_note" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "uploaded_by" bigint;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_payments_arrears_id" ON "payments" USING btree ("arrears_id");--> statement-breakpoint
CREATE INDEX "idx_payments_approved_at" ON "payments" USING btree ("approved_at");--> statement-breakpoint
CREATE INDEX "idx_payments_paid_at" ON "payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "idx_payments_match_status" ON "payments" USING btree ("match_status");--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_action_check" CHECK ("audit_logs"."action" IN ('create', 'update', 'delete', 'read', 'unmask', 'export'));