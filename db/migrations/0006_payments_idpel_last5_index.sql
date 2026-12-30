-- Custom expression index untuk pencarian 5 angka terakhir IDPEL pada tabel payments
-- Query wajib memakai right(idpel, 5) = $1 agar memanfaatkan index ini.
CREATE INDEX IF NOT EXISTS "idx_payments_idpel_last5"
  ON "payments" (right("idpel", 5));
