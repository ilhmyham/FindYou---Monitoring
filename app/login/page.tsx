import { redirect } from "next/navigation";
import { ShieldCheck, Zap } from "lucide-react";
import { getWebSession } from "@/lib/auth/guards";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage() {
  const session = await getWebSession();
  if (session) {
    redirect("/dashboard");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] p-4 sm:p-6">
      <div className="grid w-full max-w-[820px] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] md:grid-cols-12">
        {/* Panel kiri: Identitas operasional PT DEI */}
        <div className="flex flex-col justify-between bg-[#0F172A] p-7 text-white md:col-span-5">
          <div>
            <div className="inline-flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-[#1D4ED8] text-white">
                <Zap className="size-5" strokeWidth={2} />
              </div>
              <div>
                <p className="text-[15px] font-semibold tracking-tight">
                  PT DEI
                </p>
                <p className="text-[11px] font-medium text-slate-300">
                  Operasional Penagihan PLN
                </p>
              </div>
            </div>

            <h1 className="mt-7 text-[20px] leading-snug font-semibold tracking-tight text-white">
              Web Monitoring Penagihan Tunggakan PLN
            </h1>
            <p className="mt-3 text-[13px] leading-relaxed text-slate-300">
              Pusat pemantauan distribusi IDPEL, kehadiran petugas lapangan,
              verifikasi eviden, dan pengesahan laporan Koordinator.
            </p>
          </div>

          <div className="mt-8 border-t border-slate-800 pt-4">
            <div className="flex items-start gap-2 text-[12px] text-slate-300">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#3B82F6]" />
              <span>
                Akses web khusus Superuser, Admin (SPV/MU), dan Koordinator.
                Petugas lapangan masuk melalui aplikasi mobile.
              </span>
            </div>
          </div>
        </div>

        {/* Panel kanan: Form login */}
        <div className="flex flex-col justify-center p-7 sm:p-8 md:col-span-7">
          <div className="mb-6">
            <h2 className="text-[18px] font-semibold tracking-tight text-[#0F172A]">
              Masuk ke Sistem
            </h2>
            <p className="mt-1 text-[13px] text-[#475569]">
              Gunakan akun internal PT DEI yang terdaftar untuk melanjutkan.
            </p>
          </div>

          <LoginForm />

          <p className="mt-6 text-[12px] text-[#64748B]">
            Lupa password atau butuh aktivasi akun? Hubungi Admin atau Superuser
            kantor Anda.
          </p>
        </div>
      </div>
    </div>
  );
}
