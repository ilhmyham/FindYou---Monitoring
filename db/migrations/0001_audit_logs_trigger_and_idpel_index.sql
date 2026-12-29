-- Indeks ekspresi untuk pencarian cepat 5 angka terakhir IDPEL: right(idpel, 5) = $1
CREATE INDEX IF NOT EXISTS idx_idpel_last5 ON customers (right(idpel, 5));
--> statement-breakpoint
-- Trigger PostgreSQL untuk menjaga immutability tabel audit_logs (menolak UPDATE dan DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_logs_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Tabel audit_logs bersifat immutable dan tidak dapat diubah atau dihapus (% ditolak)', TG_OP;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
--> statement-breakpoint
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_logs_mutation();
