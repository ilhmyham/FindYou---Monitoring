import "../db/register-env";
import { pool } from "../db";
import {
  runAnomalyCheck,
  runLocationRetention,
} from "../lib/anomalies/detector";

function getArgValue(prefix: string): string | undefined {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const workDate = getArgValue("--date=");
  const rawNow = getArgValue("--now=");
  const retentionDryRun = hasFlag("--retention-dry-run");
  const retentionApply = hasFlag("--retention-apply");
  const retentionOnly = hasFlag("--retention-only");

  if (retentionDryRun && retentionApply) {
    throw new Error(
      "Pilih salah satu antara --retention-dry-run atau --retention-apply, bukan keduanya."
    );
  }

  let now = new Date();
  if (rawNow) {
    const parsed = new Date(rawNow);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Format --now tidak valid (harus ISO UTC): ${rawNow}`);
    }
    now = parsed;
  }

  if (!retentionOnly) {
    const result = await runAnomalyCheck({ workDate, now });
    console.log("=== Hasil Pemeriksaan Anomali Otomatis ===");
    console.log(`Tanggal WIB      : ${result.workDate}`);
    console.log(`Waktu Periksa    : ${result.checkedAt}`);
    console.log(`Petugas Aktif    : ${result.officersScanned}`);
    console.log(`Absen Terbuka    : ${result.openAttendancesScanned}`);
    console.log(
      `Ambang Aktif     : sinyal=${result.thresholds.signalLostMinutes}m, diam=${result.thresholds.idleMinutes}m (r=${result.thresholds.idleRadiusM}m), batasAbsen=${result.thresholds.absentAfterTimeWib} WIB`
    );
    console.log(
      `tidak_absen      : terdeteksi=${result.byType.tidak_absen.detected}, baru=${result.byType.tidak_absen.inserted}, duplikat=${result.byType.tidak_absen.skippedDuplicates}`
    );
    console.log(
      `sinyal_hilang    : terdeteksi=${result.byType.sinyal_hilang.detected}, baru=${result.byType.sinyal_hilang.inserted}, duplikat=${result.byType.sinyal_hilang.skippedDuplicates}`
    );
    console.log(
      `diam_lama        : terdeteksi=${result.byType.diam_lama.detected}, baru=${result.byType.diam_lama.inserted}, duplikat=${result.byType.diam_lama.skippedDuplicates}`
    );
    console.log(
      `Total            : terdeteksi=${result.totalDetected}, baru=${result.totalInserted}, duplikat=${result.totalSkippedDuplicates}`
    );
  }

  if (retentionDryRun || retentionApply) {
    const retention = await runLocationRetention({
      dryRun: !retentionApply,
      now,
    });
    console.log("\n=== Hasil Retensi location_points (NFR-05) ===");
    console.log(`Mode             : ${retention.dryRun ? "DRY-RUN (tidak menghapus data)" : "APPLY (hapus permanen)"}`);
    console.log(`Masa Retensi     : ${retention.retentionDays} hari`);
    console.log(`Batas Cutoff UTC : ${retention.cutoffUtc}`);
    console.log(`Titik Kedaluwarsa: ${retention.expiredCount}`);
    console.log(`Titik Dihapus    : ${retention.deletedCount}`);
  }
}

main()
  .catch((err) => {
    console.error("Gagal menjalankan pemeriksaan anomali:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
