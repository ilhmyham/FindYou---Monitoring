"use client";

import * as React from "react";
import {
  AlertCircle,
  Building2,
  Info,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import type { OperationalSettings } from "@/lib/settings/config";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

interface OfficeItem {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  radiusM: number;
}

interface OfficeFormState {
  name: string;
  latitude: string;
  longitude: string;
  radiusM: string;
}

interface SettingsFormState {
  signalLostMinutes: string;
  idleMinutes: string;
  idleRadiusM: string;
  absentAfterTimeWib: string;
  proofDistanceM: string;
  maxJumpSpeedKmh: string;
  locationRetentionDays: string;
}

function toSettingsForm(cfg: OperationalSettings): SettingsFormState {
  return {
    signalLostMinutes: String(cfg.signalLostMinutes),
    idleMinutes: String(cfg.idleMinutes),
    idleRadiusM: String(cfg.idleRadiusM),
    absentAfterTimeWib: cfg.absentAfterTimeWib,
    proofDistanceM: String(cfg.proofDistanceM),
    maxJumpSpeedKmh: String(cfg.maxJumpSpeedKmh),
    locationRetentionDays: String(cfg.locationRetentionDays),
  };
}

export function SettingsClient() {
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [settingsForm, setSettingsForm] = React.useState<SettingsFormState>({
    signalLostMinutes: "15",
    idleMinutes: "60",
    idleRadiusM: "40",
    absentAfterTimeWib: "09:00",
    proofDistanceM: "100",
    maxJumpSpeedKmh: "150",
    locationRetentionDays: "90",
  });
  const [settingsErrors, setSettingsErrors] = React.useState<
    Record<string, string>
  >({});
  const [savingSettings, setSavingSettings] = React.useState(false);

  const [offices, setOffices] = React.useState<OfficeItem[]>([]);
  const [officeForms, setOfficeForms] = React.useState<
    Record<number, OfficeFormState>
  >({});
  const [savingOfficeId, setSavingOfficeId] = React.useState<number | null>(
    null
  );

  const fetchAll = React.useCallback(async () => {
    try {
      const [settingsRes, officesRes] = await Promise.all([
        fetch("/api/settings", { cache: "no-store" }),
        fetch("/api/offices", { cache: "no-store" }),
      ]);
      const settingsJson = await settingsRes.json().catch(() => ({}));
      const officesJson = await officesRes.json().catch(() => ({}));

      if (!settingsRes.ok) {
        setLoadError(
          settingsJson.error || "Gagal memuat pengaturan batas anomali."
        );
        return;
      }
      if (!officesRes.ok) {
        setLoadError(officesJson.error || "Gagal memuat data kantor.");
        return;
      }

      if (settingsJson.data) {
        setSettingsForm(toSettingsForm(settingsJson.data));
      }

      const officeList: OfficeItem[] = officesJson.data ?? [];
      setOffices(officeList);
      const nextForms: Record<number, OfficeFormState> = {};
      for (const o of officeList) {
        nextForms[o.id] = {
          name: o.name,
          latitude: String(o.latitude),
          longitude: String(o.longitude),
          radiusM: String(o.radiusM),
        };
      }
      setOfficeForms(nextForms);
      setLoadError(null);
    } catch {
      setLoadError("Koneksi terganggu saat memuat halaman pengaturan.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [settingsRes, officesRes] = await Promise.all([
          fetch("/api/settings", { cache: "no-store", signal: controller.signal }),
          fetch("/api/offices", { cache: "no-store", signal: controller.signal }),
        ]);
        const settingsJson = await settingsRes.json().catch(() => ({}));
        const officesJson = await officesRes.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!settingsRes.ok) {
          setLoadError(
            settingsJson.error || "Gagal memuat pengaturan batas anomali."
          );
          setLoading(false);
          return;
        }
        if (!officesRes.ok) {
          setLoadError(officesJson.error || "Gagal memuat data kantor.");
          setLoading(false);
          return;
        }

        if (settingsJson.data) {
          setSettingsForm(toSettingsForm(settingsJson.data));
        }

        const officeList: OfficeItem[] = officesJson.data ?? [];
        setOffices(officeList);
        const nextForms: Record<number, OfficeFormState> = {};
        for (const o of officeList) {
          nextForms[o.id] = {
            name: o.name,
            latitude: String(o.latitude),
            longitude: String(o.longitude),
            radiusM: String(o.radiusM),
          };
        }
        setOfficeForms(nextForms);
        setLoadError(null);
      } catch {
        if (controller.signal.aborted) return;
        setLoadError("Koneksi terganggu saat memuat halaman pengaturan.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const handleRetryLoad = React.useCallback(() => {
    setLoading(true);
    void fetchAll();
  }, [fetchAll]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};

    const signalLostMinutes = Number(settingsForm.signalLostMinutes);
    const idleMinutes = Number(settingsForm.idleMinutes);
    const idleRadiusM = Number(settingsForm.idleRadiusM);
    const proofDistanceM = Number(settingsForm.proofDistanceM);
    const maxJumpSpeedKmh = Number(settingsForm.maxJumpSpeedKmh);
    const locationRetentionDays = Number(settingsForm.locationRetentionDays);
    const absentAfterTimeWib = settingsForm.absentAfterTimeWib.trim();

    if (
      !Number.isInteger(signalLostMinutes) ||
      signalLostMinutes < 1 ||
      signalLostMinutes > 1440
    ) {
      errs.signalLostMinutes = "Isi bilangan bulat antara 1 s.d. 1440 menit.";
    }
    if (
      !Number.isInteger(idleMinutes) ||
      idleMinutes < 5 ||
      idleMinutes > 1440
    ) {
      errs.idleMinutes = "Isi bilangan bulat antara 5 s.d. 1440 menit.";
    }
    if (
      !Number.isInteger(idleRadiusM) ||
      idleRadiusM < 10 ||
      idleRadiusM > 500
    ) {
      errs.idleRadiusM = "Isi bilangan bulat antara 10 s.d. 500 meter.";
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(absentAfterTimeWib)) {
      errs.absentAfterTimeWib = "Gunakan format jam WIB HH:mm (contoh 09:00).";
    }
    if (
      !Number.isInteger(proofDistanceM) ||
      proofDistanceM < 10 ||
      proofDistanceM > 5000
    ) {
      errs.proofDistanceM = "Isi bilangan bulat antara 10 s.d. 5000 meter.";
    }
    if (
      !Number.isInteger(maxJumpSpeedKmh) ||
      maxJumpSpeedKmh < 20 ||
      maxJumpSpeedKmh > 1000
    ) {
      errs.maxJumpSpeedKmh = "Isi bilangan bulat antara 20 s.d. 1000 km/jam.";
    }
    if (
      !Number.isInteger(locationRetentionDays) ||
      locationRetentionDays < 7 ||
      locationRetentionDays > 3650
    ) {
      errs.locationRetentionDays = "Isi bilangan bulat antara 7 s.d. 3650 hari.";
    }

    if (Object.keys(errs).length > 0) {
      setSettingsErrors(errs);
      return;
    }

    setSettingsErrors({});
    setSavingSettings(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signalLostMinutes,
          idleMinutes,
          idleRadiusM,
          absentAfterTimeWib,
          proofDistanceM,
          maxJumpSpeedKmh,
          locationRetentionDays,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || "Gagal menyimpan pengaturan batas anomali.");
        return;
      }
      if (json.data) {
        setSettingsForm(toSettingsForm(json.data));
      }
      toast.success(
        "Pengaturan batas anomali berhasil disimpan dan tercatat di audit log."
      );
    } catch {
      toast.error("Koneksi terganggu saat menyimpan pengaturan.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveOffice(officeId: number) {
    const form = officeForms[officeId];
    if (!form) return;

    const name = form.name.trim();
    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const radiusM = Number(form.radiusM);

    if (name.length < 2) {
      toast.error("Nama kantor minimal 2 karakter.");
      return;
    }
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      toast.error("Latitude kantor harus berada di antara -90 s.d. 90.");
      return;
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      toast.error("Longitude kantor harus berada di antara -180 s.d. 180.");
      return;
    }
    if (!Number.isInteger(radiusM) || radiusM < 10 || radiusM > 5000) {
      toast.error("Radius absen kantor harus bilangan bulat 10 s.d. 5000 m.");
      return;
    }

    setSavingOfficeId(officeId);
    try {
      const res = await fetch(`/api/offices/${officeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, latitude, longitude, radiusM }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || "Gagal menyimpan data kantor.");
        return;
      }
      if (json.data) {
        const updated: OfficeItem = json.data;
        setOffices((prev) =>
          prev.map((o) => (o.id === officeId ? updated : o))
        );
        setOfficeForms((prev) => ({
          ...prev,
          [officeId]: {
            name: updated.name,
            latitude: String(updated.latitude),
            longitude: String(updated.longitude),
            radiusM: String(updated.radiusM),
          },
        }));
      }
      toast.success(
        "Data koordinat & radius kantor berhasil diperbarui dan dicatat di audit log."
      );
    } catch {
      toast.error("Koneksi terganggu saat menyimpan data kantor.");
    } finally {
      setSavingOfficeId(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
          Pengaturan Sistem
        </h1>
        <p className="mt-0.5 text-[13px] text-[#475569]">
          Kelola ambang batas deteksi anomali (FR-17), kebijakan retensi titik
          lokasi, serta koordinat &amp; radius kantor absensi.
        </p>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRetryLoad}
            className="border-[#FECACA] bg-white text-[#991B1B]"
          >
            Coba lagi
          </Button>
        </div>
      ) : null}

      {/* Kartu 1: Batas Anomali & Deteksi */}
      <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <CardHeader className="border-b border-[#E2E8F0] px-5 py-3.5">
          <CardTitle className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
            <SlidersHorizontal className="size-4 text-[#1D4ED8]" />
            Batas Anomali &amp; Deteksi (FR-17)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5">
          <form onSubmit={handleSaveSettings} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-signal-lost"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Batas Sinyal Hilang (menit)
                </Label>
                <Input
                  id="cfg-signal-lost"
                  type="number"
                  min={1}
                  max={1440}
                  value={settingsForm.signalLostMinutes}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      signalLostMinutes: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] tabular-nums"
                />
                <p className="text-[11px] text-[#64748B]">
                  Memicu anomali <code className="font-mono">sinyal_hilang</code>{" "}
                  saat belum check-out. Default 15 menit.
                </p>
                {settingsErrors.signalLostMinutes ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.signalLostMinutes}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-idle-minutes"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Batas Diam Lama (menit)
                </Label>
                <Input
                  id="cfg-idle-minutes"
                  type="number"
                  min={5}
                  max={1440}
                  value={settingsForm.idleMinutes}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      idleMinutes: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] tabular-nums"
                />
                <p className="text-[11px] text-[#64748B]">
                  Durasi bertahan di satu area sebelum memicu{" "}
                  <code className="font-mono">diam_lama</code>. Default 60 menit.
                </p>
                {settingsErrors.idleMinutes ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.idleMinutes}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-idle-radius"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Radius Klaster Diam (meter)
                </Label>
                <Input
                  id="cfg-idle-radius"
                  type="number"
                  min={10}
                  max={500}
                  value={settingsForm.idleRadiusM}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      idleRadiusM: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] tabular-nums"
                />
                <p className="text-[11px] text-[#64748B]">
                  Toleransi drift GPS wajar agar tetap dianggap di titik yang
                  sama. Default 40 m.
                </p>
                {settingsErrors.idleRadiusM ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.idleRadiusM}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-absent-after"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Batas Jam Absen WIB (HH:mm)
                </Label>
                <Input
                  id="cfg-absent-after"
                  type="time"
                  value={settingsForm.absentAfterTimeWib}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      absentAfterTimeWib: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] font-mono"
                />
                <p className="text-[11px] text-[#64748B]">
                  Petugas aktif tanpa absen setelah jam ini memicu{" "}
                  <code className="font-mono">tidak_absen</code>.
                </p>
                {settingsErrors.absentAfterTimeWib ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.absentAfterTimeWib}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-proof-distance"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Radius Bukti Lapangan (meter)
                </Label>
                <Input
                  id="cfg-proof-distance"
                  type="number"
                  min={10}
                  max={5000}
                  value={settingsForm.proofDistanceM}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      proofDistanceM: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] tabular-nums"
                />
                <p className="text-[11px] text-[#64748B]">
                  Jarak maks bukti laporan ke koordinat pelanggan sebelum
                  dicatat <code className="font-mono">bukti_jauh</code>.
                </p>
                {settingsErrors.proofDistanceM ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.proofDistanceM}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-jump-speed"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Kecepatan Maks Lompatan (km/jam)
                </Label>
                <Input
                  id="cfg-jump-speed"
                  type="number"
                  min={20}
                  max={1000}
                  value={settingsForm.maxJumpSpeedKmh}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      maxJumpSpeedKmh: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] tabular-nums"
                />
                <p className="text-[11px] text-[#64748B]">
                  Batas kecepatan implisit antar titik tracking untuk memicu{" "}
                  <code className="font-mono">lompatan_jarak</code>.
                </p>
                {settingsErrors.maxJumpSpeedKmh ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.maxJumpSpeedKmh}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="cfg-retention-days"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Retensi Titik Lokasi Mentah (hari)
                </Label>
                <Input
                  id="cfg-retention-days"
                  type="number"
                  min={7}
                  max={3650}
                  value={settingsForm.locationRetentionDays}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      locationRetentionDays: e.target.value,
                    }))
                  }
                  className="h-9 border-[#CBD5E1] tabular-nums"
                />
                <p className="text-[11px] text-[#64748B]">
                  Kebijakan penyimpanan <code className="font-mono">location_points</code>{" "}
                  (NFR-05). Default 90 hari.
                </p>
                {settingsErrors.locationRetentionDays ? (
                  <p className="text-[11px] text-[#DC2626]">
                    {settingsErrors.locationRetentionDays}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex justify-end border-t border-[#F1F5F9] pt-4">
              <Button
                type="submit"
                disabled={savingSettings}
                className="h-9 gap-1.5 text-[13px]"
              >
                <Save className="size-4" />
                {savingSettings
                  ? "Menyimpan..."
                  : "Simpan Pengaturan Batas Anomali"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Kartu 2: Data Kantor & Radius Absen */}
      <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <CardHeader className="border-b border-[#E2E8F0] px-5 py-3.5">
          <CardTitle className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
            <Building2 className="size-4 text-[#0F766E]" />
            Data Kantor &amp; Radius Absen
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          {offices.length === 0 ? (
            <p className="text-[13px] text-[#64748B]">
              Belum ada data kantor terdaftar di database.
            </p>
          ) : (
            offices.map((office) => {
              const form = officeForms[office.id] ?? {
                name: office.name,
                latitude: String(office.latitude),
                longitude: String(office.longitude),
                radiusM: String(office.radiusM),
              };
              const isSaving = savingOfficeId === office.id;

              return (
                <div
                  key={office.id}
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
                    <div className="space-y-1 lg:col-span-5">
                      <Label
                        htmlFor={`office-name-${office.id}`}
                        className="text-[12px] font-medium text-[#334155]"
                      >
                        Nama Kantor
                      </Label>
                      <Input
                        id={`office-name-${office.id}`}
                        value={form.name}
                        onChange={(e) =>
                          setOfficeForms((prev) => ({
                            ...prev,
                            [office.id]: { ...form, name: e.target.value },
                          }))
                        }
                        className="h-9 border-[#CBD5E1] bg-white text-[13px]"
                      />
                    </div>

                    <div className="space-y-1 lg:col-span-2">
                      <Label
                        htmlFor={`office-lat-${office.id}`}
                        className="text-[12px] font-medium text-[#334155]"
                      >
                        Latitude
                      </Label>
                      <Input
                        id={`office-lat-${office.id}`}
                        type="number"
                        step="any"
                        value={form.latitude}
                        onChange={(e) =>
                          setOfficeForms((prev) => ({
                            ...prev,
                            [office.id]: { ...form, latitude: e.target.value },
                          }))
                        }
                        className="h-9 border-[#CBD5E1] bg-white font-mono text-[12px]"
                      />
                    </div>

                    <div className="space-y-1 lg:col-span-2">
                      <Label
                        htmlFor={`office-lng-${office.id}`}
                        className="text-[12px] font-medium text-[#334155]"
                      >
                        Longitude
                      </Label>
                      <Input
                        id={`office-lng-${office.id}`}
                        type="number"
                        step="any"
                        value={form.longitude}
                        onChange={(e) =>
                          setOfficeForms((prev) => ({
                            ...prev,
                            [office.id]: { ...form, longitude: e.target.value },
                          }))
                        }
                        className="h-9 border-[#CBD5E1] bg-white font-mono text-[12px]"
                      />
                    </div>

                    <div className="space-y-1 lg:col-span-2">
                      <Label
                        htmlFor={`office-radius-${office.id}`}
                        className="text-[12px] font-medium text-[#334155]"
                      >
                        Radius (m)
                      </Label>
                      <Input
                        id={`office-radius-${office.id}`}
                        type="number"
                        min={10}
                        max={5000}
                        value={form.radiusM}
                        onChange={(e) =>
                          setOfficeForms((prev) => ({
                            ...prev,
                            [office.id]: { ...form, radiusM: e.target.value },
                          }))
                        }
                        className="h-9 border-[#CBD5E1] bg-white tabular-nums"
                      />
                    </div>

                    <div className="flex items-end lg:col-span-1">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => void handleSaveOffice(office.id)}
                        className="h-9 w-full text-[12px]"
                      >
                        {isSaving ? "..." : "Simpan"}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Catatan format PDF & rekening koran (tanpa WA Blast) */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-[12px] text-[#475569]">
        <Info className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
        <p>
          Catatan operasional: pengaturan template cetak PDF (Laporan &amp; BA
          Bongkar) serta format unggah rekening koran untuk rekonsiliasi masih
          menunggu konfirmasi format resmi dari PT DEI dan akan ditambahkan
          pada tahap berikutnya.
        </p>
      </div>
    </div>
  );
}
