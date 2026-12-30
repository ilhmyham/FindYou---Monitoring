import type {
  AnomalyType,
  FieldStatus,
  RequestStatus,
  ReviewStatus,
  Stage,
  UserRole,
} from "@/db/schema";
import type { AuditAction } from "@/lib/audit";

export type BadgeTone =
  | "dark-slate"
  | "info"
  | "teal"
  | "neutral"
  | "warning"
  | "success"
  | "orange"
  | "danger"
  | "danger-strong";

export interface DomainMeta {
  label: string;
  tone: BadgeTone;
}

export const BADGE_TONE_CLASSES: Record<BadgeTone, string> = {
  "dark-slate": "bg-[#0F172A] text-white border-[#0F172A]",
  info: "bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]",
  teal: "bg-[#F0FDFA] text-[#115E59] border-[#99F6E4]",
  neutral: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
  warning: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
  success: "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]",
  orange: "bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]",
  danger: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]",
  "danger-strong": "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5] font-semibold",
};

export const USER_ROLE_META: Record<UserRole, DomainMeta> = {
  superuser: { label: "Superuser", tone: "dark-slate" },
  admin: { label: "Admin", tone: "info" },
  koordinator: { label: "Koordinator", tone: "teal" },
  petugas: { label: "Petugas", tone: "neutral" },
};

export const STAGE_META: Record<Stage, DomainMeta> = {
  pratul: { label: "Pratul", tone: "warning" },
  tul: { label: "TUL", tone: "info" },
};

export const REVIEW_STATUS_META: Record<ReviewStatus, DomainMeta> = {
  menunggu: { label: "Menunggu", tone: "warning" },
  disahkan: { label: "Disahkan", tone: "success" },
  ditolak: { label: "Ditolak", tone: "danger" },
};

export const REQUEST_STATUS_META: Record<RequestStatus, DomainMeta> = {
  menunggu: { label: "Menunggu Izin", tone: "warning" },
  disetujui: { label: "Disetujui", tone: "success" },
  ditolak: { label: "Ditolak", tone: "danger" },
  terpakai: { label: "Terpakai", tone: "neutral" },
};

export const FIELD_STATUS_META: Record<FieldStatus, DomainMeta> = {
  sudah_bayar: { label: "Sudah Bayar (Klaim)", tone: "success" },
  janji_bayar: { label: "Janji Bayar", tone: "info" },
  rumah_kosong: { label: "Rumah Kosong", tone: "neutral" },
  tidak_ditemukan: { label: "Tidak Ditemukan", tone: "neutral" },
  menolak: { label: "Menolak", tone: "orange" },
  padam: { label: "Padam", tone: "orange" },
  copot_mcb: { label: "Copot MCB", tone: "danger" },
  bongkar: { label: "Bongkar", tone: "danger-strong" },
};

export const ANOMALY_TYPE_META: Record<AnomalyType, DomainMeta> = {
  tidak_absen: { label: "Tidak Absen", tone: "danger" },
  absen_luar_radius: { label: "Absen Luar Radius", tone: "danger" },
  lokasi_palsu: { label: "Lokasi Palsu", tone: "danger-strong" },
  lompatan_jarak: { label: "Lompatan Jarak", tone: "danger" },
  bukti_jauh: { label: "Bukti > 100 m", tone: "warning" },
  sinyal_hilang: { label: "Sinyal Hilang", tone: "warning" },
  diam_lama: { label: "Diam Lama", tone: "neutral" },
};

export const AUDIT_ACTION_META: Record<AuditAction, DomainMeta> = {
  create: { label: "Tambah", tone: "success" },
  update: { label: "Ubah", tone: "info" },
  delete: { label: "Nonaktifkan / Hapus", tone: "danger" },
  read: { label: "Lihat", tone: "neutral" },
  unmask: { label: "Buka Masker NIK", tone: "warning" },
  export: { label: "Ekspor / Cetak", tone: "teal" },
};

export const ACCOUNT_STATUS_META = {
  active: { label: "Aktif", tone: "success" as BadgeTone },
  inactive: { label: "Nonaktif", tone: "neutral" as BadgeTone },
};

export const RECON_STATUS_META: Record<
  | "cocok"
  | "selisih"
  | "tidak_ditemukan"
  | "perlu_pilih_periode"
  | "sudah_lunas"
  | "duplikat"
  | "invalid",
  DomainMeta
> = {
  cocok: { label: "Cocok", tone: "success" },
  selisih: { label: "Selisih Nominal", tone: "warning" },
  tidak_ditemukan: { label: "Tidak Ditemukan", tone: "danger" },
  perlu_pilih_periode: { label: "Perlu Pilih Periode", tone: "info" },
  sudah_lunas: { label: "Sudah Lunas", tone: "teal" },
  duplikat: { label: "Duplikat", tone: "neutral" },
  invalid: { label: "Invalid", tone: "danger-strong" },
};

export interface NavItemConfig {
  label: string;
  href: string;
  icon:
    | "layout-dashboard"
    | "users-round"
    | "map-pin"
    | "calendar-check"
    | "alert-triangle"
    | "file-spreadsheet"
    | "clipboard-check"
    | "table-2"
    | "scale"
    | "user-cog"
    | "history"
    | "settings";
  roles: Exclude<UserRole, "petugas">[];
  /** true jika halaman sudah tersedia pada tahap saat ini */
  available: boolean;
}

export interface NavGroupConfig {
  title: string;
  items: NavItemConfig[];
}

/**
 * 12 menu aktif sesuai DESIGN.md bagian 4.2.
 * Menu WA Blast (/wa) ditunda sehingga tidak dimasukkan di sini.
 */
export const SIDEBAR_NAV_GROUPS: NavGroupConfig[] = [
  {
    title: "Utama",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: "layout-dashboard",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
    ],
  },
  {
    title: "Operasional",
    items: [
      {
        label: "Data Pelanggan",
        href: "/pelanggan",
        icon: "users-round",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
      {
        label: "Peta & Tracking",
        href: "/peta",
        icon: "map-pin",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
      {
        label: "Absensi",
        href: "/absen",
        icon: "calendar-check",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
      {
        label: "Anomali",
        href: "/anomali",
        icon: "alert-triangle",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
    ],
  },
  {
    title: "Tindak Lanjut & Data",
    items: [
      {
        label: "Import Excel",
        href: "/import",
        icon: "file-spreadsheet",
        roles: ["superuser", "admin"],
        available: true,
      },
      {
        label: "Pengesahan",
        href: "/pengesahan",
        icon: "clipboard-check",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
      {
        label: "Tabel QA",
        href: "/qa",
        icon: "table-2",
        roles: ["superuser", "admin", "koordinator"],
        available: true,
      },
      {
        label: "Rekonsiliasi",
        href: "/rekon",
        icon: "scale",
        roles: ["superuser", "admin"],
        available: true,
      },
    ],
  },
  {
    title: "Sistem",
    items: [
      {
        label: "Pengguna",
        href: "/pengguna",
        icon: "user-cog",
        roles: ["superuser", "admin"],
        available: true,
      },
      {
        label: "Riwayat Audit",
        href: "/riwayat",
        icon: "history",
        roles: ["superuser", "admin"],
        available: true,
      },
      {
        label: "Pengaturan",
        href: "/pengaturan",
        icon: "settings",
        roles: ["superuser", "admin"],
        available: true,
      },
    ],
  },
];
