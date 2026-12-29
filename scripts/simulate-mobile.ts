import "../db/register-env";
import crypto from "node:crypto";

interface ScenarioResult {
  name: string;
  passed: boolean;
  detail: string;
}

/**
 * PNG 1x1 biru valid (68 byte) dibuat secara programatis untuk uji upload.
 */
function createValidPngBuffer(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  );
}

/**
 * JPEG 1x1 valid (160 byte) dibuat secara programatis untuk uji upload.
 */
function createValidJpegBuffer(): Buffer {
  return Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
    "base64"
  );
}

function parseCliArg(prefix: string): string | undefined {
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : undefined;
}

function getConfig() {
  const baseUrl = (
    parseCliArg("--base-url=") ||
    process.env.SIMULATOR_BASE_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  const officerUsername =
    parseCliArg("--username=") ||
    process.env.SIMULATOR_USERNAME ||
    "petugas_01";

  const webUsername =
    parseCliArg("--web-username=") ||
    process.env.SIMULATOR_WEB_USERNAME ||
    "admin_dei";

  const password =
    parseCliArg("--password=") ||
    process.env.SIMULATOR_PASSWORD?.trim() ||
    process.env.SEED_DEMO_PASSWORD?.trim() ||
    process.env.SEED_SUPERUSER_PASSWORD?.trim();

  if (!password) {
    throw new Error(
      "Password simulator wajib disediakan via --password=..., SIMULATOR_PASSWORD, SEED_DEMO_PASSWORD, atau SEED_SUPERUSER_PASSWORD."
    );
  }

  return { baseUrl, officerUsername, webUsername, password };
}

interface ArrearsItem {
  arrearsId: number;
  customerId: number;
  idpel: string;
  customerName: string;
  total: number;
  stage: "pratul" | "tul";
  coordinate: {
    latitude: number;
    longitude: number;
    source: "tagged" | "source";
  } | null;
  hasNik: boolean;
  maskedNik: string;
  nikEncrypted?: unknown;
}

async function main() {
  const config = getConfig();
  const results: ScenarioResult[] = [];

  const record = (name: string, passed: boolean, detail: string) => {
    results.push({ name, passed, detail });
    const tag = passed ? "PASS" : "FAIL";
    console.log(`[${tag}] ${name} — ${detail}`);
  };

  console.log("============================================================");
  console.log("Simulator Mobile PT DEI — Pengujian End-to-End API Tahap 4");
  console.log(`Base URL        : ${config.baseUrl}`);
  console.log(`Akun Petugas    : ${config.officerUsername}`);
  console.log(`Akun Web (uji)  : ${config.webUsername}`);
  console.log("============================================================\n");

  const pngBytes = new Uint8Array(createValidPngBuffer());
  const jpegBytes = new Uint8Array(createValidJpegBuffer());

  // -------------------------------------------------------------------------
  // 1. Login role web (admin) -> wajib ditolak 403 di /api/mobile/login
  // -------------------------------------------------------------------------
  {
    const res = await fetch(`${config.baseUrl}/api/mobile/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: config.webUsername,
        password: config.password,
      }),
    });
    const body = await res.json().catch(() => ({}));
    record(
      "1. Tolak login role web di /api/mobile/login",
      res.status === 403,
      `HTTP ${res.status} (${body.code ?? body.error ?? "-"})`
    );
  }

  // -------------------------------------------------------------------------
  // 2. Login petugas -> dapat Bearer token, cek GET /api/mobile/arrears
  // -------------------------------------------------------------------------
  let token = "";
  let officeLat = -6.2088;
  let officeLng = 106.8456;

  {
    const res = await fetch(`${config.baseUrl}/api/mobile/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: config.officerUsername,
        password: config.password,
      }),
    });
    const body = await res.json().catch(() => ({}));
    const ok =
      res.status === 200 &&
      typeof body.token === "string" &&
      body.token.length > 20 &&
      body.user?.role === "petugas";
    if (ok) {
      token = body.token;
      if (body.user?.office) {
        officeLat = body.user.office.latitude;
        officeLng = body.user.office.longitude;
      }
    }
    record(
      "2a. Login petugas di /api/mobile/login",
      ok,
      ok
        ? `HTTP 200, user=${body.user.username}, office=${body.user.office?.name ?? "-"}, coordinator=${body.user.coordinator?.name ?? "-"}`
        : `HTTP ${res.status}: ${JSON.stringify(body)}`
    );
  }

  if (!token) {
    console.error("\nToken login petugas gagal diperoleh. Menghentikan simulator.");
    process.exitCode = 1;
    return;
  }

  const authHeaders = { Authorization: `Bearer ${token}` };
  let arrearsItems: ArrearsItem[] = [];

  {
    const res = await fetch(`${config.baseUrl}/api/mobile/arrears`, {
      headers: authHeaders,
    });
    const body = await res.json().catch(() => ({}));
    const items: ArrearsItem[] = Array.isArray(body.items) ? body.items : [];
    arrearsItems = items;
    const noNikLeak = items.every(
      (item) => item.nikEncrypted === undefined && !("nik" in item)
    );
    const ok =
      res.status === 200 &&
      typeof body.totalSaldo === "number" &&
      typeof body.jumlahPelanggan === "number" &&
      items.length > 0 &&
      noNikLeak;
    record(
      "2b. GET /api/mobile/arrears (saldo & rincian IDPEL)",
      ok,
      `HTTP ${res.status}, jumlahPelanggan=${body.jumlahPelanggan}, totalSaldo=${body.totalSaldo}, sudahDilaporkan=${body.jumlahSudahDilaporkan}, noNikLeak=${noNikLeak}`
    );
  }

  // -------------------------------------------------------------------------
  // 3. Check-in gagal: isMock=true dan di luar radius kantor (> 100 m)
  // -------------------------------------------------------------------------
  const baseTime = Date.now();

  {
    const form = new FormData();
    form.append(
      "photo",
      new Blob([pngBytes], { type: "image/png" }),
      "absen-mock.png"
    );
    form.append("latitude", String(officeLat));
    form.append("longitude", String(officeLng));
    form.append("accuracyM", "8");
    form.append("isMock", "true");
    form.append("recordedAt", new Date(baseTime - 180_000).toISOString());

    const res = await fetch(`${config.baseUrl}/api/mobile/attendance/check-in`, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    record(
      "3a. Check-in gagal karena isMock=true",
      (res.status === 403 || res.status === 422) &&
        body.code === "MOCK_LOCATION_DETECTED",
      `HTTP ${res.status} (${body.code ?? body.error})`
    );
  }

  {
    // ~556 meter di utara kantor (+0.005 derajat latitude)
    const form = new FormData();
    form.append(
      "photo",
      new Blob([jpegBytes], { type: "image/jpeg" }),
      "absen-jauh.jpg"
    );
    form.append("latitude", String(officeLat + 0.005));
    form.append("longitude", String(officeLng));
    form.append("accuracyM", "10");
    form.append("isMock", "false");
    form.append("recordedAt", new Date(baseTime - 120_000).toISOString());

    const res = await fetch(`${config.baseUrl}/api/mobile/attendance/check-in`, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    record(
      "3b. Check-in gagal karena di luar radius kantor (> 100 m)",
      res.status === 422 && body.code === "OUT_OF_OFFICE_RADIUS",
      `HTTP ${res.status} (${body.code ?? body.error}, distanceM=${body.distanceM})`
    );
  }

  // -------------------------------------------------------------------------
  // 4. Check-in valid dalam radius 100 m & uji absen ganda ditolak
  // -------------------------------------------------------------------------
  let attendanceId: number | null = null;
  let checkInAtMs = Date.now();

  {
    // ~15 meter dari kantor
    const form = new FormData();
    form.append(
      "photo",
      new Blob([pngBytes], { type: "image/png" }),
      "absen-valid.png"
    );
    form.append("latitude", String(officeLat + 0.00012));
    form.append("longitude", String(officeLng + 0.00005));
    form.append("accuracyM", "6.5");
    form.append("isMock", "false");
    form.append("recordedAt", new Date(baseTime - 60_000).toISOString());

    const res = await fetch(`${config.baseUrl}/api/mobile/attendance/check-in`, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    const ok = res.status === 201 && Boolean(body.attendance?.id);
    if (ok) {
      attendanceId = body.attendance.id;
      checkInAtMs = new Date(body.attendance.checkInAt).getTime();
    }
    record(
      "4a. Check-in valid di dalam radius 100 m",
      ok,
      ok
        ? `HTTP 201, attendanceId=${attendanceId}, distanceM=${body.attendance.distanceM}`
        : `HTTP ${res.status}: ${JSON.stringify(body)}`
    );
  }

  {
    const form = new FormData();
    form.append(
      "photo",
      new Blob([pngBytes], { type: "image/png" }),
      "absen-ganda.png"
    );
    form.append("latitude", String(officeLat));
    form.append("longitude", String(officeLng));
    form.append("isMock", "false");

    const res = await fetch(`${config.baseUrl}/api/mobile/attendance/check-in`, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    record(
      "4b. Tolak absen masuk ganda hari yang sama",
      res.status === 409 && body.code === "ALREADY_CHECKED_IN",
      `HTTP ${res.status} (${body.code ?? body.error})`
    );
  }

  // -------------------------------------------------------------------------
  // 5. Batch locations: normal, mock, lompatan jarak ekstrem + resend idempoten
  // -------------------------------------------------------------------------
  {
    const t0 = checkInAtMs - 120_000; // dalam toleransi 5 menit check-in, tetap di masa lalu
    const t1 = t0 + 60_000;
    const t2 = t1 + 30_000;
    const t3 = t1 + 60_000;

    const batchPayload = {
      points: [
        // Titik normal 1 (dekat kantor)
        {
          latitude: officeLat + 0.0002,
          longitude: officeLng + 0.0001,
          accuracyM: 8,
          isMock: false,
          recordedAt: new Date(t0).toISOString(),
        },
        // Titik normal 2 (~110 m dalam 60 dtk -> ~6.6 km/jam)
        {
          latitude: officeLat + 0.0012,
          longitude: officeLng + 0.0001,
          accuracyM: 9,
          isMock: false,
          recordedAt: new Date(t1).toISOString(),
        },
        // Titik mock location
        {
          latitude: officeLat + 0.002,
          longitude: officeLng + 0.002,
          accuracyM: 5,
          isMock: true,
          recordedAt: new Date(t2).toISOString(),
        },
        // Titik lompatan ekstrem (~11 km dalam 60 dtk -> ~667 km/jam)
        {
          latitude: officeLat + 0.1012,
          longitude: officeLng + 0.0001,
          accuracyM: 12,
          isMock: false,
          recordedAt: new Date(t3).toISOString(),
        },
      ],
    };

    const res1 = await fetch(`${config.baseUrl}/api/mobile/locations`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify(batchPayload),
    });
    const body1 = await res1.json().catch(() => ({}));
    const ok1 =
      res1.status === 200 &&
      body1.accepted === 3 &&
      body1.duplicated === 0 &&
      body1.flaggedMock === 1 &&
      body1.flaggedJump === 1;
    record(
      "5a. Kirim batch locations (normal + mock + lompatan jarak)",
      ok1,
      `HTTP ${res1.status}: ${JSON.stringify(body1)}`
    );

    // Kirim ulang batch yang sama -> wajib idempoten (0 baru, 3 duplikat)
    const res2 = await fetch(`${config.baseUrl}/api/mobile/locations`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify(batchPayload),
    });
    const body2 = await res2.json().catch(() => ({}));
    const ok2 =
      res2.status === 200 &&
      body2.accepted === 0 &&
      body2.duplicated === 3 &&
      body2.flaggedMock === 1 &&
      body2.flaggedJump === 0;
    record(
      "5b. Kirim ulang batch locations sama (idempoten, tanpa duplikat)",
      ok2,
      `HTTP ${res2.status}: ${JSON.stringify(body2)}`
    );
  }

  // -------------------------------------------------------------------------
  // 6. Reports: tolak FR-22 (padam di pratul), kirim valid + retry UUID, bukti jauh
  // -------------------------------------------------------------------------
  const primaryItem =
    arrearsItems.find((item) => item.coordinate !== null) ?? arrearsItems[0];
  const secondaryItem =
    arrearsItems.find(
      (item) =>
        item.arrearsId !== primaryItem.arrearsId && item.coordinate !== null
    ) ?? primaryItem;

  const primaryLat = primaryItem.coordinate?.latitude ?? officeLat;
  const primaryLng = primaryItem.coordinate?.longitude ?? officeLng;

  // 6a. Tolak padam di tahap pratul (FR-22)
  {
    const form = new FormData();
    const capturedAt = new Date(Date.now() - 20_000).toISOString();
    form.append("id", crypto.randomUUID());
    form.append("arrearsId", String(primaryItem.arrearsId));
    form.append("stage", "pratul");
    form.append("status", "padam");
    form.append("latitude", String(primaryLat));
    form.append("longitude", String(primaryLng));
    form.append("isMock", "false");
    form.append("capturedAt", capturedAt);
    form.append(
      "photos",
      new Blob([pngBytes], { type: "image/png" }),
      "bukti-pratul.png"
    );
    form.append(
      "photoMeta",
      JSON.stringify([
        { slot: 1, latitude: primaryLat, longitude: primaryLng, capturedAt },
      ])
    );

    const res = await fetch(`${config.baseUrl}/api/mobile/reports`, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    record(
      "6a. FR-22: Tolak status 'padam' pada tahap 'pratul'",
      res.status === 422 && body.code === "EXECUTION_REQUIRES_TUL",
      `HTTP ${res.status} (${body.code ?? body.error})`
    );
  }

  // 6b. Kirim laporan valid (2 foto, tul, padam, NIK fiktif, 2 HP, saveTagging=true) dengan UUID X
  const reportUuidX = crypto.randomUUID();
  const reportCapturedAt = new Date(Date.now() - 15_000).toISOString();
  const buildPrimaryReportForm = () => {
    const form = new FormData();
    form.append("id", reportUuidX);
    form.append("arrearsId", String(primaryItem.arrearsId));
    form.append("stage", "tul");
    form.append("status", "padam");
    form.append(
      "note",
      "Simulasi lapangan: eksekusi padam TUL dengan 2 foto bukti."
    );
    form.append("nik", "3171099988776655"); // NIK fiktif 16 digit
    form.append("phone1", "081399990001");
    form.append("phone2", "085899990002");
    form.append("latitude", String(primaryLat + 0.00005));
    form.append("longitude", String(primaryLng + 0.00005));
    form.append("isMock", "false");
    form.append("capturedAt", reportCapturedAt);
    form.append("saveTagging", "true");
    form.append(
      "photos",
      new Blob([pngBytes], { type: "image/png" }),
      "slot-1.png"
    );
    form.append(
      "photos",
      new Blob([jpegBytes], { type: "image/jpeg" }),
      "slot-2.jpg"
    );
    form.append(
      "photoMeta",
      JSON.stringify([
        {
          slot: 1,
          latitude: primaryLat + 0.00005,
          longitude: primaryLng + 0.00005,
          capturedAt: reportCapturedAt,
        },
        {
          slot: 2,
          latitude: primaryLat + 0.00006,
          longitude: primaryLng + 0.00004,
          capturedAt: reportCapturedAt,
        },
      ])
    );
    return form;
  };

  {
    const res = await fetch(`${config.baseUrl}/api/mobile/reports`, {
      method: "POST",
      headers: authHeaders,
      body: buildPrimaryReportForm(),
    });
    const body = await res.json().catch(() => ({}));
    const ok =
      res.status === 201 &&
      body.report?.id === reportUuidX &&
      body.report?.photos?.length === 2 &&
      body.idempotent === false;
    record(
      "6b. Kirim laporan valid (2 foto, TUL, padam, NIK fiktif, 2 HP)",
      ok,
      ok
        ? `HTTP 201, reportId=${reportUuidX}, customerId=${primaryItem.customerId}, idpel=${primaryItem.idpel}, distanceM=${body.report.distanceM}`
        : `HTTP ${res.status}: ${JSON.stringify(body)}`
    );
  }

  // 6c. Kirim ulang UUID X -> wajib 200 OK idempoten tanpa duplikat
  {
    const res = await fetch(`${config.baseUrl}/api/mobile/reports`, {
      method: "POST",
      headers: authHeaders,
      body: buildPrimaryReportForm(),
    });
    const body = await res.json().catch(() => ({}));
    const ok =
      res.status === 200 &&
      body.idempotent === true &&
      body.report?.id === reportUuidX &&
      body.report?.photos?.length === 2;
    record(
      "6c. Kirim ulang laporan dengan UUID sama (idempoten 200 OK)",
      ok,
      `HTTP ${res.status}, idempotent=${body.idempotent}, photoCount=${body.report?.photos?.length}`
    );
  }

  // 6d. Laporan jarak bukti > 100 m -> distance_m terhitung & anomali bukti_jauh tercatat
  {
    const secLat = secondaryItem.coordinate?.latitude ?? officeLat;
    const secLng = secondaryItem.coordinate?.longitude ?? officeLng;
    // Geser ~330 meter (+0.003 derajat lat)
    const farLat = secLat + 0.003;
    const farLng = secLng;
    const farReportId = crypto.randomUUID();
    const farCapturedAt = new Date(Date.now() - 10_000).toISOString();

    const form = new FormData();
    form.append("id", farReportId);
    form.append("arrearsId", String(secondaryItem.arrearsId));
    form.append("stage", "pratul");
    form.append("status", "janji_bayar");
    form.append("note", "Simulasi laporan dari jarak jauh (> 100 m).");
    form.append("latitude", String(farLat));
    form.append("longitude", String(farLng));
    form.append("isMock", "false");
    form.append("capturedAt", farCapturedAt);
    form.append("saveTagging", "false");
    form.append(
      "photos",
      new Blob([jpegBytes], { type: "image/jpeg" }),
      "bukti-jauh.jpg"
    );
    form.append(
      "photoMeta",
      JSON.stringify([
        {
          slot: 1,
          latitude: farLat,
          longitude: farLng,
          capturedAt: farCapturedAt,
        },
      ])
    );

    const res = await fetch(`${config.baseUrl}/api/mobile/reports`, {
      method: "POST",
      headers: authHeaders,
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    const ok =
      res.status === 201 &&
      typeof body.report?.distanceM === "number" &&
      body.report.distanceM > 100 &&
      body.anomalyFlagged === true;
    record(
      "6d. Kirim laporan jarak > 100 m (hitung distance_m & catat bukti_jauh)",
      ok,
      `HTTP ${res.status}, reportId=${farReportId}, distanceM=${body.report?.distanceM}, anomalyFlagged=${body.anomalyFlagged}`
    );
  }

  // -------------------------------------------------------------------------
  // 7. Uji batas edit PATCH (edit ke-1 OK, ke-2 OK, ke-3 ditolak EDIT_LIMIT_REACHED)
  //    lalu ajukan POST /edit-requests (menunggu)
  // -------------------------------------------------------------------------
  {
    const res1 = await fetch(
      `${config.baseUrl}/api/mobile/reports/${reportUuidX}`,
      {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          note: "Edit ke-1: pembaruan catatan eksekusi padam.",
          phone1: "081399990011",
        }),
      }
    );
    const body1 = await res1.json().catch(() => ({}));
    record(
      "7a. PATCH laporan edit ke-1 (sukses)",
      res1.status === 200 && body1.editMeta?.editsToday === 1,
      `HTTP ${res1.status}, editsToday=${body1.editMeta?.editsToday}, remaining=${body1.editMeta?.remainingEditsToday}`
    );

    const res2 = await fetch(
      `${config.baseUrl}/api/mobile/reports/${reportUuidX}`,
      {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          note: "Edit ke-2: pembaruan status menjadi copot_mcb.",
          status: "copot_mcb",
        }),
      }
    );
    const body2 = await res2.json().catch(() => ({}));
    record(
      "7b. PATCH laporan edit ke-2 (sukses)",
      res2.status === 200 && body2.editMeta?.editsToday === 2,
      `HTTP ${res2.status}, editsToday=${body2.editMeta?.editsToday}, remaining=${body2.editMeta?.remainingEditsToday}`
    );

    const res3 = await fetch(
      `${config.baseUrl}/api/mobile/reports/${reportUuidX}`,
      {
        method: "PATCH",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          note: "Edit ke-3: seharusnya ditolak melebihi batas 2x/hari WIB.",
        }),
      }
    );
    const body3 = await res3.json().catch(() => ({}));
    record(
      "7c. PATCH laporan edit ke-3 (ditolak EDIT_LIMIT_REACHED)",
      (res3.status === 429 || res3.status === 403) &&
        body3.code === "EDIT_LIMIT_REACHED",
      `HTTP ${res3.status} (${body3.code ?? body3.error})`
    );

    const resReq = await fetch(
      `${config.baseUrl}/api/mobile/reports/${reportUuidX}/edit-requests`,
      {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          reason:
            "Perlu koreksi nomor HP pelanggan karena pelanggan memberikan nomor baru.",
        }),
      }
    );
    const bodyReq = await resReq.json().catch(() => ({}));
    record(
      "7d. POST /edit-requests (sukses status 'menunggu')",
      resReq.status === 201 && bodyReq.editRequest?.status === "menunggu",
      `HTTP ${resReq.status}, requestId=${bodyReq.editRequest?.id}, status=${bodyReq.editRequest?.status}`
    );
  }

  // -------------------------------------------------------------------------
  // 8. Check-out & logout
  // -------------------------------------------------------------------------
  {
    const res = await fetch(
      `${config.baseUrl}/api/mobile/attendance/check-out`,
      {
        method: "POST",
        headers: authHeaders,
      }
    );
    const body = await res.json().catch(() => ({}));
    record(
      "8a. POST /api/mobile/attendance/check-out",
      res.status === 200 && Boolean(body.attendance?.checkOutAt),
      `HTTP ${res.status}, attendanceId=${body.attendance?.id}, checkOutAt=${body.attendance?.checkOutAt}`
    );
  }

  {
    const resLogout = await fetch(`${config.baseUrl}/api/mobile/logout`, {
      method: "POST",
      headers: authHeaders,
    });
    const resAfter = await fetch(`${config.baseUrl}/api/mobile/arrears`, {
      headers: authHeaders,
    });
    record(
      "8b. POST /api/mobile/logout & token langsung dicabut (401)",
      resLogout.status === 200 && resAfter.status === 401,
      `logout HTTP ${resLogout.status}, akses ulang HTTP ${resAfter.status}`
    );
  }

  // -------------------------------------------------------------------------
  // 9. Ringkasan PASS/FAIL
  // -------------------------------------------------------------------------
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;

  console.log("\n============================================================");
  console.log(
    `RINGKASAN SIMULATOR: ${passedCount}/${results.length} PASS, ${failedCount} FAIL`
  );
  console.log(`Primary Customer ID (untuk cek /pelanggan/[id]): ${primaryItem.customerId} (IDPEL: ${primaryItem.idpel})`);
  console.log(`Primary Report ID (untuk cek foto bukti)       : ${reportUuidX}`);
  console.log(`Attendance ID (untuk cek foto absen)           : ${attendanceId ?? "-"}`);
  console.log("============================================================");

  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Simulator gagal dijalankan:", err);
  process.exitCode = 1;
});
