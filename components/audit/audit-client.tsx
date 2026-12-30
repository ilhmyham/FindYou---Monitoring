"use client";

import * as React from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  History,
  Lock,
  RotateCcw,
} from "lucide-react";
import type { UserRole } from "@/db/schema";
import type { AuditAction } from "@/lib/audit";
import { formatWibCompact, formatWibDateTime } from "@/lib/time";
import {
  AuditActionBadge,
  RoleBadge,
} from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface AuditRow {
  id: number;
  actorId: number;
  actorName: string;
  actorUsername: string;
  actorRole: UserRole;
  action: AuditAction;
  entity: string;
  entityId: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  createdAt: string;
}

interface ActorOption {
  id: number;
  name: string;
  username: string;
  role: UserRole;
}

const ACTION_LABELS: Record<string, string> = {
  all: "Semua Aksi",
  create: "Tambah (create)",
  update: "Ubah (update)",
  delete: "Nonaktifkan / Hapus (delete)",
  unmask: "Buka Masker NIK (unmask)",
  export: "Ekspor / Cetak (export)",
  read: "Lihat (read)",
};

const PAGE_SIZE_OPTIONS = ["25", "50", "100"];

function summarizeChange(row: AuditRow): string {
  const after = row.afterData;
  const before = row.beforeData;
  if (row.action === "unmask") {
    const idpel = (after?.idpel as string | undefined) ?? `#${row.entityId}`;
    return `Membuka masker NIK pelanggan (${idpel})`;
  }
  if (row.action === "export") {
    const rowCount = after?.rowCount;
    const format = (after?.format as string | undefined) ?? row.entity;
    return typeof rowCount === "number"
      ? `Ekspor/cetak ${format} (${rowCount.toLocaleString("id-ID")} baris)`
      : `Ekspor/cetak ${format} (${row.entityId})`;
  }
  if (row.action === "read") {
    return `Melihat data ${row.entity} #${row.entityId}`;
  }
  if (row.action === "create") {
    const label =
      (after?.name as string | undefined) ??
      (after?.username as string | undefined) ??
      `#${row.entityId}`;
    return `Membuat ${row.entity} (${label})`;
  }
  if (row.action === "delete") {
    const label =
      (before?.name as string | undefined) ??
      (before?.username as string | undefined) ??
      `#${row.entityId}`;
    return `Menonaktifkan ${row.entity} (${label})`;
  }
  if (before && after) {
    const changedKeys = Object.keys(after).filter(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])
    );
    if (changedKeys.length > 0) {
      return `Mengubah: ${changedKeys.slice(0, 4).join(", ")}${
        changedKeys.length > 4 ? ` (+${changedKeys.length - 4})` : ""
      }`;
    }
  }
  return `Memperbarui ${row.entity} #${row.entityId}`;
}

export function AuditClient() {
  const [actorId, setActorId] = React.useState("all");
  const [action, setAction] = React.useState("all");
  const [entity, setEntity] = React.useState("all");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);

  const [rows, setRows] = React.useState<AuditRow[]>([]);
  const [actors, setActors] = React.useState<ActorOption[]>([]);
  const [entities, setEntities] = React.useState<string[]>([]);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [loadedKey, setLoadedKey] = React.useState<string>("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const [selectedLog, setSelectedLog] = React.useState<AuditRow | null>(null);

  const requestKey = `${page}|${pageSize}|${actorId}|${action}|${entity}|${dateFrom}|${dateTo}|${refreshTick}`;
  const loading = loadedKey !== requestKey;

  const triggerReload = React.useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
        });
        if (actorId !== "all") params.set("actorId", actorId);
        if (action !== "all") params.set("action", action);
        if (entity !== "all") params.set("entity", entity);
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);

        const res = await fetch(`/api/audit-logs?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMessage(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat riwayat audit."
          );
          setLoadedKey(requestKey);
          return;
        }

        setErrorMessage(null);
        setRows(json.data ?? []);
        setActors(json.filters?.actors ?? []);
        setEntities(json.filters?.entities ?? []);
        setTotal(json.pagination?.total ?? 0);
        setTotalPages(json.pagination?.totalPages ?? 1);
        setLoadedKey(requestKey);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setErrorMessage("Tidak dapat terhubung ke server.");
        setLoadedKey(requestKey);
      }
    }

    void load();
    return () => controller.abort();
  }, [action, actorId, dateFrom, dateTo, entity, page, pageSize, requestKey]);

  const activeFilterCount =
    (actorId !== "all" ? 1 : 0) +
    (action !== "all" ? 1 : 0) +
    (entity !== "all" ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  function resetFilters() {
    setActorId("all");
    setAction("all");
    setEntity("all");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  }

  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  const selectedActorLabel =
    actorId === "all"
      ? "Semua Aktor"
      : actors.find((a) => String(a.id) === actorId)?.name ?? "Semua Aktor";

  return (
    <div className="space-y-4">
      {/* Header halaman */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Riwayat Audit
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Catatan seluruh tambah, ubah, dan hapus data sistem dalam zona waktu
            WIB. Data bersifat baca-saja dan dilindungi trigger database.
          </p>
        </div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[12px] font-medium text-[#334155]">
          <Lock className="size-3.5 text-[#475569]" />
          Baca-saja (Immutable)
        </span>
      </div>

      {/* Kartu terpadu: Filter + Tabel + Pagination */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Bar filter */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E2E8F0] p-4">
          <Select
            value={actorId}
            onValueChange={(val) => {
              setActorId(val ?? "all");
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label="Filter aktor"
              className="h-9 w-[190px] border-[#CBD5E1] bg-white text-[13px]"
            >
              <SelectValue>{() => selectedActorLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Aktor</SelectItem>
              {actors.map((a) => (
                <SelectItem key={a.id} value={String(a.id)}>
                  {a.name} (@{a.username})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={action}
            onValueChange={(val) => {
              setAction(val ?? "all");
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label="Filter aksi"
              className="h-9 w-[180px] border-[#CBD5E1] bg-white text-[13px]"
            >
              <SelectValue>{() => ACTION_LABELS[action]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ACTION_LABELS).map(([val, label]) => (
                <SelectItem key={val} value={val}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={entity}
            onValueChange={(val) => {
              setEntity(val ?? "all");
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label="Filter entitas"
              className="h-9 w-[160px] border-[#CBD5E1] bg-white text-[13px]"
            >
              <SelectValue>
                {() => (entity === "all" ? "Semua Entitas" : entity)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Entitas</SelectItem>
              {entities.map((ent) => (
                <SelectItem key={ent} value={ent}>
                  {ent}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-[#64748B]">Dari (WIB):</span>
            <Input
              type="date"
              aria-label="Tanggal mulai WIB"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-9 w-[148px] border-[#CBD5E1] bg-white text-[13px]"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[12px] text-[#64748B]">Sampai (WIB):</span>
            <Input
              type="date"
              aria-label="Tanggal akhir WIB"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-9 w-[148px] border-[#CBD5E1] bg-white text-[13px]"
            />
          </div>

          {activeFilterCount > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-9 gap-1.5 text-[13px] text-[#475569] hover:text-[#0F172A]"
            >
              <RotateCcw className="size-3.5" />
              Reset filter
            </Button>
          ) : null}
        </div>

        {/* Error state */}
        {errorMessage ? (
          <div className="flex items-center justify-between gap-3 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
              <span>{errorMessage}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={triggerReload}
              className="h-8 border-[#FECACA] bg-white text-[#991B1B]"
            >
              Coba lagi
            </Button>
          </div>
        ) : null}

        {/* Tabel audit compact */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Waktu (WIB)
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Aktor
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Aksi
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Entitas
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Ringkasan
                </TableHead>
                <TableHead className="h-9 px-4 text-right text-[12px] font-semibold text-[#475569]">
                  Inspeksi
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <TableRow
                    key={idx}
                    className="h-10 border-b border-[#F1F5F9]"
                  >
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-36" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-5 w-20" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-48" />
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Skeleton className="ml-auto h-7 w-16" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <History
                        className="size-8 text-[#94A3B8]"
                        strokeWidth={1.5}
                      />
                      <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                        Belum ada catatan audit
                      </p>
                      <p className="mt-1 text-[13px] text-[#64748B]">
                        Setiap penambahan, perubahan, atau penonaktifan data
                        akan otomatis terekam di sini.
                      </p>
                      {activeFilterCount > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={resetFilters}
                          className="mt-3 h-8 border-[#CBD5E1]"
                        >
                          Reset filter
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow
                    key={row.id}
                    onClick={() => setSelectedLog(row)}
                    className="h-10 cursor-pointer border-b border-[#F1F5F9] text-[13px] text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 whitespace-nowrap text-[#475569] tabular-nums">
                      {formatWibCompact(row.createdAt)}
                    </TableCell>
                    <TableCell className="px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#0F172A]">
                          {row.actorName}
                        </span>
                        <RoleBadge role={row.actorRole} />
                      </div>
                    </TableCell>
                    <TableCell className="px-4">
                      <AuditActionBadge action={row.action} />
                    </TableCell>
                    <TableCell className="px-4 font-mono text-[12px] text-[#334155]">
                      {row.entity}#{row.entityId}
                    </TableCell>
                    <TableCell className="max-w-[320px] truncate px-4 text-[#475569]">
                      {summarizeChange(row)}
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLog(row);
                        }}
                        className="h-8 gap-1 border-[#CBD5E1] bg-white px-2.5 text-[12px] text-[#334155]"
                      >
                        <FileSearch className="size-3.5" />
                        Detail
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Bar pagination */}
        <div className="flex flex-col gap-3 border-t border-[#E2E8F0] px-4 py-3 text-[12px] text-[#475569] sm:flex-row sm:items-center sm:justify-between">
          <p className="tabular-nums">
            Menampilkan{" "}
            <span className="font-medium text-[#0F172A]">
              {rangeStart}–{rangeEnd}
            </span>{" "}
            dari{" "}
            <span className="font-medium text-[#0F172A]">
              {total.toLocaleString("id-ID")}
            </span>{" "}
            catatan
          </p>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Baris:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(val) => {
                  setPageSize(Number(val ?? "25"));
                  setPage(1);
                }}
              >
                <SelectTrigger
                  aria-label="Jumlah baris per halaman"
                  size="sm"
                  className="h-8 w-[72px] border-[#CBD5E1] bg-white text-[12px]"
                >
                  <SelectValue>{() => String(pageSize)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <SelectItem key={size} value={size}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Halaman sebelumnya"
                title="Halaman sebelumnya"
                className="size-8 border-[#CBD5E1]"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Halaman berikutnya"
                title="Halaman berikutnya"
                className="size-8 border-[#CBD5E1]"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Sheet Detail Diff Sebelum vs Sesudah */}
      <Sheet
        open={Boolean(selectedLog)}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(null);
        }}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto border-l border-[#E2E8F0] bg-white sm:max-w-2xl"
        >
          {selectedLog ? (
            <>
              <SheetHeader className="border-b border-[#E2E8F0] px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <AuditActionBadge action={selectedLog.action} />
                  <span className="font-mono text-[12px] text-[#475569]">
                    {selectedLog.entity}#{selectedLog.entityId}
                  </span>
                </div>
                <SheetTitle className="mt-1 text-[16px] font-semibold text-[#0F172A]">
                  Detail Perubahan Audit #{selectedLog.id}
                </SheetTitle>
                <SheetDescription className="text-[12px] text-[#64748B]">
                  {formatWibDateTime(selectedLog.createdAt)} • Oleh{" "}
                  <span className="font-medium text-[#0F172A]">
                    {selectedLog.actorName}
                  </span>{" "}
                  (@{selectedLog.actorUsername})
                </SheetDescription>
              </SheetHeader>

              <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-[12px] font-semibold text-[#475569]">
                    Sebelum (before_data)
                  </p>
                  <pre className="max-h-[65vh] overflow-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-[12px] leading-relaxed text-[#0F172A]">
                    {selectedLog.beforeData
                      ? JSON.stringify(selectedLog.beforeData, null, 2)
                      : "null (tidak ada data sebelumnya)"}
                  </pre>
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] font-semibold text-[#475569]">
                    Sesudah (after_data)
                  </p>
                  <pre className="max-h-[65vh] overflow-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-[12px] leading-relaxed text-[#0F172A]">
                    {selectedLog.afterData
                      ? JSON.stringify(selectedLog.afterData, null, 2)
                      : "null"}
                  </pre>
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
