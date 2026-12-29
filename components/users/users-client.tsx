"use client";

import * as React from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type { UserRole } from "@/db/schema";
import {
  canManageTargetRole,
  getManageableRoles,
} from "@/lib/auth/guards-client";
import { USER_ROLE_META } from "@/lib/domain/constants";
import {
  AccountStatusBadge,
  RoleBadge,
} from "@/components/domain/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface UserRow {
  id: number;
  name: string;
  username: string;
  role: UserRole;
  coordinatorId: number | null;
  coordinatorName: string | null;
  officeId: number | null;
  officeName: string | null;
  isActive: boolean;
  createdAt: string;
  deletedAt: string | null;
}

export interface OfficeOption {
  id: number;
  name: string;
}

export interface CoordinatorOption {
  id: number;
  name: string;
  username: string;
}

interface UsersClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
  initialOffices: OfficeOption[];
}

const ROLE_FILTER_LABELS: Record<string, string> = {
  all: "Semua Role",
  superuser: "Superuser",
  admin: "Admin",
  koordinator: "Koordinator",
  petugas: "Petugas",
};

const STATUS_FILTER_LABELS: Record<string, string> = {
  all: "Semua Status",
  active: "Aktif",
  inactive: "Nonaktif",
};

const PAGE_SIZE_OPTIONS = ["25", "50", "100"];

export function UsersClient({
  currentUserId,
  currentUserRole,
  initialOffices,
}: UsersClientProps) {
  const manageableRoles = React.useMemo(
    () => getManageableRoles(currentUserRole),
    [currentUserRole]
  );

  // Filter & pagination state
  const [searchInput, setSearchInput] = React.useState("");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("all");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);

  // Data state
  const [rows, setRows] = React.useState<UserRow[]>([]);
  const [coordinators, setCoordinators] = React.useState<CoordinatorOption[]>(
    []
  );
  const [offices] = React.useState<OfficeOption[]>(initialOffices);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [loadedKey, setLoadedKey] = React.useState<string>("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const requestKey = `${page}|${pageSize}|${roleFilter}|${statusFilter}|${searchQuery}|${refreshTick}`;
  const loading = loadedKey !== requestKey;

  // Form dialog state
  const [formOpen, setFormOpen] = React.useState(false);
  const [editingUser, setEditingUser] = React.useState<UserRow | null>(null);
  const [formName, setFormName] = React.useState("");
  const [formUsername, setFormUsername] = React.useState("");
  const [formPassword, setFormPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [formRole, setFormRole] = React.useState<UserRole>(
    manageableRoles[0] ?? "petugas"
  );
  const [formCoordinatorId, setFormCoordinatorId] = React.useState<string>("");
  const [formOfficeId, setFormOfficeId] = React.useState<string>("");
  const [formIsActive, setFormIsActive] = React.useState<string>("true");
  const [formSubmitting, setFormSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>(
    {}
  );

  // Soft-delete AlertDialog state
  const [deleteTarget, setDeleteTarget] = React.useState<UserRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  // Debounce search input
  React.useEffect(() => {
    const handle = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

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
        if (searchQuery) params.set("search", searchQuery);
        if (roleFilter !== "all") params.set("role", roleFilter);
        if (statusFilter !== "all") params.set("status", statusFilter);

        const res = await fetch(`/api/users?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMessage(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat daftar pengguna."
          );
          setLoadedKey(requestKey);
          return;
        }

        setErrorMessage(null);
        setRows(json.data ?? []);
        setCoordinators(json.coordinators ?? []);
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
  }, [page, pageSize, requestKey, roleFilter, searchQuery, statusFilter]);

  const activeFilterCount =
    (searchQuery ? 1 : 0) +
    (roleFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0);

  function resetFilters() {
    setSearchInput("");
    setSearchQuery("");
    setRoleFilter("all");
    setStatusFilter("all");
    setPage(1);
  }

  function openCreateDialog() {
    setEditingUser(null);
    setFormName("");
    setFormUsername("");
    setFormPassword("");
    setShowPassword(false);
    setFormRole(manageableRoles[0] ?? "petugas");
    setFormCoordinatorId("");
    setFormOfficeId(offices[0] ? String(offices[0].id) : "");
    setFormIsActive("true");
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  }

  function openEditDialog(target: UserRow) {
    setEditingUser(target);
    setFormName(target.name);
    setFormUsername(target.username);
    setFormPassword("");
    setShowPassword(false);
    setFormRole(target.role);
    setFormCoordinatorId(
      target.coordinatorId ? String(target.coordinatorId) : ""
    );
    setFormOfficeId(target.officeId ? String(target.officeId) : "none");
    setFormIsActive(target.isActive ? "true" : "false");
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  }

  function validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (formName.trim().length < 2) {
      errors.name = "Nama minimal 2 karakter.";
    }
    if (!/^[a-zA-Z0-9._-]{3,50}$/.test(formUsername.trim())) {
      errors.username =
        "Username 3–50 karakter (huruf, angka, titik, garis bawah, atau strip).";
    }
    if (!editingUser) {
      if (formPassword.length < 8) {
        errors.password = "Password minimal 8 karakter.";
      } else if (new TextEncoder().encode(formPassword).length > 72) {
        errors.password = "Password maksimal 72 byte UTF-8.";
      }
    } else if (formPassword.length > 0) {
      if (formPassword.length < 8) {
        errors.password = "Password baru minimal 8 karakter.";
      } else if (new TextEncoder().encode(formPassword).length > 72) {
        errors.password = "Password maksimal 72 byte UTF-8.";
      }
    }
    if (formRole === "petugas") {
      if (!formCoordinatorId) {
        errors.coordinatorId = "Petugas wajib memiliki seorang Koordinator.";
      }
      if (!formOfficeId || formOfficeId === "none") {
        errors.officeId = "Petugas wajib memiliki satu Kantor.";
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!validateForm()) return;

    setFormSubmitting(true);
    try {
      const parsedOfficeId =
        formOfficeId && formOfficeId !== "none" ? Number(formOfficeId) : null;
      const parsedCoordinatorId =
        formRole === "petugas" && formCoordinatorId
          ? Number(formCoordinatorId)
          : null;

      if (!editingUser) {
        const res = await fetch("/api/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            username: formUsername.trim(),
            password: formPassword,
            role: formRole,
            coordinatorId: parsedCoordinatorId,
            officeId: parsedOfficeId,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFormError(
            typeof json.error === "string"
              ? json.error
              : "Gagal menambahkan pengguna."
          );
          return;
        }
        toast.success(`Pengguna ${formName.trim()} berhasil ditambahkan.`);
      } else {
        const payload: Record<string, unknown> = {
          name: formName.trim(),
          username: formUsername.trim(),
          officeId: parsedOfficeId,
          coordinatorId: parsedCoordinatorId,
        };
        if (editingUser.id !== currentUserId) {
          payload.role = formRole;
          payload.isActive = formIsActive === "true";
        }
        if (formPassword.length > 0) {
          payload.password = formPassword;
        }

        const res = await fetch(`/api/users/${editingUser.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFormError(
            typeof json.error === "string"
              ? json.error
              : "Gagal memperbarui pengguna."
          );
          return;
        }
        toast.success(
          json.sessionsRevoked
            ? "Data pengguna diperbarui dan seluruh sesi aktifnya dicabut."
            : "Data pengguna berhasil diperbarui."
        );
      }

      setFormOpen(false);
      triggerReload();
    } catch {
      setFormError("Koneksi ke server terganggu. Silakan coba lagi.");
    } finally {
      setFormSubmitting(false);
    }
  }

  async function handleConfirmSoftDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/users/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          typeof json.error === "string"
            ? json.error
            : "Gagal menonaktifkan pengguna."
        );
        return;
      }
      toast.success(
        `Akun ${deleteTarget.name} dinonaktifkan dan seluruh sesi aktifnya dicabut.`
      );
      setDeleteTarget(null);
      triggerReload();
    } catch {
      toast.error("Koneksi ke server terganggu.");
    } finally {
      setDeleting(false);
    }
  }

  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  const selectedCoordinatorLabel =
    coordinators.find((c) => String(c.id) === formCoordinatorId)?.name ??
    "Pilih koordinator aktif";
  const selectedOfficeLabel =
    formOfficeId === "none" || !formOfficeId
      ? formRole === "petugas"
        ? "Pilih kantor (wajib)"
        : "Tidak ditentukan"
      : offices.find((o) => String(o.id) === formOfficeId)?.name ??
        "Pilih kantor";

  return (
    <div className="space-y-4">
      {/* Header halaman */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Manajemen Pengguna
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Kelola akun Superuser, Admin, Koordinator, dan Petugas lapangan
            sesuai hierarki hak akses.
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreateDialog}
          className="h-9 rounded-lg bg-[#1D4ED8] px-3.5 text-[13px] font-medium text-white hover:bg-[#1E40AF]"
        >
          <Plus className="size-4" strokeWidth={2} />
          Tambah Pengguna
        </Button>
      </div>

      {/* Kartu terpadu: Bar Filter + Tabel + Pagination */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Bar pencarian & filter */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E2E8F0] p-4">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#64748B]" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama atau username..."
              aria-label="Cari nama atau username"
              className="h-9 border-[#CBD5E1] bg-white pl-9 text-[13px]"
            />
          </div>

          <Select
            value={roleFilter}
            onValueChange={(val) => {
              setRoleFilter(val ?? "all");
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label="Filter role"
              className="h-9 w-[160px] border-[#CBD5E1] bg-white text-[13px]"
            >
              <SelectValue>{() => ROLE_FILTER_LABELS[roleFilter]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ROLE_FILTER_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(val) => {
              setStatusFilter(val ?? "all");
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label="Filter status akun"
              className="h-9 w-[150px] border-[#CBD5E1] bg-white text-[13px]"
            >
              <SelectValue>
                {() => STATUS_FILTER_LABELS[statusFilter]}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(STATUS_FILTER_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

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
              className="h-8 border-[#FECACA] bg-white text-[#991B1B] hover:bg-[#FEF2F2]"
            >
              Coba lagi
            </Button>
          </div>
        ) : null}

        {/* Tabel operasional compact */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Nama
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Username
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Role
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Koordinator
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Kantor
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Status
                </TableHead>
                <TableHead className="h-9 px-4 text-right text-[12px] font-semibold text-[#475569]">
                  Aksi
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <TableRow
                    key={idx}
                    className="h-11 border-b border-[#F1F5F9]"
                  >
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-36" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-5 w-20" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-5 w-16" />
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Skeleton className="ml-auto h-7 w-24" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <Users className="size-8 text-[#94A3B8]" strokeWidth={1.5} />
                      <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                        Tidak ada pengguna ditemukan
                      </p>
                      <p className="mt-1 text-[13px] text-[#64748B]">
                        Coba ubah kata kunci pencarian atau filter yang dipilih.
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
                rows.map((row) => {
                  const isSoftDeleted = row.deletedAt !== null;
                  const isSelf = row.id === currentUserId;
                  const canEdit =
                    !isSoftDeleted &&
                    (isSelf || canManageTargetRole(currentUserRole, row.role));
                  const canSoftDelete =
                    !isSoftDeleted &&
                    !isSelf &&
                    canManageTargetRole(currentUserRole, row.role);

                  return (
                    <TableRow
                      key={row.id}
                      className={`h-11 border-b border-[#F1F5F9] text-[13px] hover:bg-[#F8FAFC]/80 ${
                        isSoftDeleted || !row.isActive ? "text-[#64748B]" : "text-[#0F172A]"
                      }`}
                    >
                      <TableCell className="px-4 font-medium">
                        <span>{row.name}</span>
                        {isSelf ? (
                          <span className="ml-1.5 rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D4ED8]">
                            Anda
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-4 font-mono text-[12px] text-[#475569]">
                        {row.username}
                      </TableCell>
                      <TableCell className="px-4">
                        <RoleBadge role={row.role} />
                      </TableCell>
                      <TableCell className="px-4 text-[#475569]">
                        {row.coordinatorName ?? "—"}
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate px-4 text-[#475569]">
                        {row.officeName ?? "—"}
                      </TableCell>
                      <TableCell className="px-4">
                        <AccountStatusBadge
                          isActive={row.isActive}
                          deletedAt={row.deletedAt}
                        />
                      </TableCell>
                      <TableCell className="px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!canEdit}
                            onClick={() => openEditDialog(row)}
                            title={
                              canEdit
                                ? `Ubah data ${row.name}`
                                : "Tidak dapat mengubah akun ini"
                            }
                            className="h-8 gap-1 border-[#CBD5E1] bg-white px-2.5 text-[12px] text-[#334155]"
                          >
                            <Pencil className="size-3.5" />
                            Ubah
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!canSoftDelete}
                            onClick={() => setDeleteTarget(row)}
                            title={
                              canSoftDelete
                                ? `Nonaktifkan ${row.name}`
                                : isSoftDeleted
                                  ? "Akun sudah dinonaktifkan"
                                  : "Tidak dapat menonaktifkan akun ini"
                            }
                            className="h-8 gap-1 border-[#FECACA] bg-white px-2.5 text-[12px] text-[#991B1B] hover:bg-[#FEF2F2] hover:text-[#991B1B] disabled:border-[#E2E8F0] disabled:text-[#94A3B8]"
                          >
                            <UserX className="size-3.5" />
                            Nonaktifkan
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Bar pagination konsisten */}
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
            data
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

      {/* Dialog Tambah / Ubah Pengguna */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              {editingUser ? "Ubah Pengguna" : "Tambah Pengguna Baru"}
            </DialogTitle>
            <DialogDescription className="text-[13px] text-[#475569]">
              {editingUser
                ? "Perbarui informasi akun. Perubahan password atau penonaktifan akan langsung mencabut sesi aktif."
                : "Buat akun internal baru sesuai peran di sistem operasional PT DEI."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleFormSubmit} className="space-y-4">
            {formError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-[12px] text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-[#DC2626]" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label
                htmlFor="user-name"
                className="text-[13px] font-medium text-[#334155]"
              >
                Nama Lengkap
              </Label>
              <Input
                id="user-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="h-9 border-[#CBD5E1] bg-white text-[14px]"
              />
              {fieldErrors.name ? (
                <p className="text-[12px] text-[#DC2626]">{fieldErrors.name}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label
                  htmlFor="user-username"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Username
                </Label>
                <Input
                  id="user-username"
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value)}
                  placeholder="contoh: petugas_07"
                  className="h-9 border-[#CBD5E1] bg-white font-mono text-[13px]"
                />
                {fieldErrors.username ? (
                  <p className="text-[12px] text-[#DC2626]">
                    {fieldErrors.username}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="user-role"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Role
                </Label>
                {editingUser && editingUser.id === currentUserId ? (
                  <Input
                    id="user-role"
                    value={USER_ROLE_META[editingUser.role].label}
                    disabled
                    className="h-9 border-[#E2E8F0] bg-[#F8FAFC] text-[13px]"
                  />
                ) : (
                  <Select
                    value={formRole}
                    onValueChange={(val) => {
                      const next = (val as UserRole) ?? manageableRoles[0];
                      setFormRole(next);
                      if (next !== "petugas") {
                        setFormCoordinatorId("");
                      }
                    }}
                  >
                    <SelectTrigger
                      id="user-role"
                      className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]"
                    >
                      <SelectValue>
                        {() => USER_ROLE_META[formRole]?.label ?? formRole}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {manageableRoles.map((r) => (
                        <SelectItem key={r} value={r}>
                          {USER_ROLE_META[r].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="user-password"
                className="text-[13px] font-medium text-[#334155]"
              >
                {editingUser ? "Password Baru (Opsional)" : "Password"}
              </Label>
              <div className="relative">
                <Input
                  id="user-password"
                  type={showPassword ? "text" : "password"}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder={
                    editingUser
                      ? "Kosongkan jika tidak mengubah password"
                      : "Minimal 8 karakter (maks. 72 byte)"
                  }
                  className="h-9 border-[#CBD5E1] bg-white pr-10 text-[14px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Sembunyikan password" : "Tampilkan password"
                  }
                  title={
                    showPassword ? "Sembunyikan password" : "Tampilkan password"
                  }
                  className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F1F5F9]"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
              {fieldErrors.password ? (
                <p className="text-[12px] text-[#DC2626]">
                  {fieldErrors.password}
                </p>
              ) : null}
            </div>

            {formRole === "petugas" ? (
              <div className="space-y-1.5">
                <Label
                  htmlFor="user-coordinator"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Koordinator <span className="text-[#DC2626]">*</span>
                </Label>
                <Select
                  value={formCoordinatorId}
                  onValueChange={(val) => setFormCoordinatorId(val ?? "")}
                >
                  <SelectTrigger
                    id="user-coordinator"
                    className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]"
                  >
                    <SelectValue>{() => selectedCoordinatorLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {coordinators.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name} (@{c.username})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.coordinatorId ? (
                  <p className="text-[12px] text-[#DC2626]">
                    {fieldErrors.coordinatorId}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label
                htmlFor="user-office"
                className="text-[13px] font-medium text-[#334155]"
              >
                Kantor{" "}
                {formRole === "petugas" ? (
                  <span className="text-[#DC2626]">*</span>
                ) : (
                  <span className="font-normal text-[#64748B]">(Opsional)</span>
                )}
              </Label>
              <Select
                value={formOfficeId}
                onValueChange={(val) => setFormOfficeId(val ?? "none")}
              >
                <SelectTrigger
                  id="user-office"
                  className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]"
                >
                  <SelectValue>{() => selectedOfficeLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {formRole !== "petugas" ? (
                    <SelectItem value="none">Tidak ditentukan</SelectItem>
                  ) : null}
                  {offices.map((o) => (
                    <SelectItem key={o.id} value={String(o.id)}>
                      {o.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.officeId ? (
                <p className="text-[12px] text-[#DC2626]">
                  {fieldErrors.officeId}
                </p>
              ) : null}
            </div>

            {editingUser && editingUser.id !== currentUserId ? (
              <div className="space-y-1.5">
                <Label
                  htmlFor="user-status"
                  className="text-[13px] font-medium text-[#334155]"
                >
                  Status Akun
                </Label>
                <Select
                  value={formIsActive}
                  onValueChange={(val) => setFormIsActive(val ?? "true")}
                >
                  <SelectTrigger
                    id="user-status"
                    className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]"
                  >
                    <SelectValue>
                      {() =>
                        formIsActive === "true"
                          ? "Aktif"
                          : "Nonaktif (cabut sesi aktif)"
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">Aktif</SelectItem>
                    <SelectItem value="false">
                      Nonaktif (cabut sesi aktif)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <DialogFooter className="mt-2">
              <Button
                type="button"
                variant="outline"
                disabled={formSubmitting}
                onClick={() => setFormOpen(false)}
                className="h-9 border-[#CBD5E1]"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={formSubmitting}
                className="h-9 bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
              >
                {formSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : editingUser ? (
                  "Simpan Perubahan"
                ) : (
                  "Buat Pengguna"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* AlertDialog Soft Delete */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="border border-[#E2E8F0] bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              Nonaktifkan Akun Pengguna?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#475569]">
              Akun{" "}
              <span className="font-semibold text-[#0F172A]">
                {deleteTarget?.name}
              </span>{" "}
              (<span className="font-mono">@{deleteTarget?.username}</span>)
              akan dinonaktifkan secara permanen (<em>soft delete</em>). Seluruh
              sesi login web maupun mobile yang aktif akan langsung dicabut.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleting}
              className="h-9 border-[#CBD5E1]"
            >
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={handleConfirmSoftDelete}
              className="h-9 bg-[#DC2626] text-white hover:bg-[#B91C1C]"
            >
              {deleting ? "Memproses..." : "Ya, Nonaktifkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
