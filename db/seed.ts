import "./register-env";
import { eq } from "drizzle-orm";
import { db, pool } from "./index";
import { customers, offices, settings, users } from "./schema";
import { hashPassword, isPasswordWithinBcryptLimit } from "../lib/auth/password";
import { encryptNik } from "../lib/crypto/nik";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Environment variable ${name} wajib diisi sebelum menjalankan db:seed (tidak ada password default hardcode).`
    );
  }
  return value;
}

const FICTIONAL_CUSTOMER_FIRST_NAMES = [
  "Agus",
  "Budi",
  "Citra",
  "Dedi",
  "Eka",
  "Fajar",
  "Gita",
  "Hendra",
  "Indah",
  "Joko",
  "Kartika",
  "Lukman",
  "Maya",
  "Nugroho",
  "Putri",
  "Rahmat",
  "Siti",
  "Taufik",
  "Utami",
  "Wahyu",
];

const FICTIONAL_CUSTOMER_LAST_NAMES = [
  "Santoso",
  "Wijaya",
  "Pratama",
  "Kusuma",
  "Hidayat",
  "Permata",
  "Saputra",
  "Lestari",
  "Nugraha",
  "Setiawan",
];

const FICTIONAL_STREETS = [
  "Jl. Melati Indah",
  "Jl. Cendana Raya",
  "Jl. Kenanga Barat",
  "Jl. Anggrek Timur",
  "Jl. Merpati Utama",
  "Jl. Dahlia Permai",
  "Jl. Flamboyan Selatan",
  "Jl. Kamboja Utara",
];

const FICTIONAL_KODE_BACA = ["KB-01A", "KB-01B", "KB-02A", "KB-02B", "KB-03A"];
const FICTIONAL_TARIF_DAYA: Array<{ gol: string; tarif: string; daya: number }> = [
  { gol: "R1", tarif: "R1/900", daya: 900 },
  { gol: "R1M", tarif: "R1M/900", daya: 900 },
  { gol: "R1", tarif: "R1/1300", daya: 1300 },
  { gol: "R1", tarif: "R1/2200", daya: 2200 },
  { gol: "B1", tarif: "B1/2200", daya: 2200 },
];

async function upsertOffice() {
  const officeName = "Kantor Area Operasional PT DEI - Pusat (Fiktif)";
  const existing = await db
    .select()
    .from(offices)
    .where(eq(offices.name, officeName))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  const [created] = await db
    .insert(offices)
    .values({
      name: officeName,
      latitude: -6.2088,
      longitude: 106.8456,
      radiusM: 100,
    })
    .returning();

  return created;
}

async function ensureUser(params: {
  name: string;
  username: string;
  passwordHash: string;
  role: "superuser" | "admin" | "koordinator" | "petugas";
  coordinatorId?: number | null;
  officeId?: number | null;
}) {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.username, params.username))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  const [created] = await db
    .insert(users)
    .values({
      name: params.name,
      username: params.username,
      passwordHash: params.passwordHash,
      role: params.role,
      coordinatorId: params.coordinatorId ?? null,
      officeId: params.officeId ?? null,
      isActive: true,
    })
    .returning();

  return created;
}

async function seedSettings() {
  const defaultSettings: Array<{ key: string; value: unknown }> = [
    {
      key: "anomaly_thresholds",
      value: {
        attendance_radius_m: 100,
        evidence_radius_m: 100,
        signal_lost_minutes: 15,
        idle_minutes: 60,
        max_jump_speed_kmh: 120,
      },
    },
    {
      key: "edit_daily_limit",
      value: {
        max_edits_per_day: 2,
      },
    },
    {
      key: "retention_policy",
      value: {
        location_points_days: 90,
      },
    },
  ];

  for (const item of defaultSettings) {
    await db
      .insert(settings)
      .values(item)
      .onConflictDoNothing({ target: settings.key });
  }
}

async function seedFictionalCustomers() {
  let createdCount = 0;

  for (let i = 1; i <= 50; i++) {
    const idpel = `530001${String(i).padStart(6, "0")}`;
    const existing = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.idpel, idpel))
      .limit(1);

    if (existing[0]) {
      continue;
    }

    const first =
      FICTIONAL_CUSTOMER_FIRST_NAMES[(i - 1) % FICTIONAL_CUSTOMER_FIRST_NAMES.length];
    const last =
      FICTIONAL_CUSTOMER_LAST_NAMES[
        Math.floor((i - 1) / 5) % FICTIONAL_CUSTOMER_LAST_NAMES.length
      ];
    const street = FICTIONAL_STREETS[(i - 1) % FICTIONAL_STREETS.length];
    const tarifInfo = FICTIONAL_TARIF_DAYA[(i - 1) % FICTIONAL_TARIF_DAYA.length];
    const kodeBaca = FICTIONAL_KODE_BACA[(i - 1) % FICTIONAL_KODE_BACA.length];

    // NIK fiktif 16 digit — dienkripsi AES-256-GCM dengan IV acak per baris
    const fictionalNik = `317101${String(100000 + i).padStart(6, "0")}${String(
      1000 + i
    ).slice(-4)}`;
    const nikEncrypted = encryptNik(fictionalNik);

    const latOffset = ((i % 10) - 5) * 0.0012;
    const lngOffset = (Math.floor(i / 10) - 2) * 0.0015;

    await db.insert(customers).values({
      idpel,
      name: `${first} ${last} ${String(i).padStart(2, "0")}`,
      address: `${street} No. ${i}, Blok ${String.fromCharCode(65 + (i % 5))}`,
      gol: tarifInfo.gol,
      tarif: tarifInfo.tarif,
      daya: tarifInfo.daya,
      noRbm: `RBM-${String(100 + (i % 12))}`,
      gardu: `GD-${String(10 + (i % 6))}`,
      kodeBaca,
      hariBaca: String((i % 20) + 1).padStart(2, "0"),
      sourceLat: Number((-6.2088 + latOffset).toFixed(6)),
      sourceLng: Number((106.8456 + lngOffset).toFixed(6)),
      nikEncrypted,
      phone1: `08120000${String(1000 + i).slice(-4)}`,
      phone2: i % 2 === 0 ? `08570000${String(2000 + i).slice(-4)}` : null,
    });
    createdCount++;
  }

  return createdCount;
}

async function main() {
  requireEnv("DATABASE_URL");
  requireEnv("NIK_ENCRYPTION_KEY");
  const superuserUsername = requireEnv("SEED_SUPERUSER_USERNAME");
  const superuserPassword = requireEnv("SEED_SUPERUSER_PASSWORD");
  const demoPassword =
    process.env.SEED_DEMO_PASSWORD?.trim() || superuserPassword;

  if (
    !isPasswordWithinBcryptLimit(superuserPassword) ||
    !isPasswordWithinBcryptLimit(demoPassword)
  ) {
    throw new Error(
      "SEED_SUPERUSER_PASSWORD / SEED_DEMO_PASSWORD melebihi batas 72 byte UTF-8."
    );
  }

  console.log("Memulai seeding data fiktif PT DEI...");

  const office = await upsertOffice();

  const superuserHash = await hashPassword(superuserPassword);
  const demoHash = await hashPassword(demoPassword);

  await ensureUser({
    name: "Superuser PT DEI",
    username: superuserUsername,
    passwordHash: superuserHash,
    role: "superuser",
    officeId: office.id,
  });

  await ensureUser({
    name: "Admin Operasional DEI",
    username: "admin_dei",
    passwordHash: demoHash,
    role: "admin",
    officeId: office.id,
  });

  const kodirUtara = await ensureUser({
    name: "Rudi Hartono (Kodir Utara)",
    username: "kodir_utara",
    passwordHash: demoHash,
    role: "koordinator",
    officeId: office.id,
  });

  const kodirSelatan = await ensureUser({
    name: "Sari Wulandari (Kodir Selatan)",
    username: "kodir_selatan",
    passwordHash: demoHash,
    role: "koordinator",
    officeId: office.id,
  });

  const petugasList = [
    {
      name: "Andi Pratama",
      username: "petugas_01",
      coordinatorId: kodirUtara.id,
    },
    {
      name: "Bambang Susilo",
      username: "petugas_02",
      coordinatorId: kodirUtara.id,
    },
    {
      name: "Candra Wijaya",
      username: "petugas_03",
      coordinatorId: kodirUtara.id,
    },
    {
      name: "Dimas Saputra",
      username: "petugas_04",
      coordinatorId: kodirSelatan.id,
    },
    {
      name: "Eko Kurniawan",
      username: "petugas_05",
      coordinatorId: kodirSelatan.id,
    },
    {
      name: "Ferry Gunawan",
      username: "petugas_06",
      coordinatorId: kodirSelatan.id,
    },
  ];

  for (const p of petugasList) {
    await ensureUser({
      name: p.name,
      username: p.username,
      passwordHash: demoHash,
      role: "petugas",
      coordinatorId: p.coordinatorId,
      officeId: office.id,
    });
  }

  await seedSettings();
  const createdCustomers = await seedFictionalCustomers();

  const totalOffices = (await db.select({ id: offices.id }).from(offices)).length;
  const totalUsers = (await db.select({ id: users.id }).from(users)).length;
  const totalCustomers = (await db.select({ id: customers.id }).from(customers)).length;

  console.log(
    `Seed selesai: offices=${totalOffices}, users=${totalUsers}, customers=${totalCustomers} (baru ditambahkan=${createdCustomers}).`
  );
}

main()
  .catch((err) => {
    console.error("Gagal menjalankan seed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
