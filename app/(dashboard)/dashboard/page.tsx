import Link from "next/link";
import { and, count, eq, isNull } from "drizzle-orm";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  History,
  Shield,
  UserCheck,
  UserCog,
  Users,
} from "lucide-react";
import { db } from "@/db";
import { auditLogs, customers, offices, users } from "@/db/schema";
import { ADMIN_ROLES, requireWebPageSession } from "@/lib/auth/guards";
import { RoleBadge } from "@/components/domain/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface DashboardPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const session = await requireWebPageSession();
  const params = await searchParams;
  const user = session.user;
  const isAdmin = ADMIN_ROLES.includes(user.role as "superuser" | "admin");

  const [
    [{ activeUsersCount }],
    [{ activeCoordinatorsCount }],
    [{ activePetugasCount }],
    [{ customersCount }],
    [{ officesCount }],
    [{ auditCount }],
  ] = await Promise.all([
    db
      .select({ activeUsersCount: count() })
      .from(users)
      .where(and(eq(users.isActive, true), isNull(users.deletedAt))),
    db
      .select({ activeCoordinatorsCount: count() })
      .from(users)
      .where(
        and(
          eq(users.role, "koordinator"),
          eq(users.isActive, true),
          isNull(users.deletedAt)
        )
      ),
    db
      .select({ activePetugasCount: count() })
      .from(users)
      .where(
        and(
          eq(users.role, "petugas"),
          eq(users.isActive, true),
          isNull(users.deletedAt)
        )
      ),
    db
      .select({ customersCount: count() })
      .from(customers)
      .where(isNull(customers.deletedAt)),
    db.select({ officesCount: count() }).from(offices),
    db.select({ auditCount: count() }).from(auditLogs),
  ]);

  const kpis = [
    {
      label: "Pengguna Aktif",
      value: Number(activeUsersCount),
      sub: `${Number(activeCoordinatorsCount)} Koordinator • ${Number(activePetugasCount)} Petugas`,
      icon: Users,
      iconBg: "bg-[#EFF6FF]",
      iconColor: "text-[#1D4ED8]",
    },
    {
      label: "Petugas Lapangan Aktif",
      value: Number(activePetugasCount),
      sub: "Akses melalui aplikasi mobile",
      icon: UserCheck,
      iconBg: "bg-[#F0FDFA]",
      iconColor: "text-[#0F766E]",
    },
    {
      label: "Pelanggan Terdaftar",
      value: Number(customersCount),
      sub: "Data master pelanggan di PostgreSQL",
      icon: Building2,
      iconBg: "bg-[#FFFBEB]",
      iconColor: "text-[#D97706]",
    },
    {
      label: isAdmin ? "Catatan Audit Log" : "Kantor Terdaftar",
      value: isAdmin ? Number(auditCount) : Number(officesCount),
      sub: isAdmin
        ? "Riwayat immutable tersimpan"
        : "Titik absen radius 100 m",
      icon: isAdmin ? History : Shield,
      iconBg: "bg-[#F0FDF4]",
      iconColor: "text-[#16A34A]",
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header halaman */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Dashboard
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Selamat datang, <span className="font-medium text-[#0F172A]">{user.name}</span>.
            Ringkasan kondisi fondasi sistem saat ini.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <RoleBadge role={user.role} />
        </div>
      </div>

      {params.error === "forbidden" ? (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-[13px] text-[#92400E]"
        >
          <AlertCircle className="size-4 shrink-0 text-[#D97706]" />
          <span>
            Anda tidak memiliki izin untuk membuka halaman tersebut. Hubungi
            Admin atau Superuser jika memerlukan akses tambahan.
          </span>
        </div>
      ) : null}

      {/* Baris 4 kartu KPI */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <Card
              key={item.label}
              className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-[#475569]">
                      {item.label}
                    </p>
                    <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
                      {item.value.toLocaleString("id-ID")}
                    </p>
                    <p className="mt-1 truncate text-[12px] text-[#64748B]">
                      {item.sub}
                    </p>
                  </div>
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${item.iconBg}`}
                  >
                    <Icon className={`size-5 ${item.iconColor}`} strokeWidth={1.75} />
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Ringkasan Tahap 1 & akses cepat */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
          <CardHeader className="border-b border-[#E2E8F0] px-5 py-3.5">
            <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
              Status Pengembangan — Tahap 1 Aktif
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-5 text-[13px] text-[#475569]">
            <p>
              Fondasi database PostgreSQL, autentikasi sesi berbasis token,
              otorisasi 4 role, manajemen pengguna, dan pencatatan riwayat audit
              immutable telah aktif.
            </p>
            <p>
              Modul operasional berikutnya (Import Excel, Data Pelanggan, API
              Mobile, Pengesahan, Peta &amp; Absensi, Dashboard Pratul/TUL, QA,
              PDF, dan Rekonsiliasi) akan dibuka secara bertahap sesuai urutan
              PRD.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
          <CardHeader className="border-b border-[#E2E8F0] px-5 py-3.5">
            <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
              Akses Cepat Tahap 1
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 p-5">
            {isAdmin ? (
              <>
                <Link
                  href="/pengguna"
                  className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 transition-colors hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
                >
                  <div className="flex items-center gap-3">
                    <UserCog className="size-4.5 text-[#1D4ED8]" strokeWidth={1.75} />
                    <div>
                      <p className="text-[13px] font-semibold text-[#0F172A]">
                        Manajemen Pengguna
                      </p>
                      <p className="text-[12px] text-[#64748B]">
                        Tambah, ubah, dan nonaktifkan akun sesuai hierarki role
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="size-4 text-[#475569]" />
                </Link>

                <Link
                  href="/riwayat"
                  className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 transition-colors hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
                >
                  <div className="flex items-center gap-3">
                    <History className="size-4.5 text-[#0F766E]" strokeWidth={1.75} />
                    <div>
                      <p className="text-[13px] font-semibold text-[#0F172A]">
                        Riwayat Audit
                      </p>
                      <p className="text-[12px] text-[#64748B]">
                        Pantau log perubahan sebelum &amp; sesudah dalam WIB
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="size-4 text-[#475569]" />
                </Link>
              </>
            ) : (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[13px] text-[#475569]">
                Anda masuk sebagai <span className="font-semibold text-[#0F172A]">Koordinator</span>.
                Menu operasional (Data Pelanggan, Peta, Absensi, Pengesahan,
                dan Tabel QA) akan aktif pada tahap pengerjaan berikutnya.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
