"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Scale,
  Settings,
  Table2,
  UserCog,
  UsersRound,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { AuthenticatedUser } from "@/lib/auth/session";
import {
  SIDEBAR_NAV_GROUPS,
  type NavItemConfig,
} from "@/lib/domain/constants";
import { RoleBadge } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

const ICON_MAP: Record<NavItemConfig["icon"], React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  "layout-dashboard": LayoutDashboard,
  "users-round": UsersRound,
  "map-pin": MapPin,
  "calendar-check": CalendarCheck,
  "alert-triangle": AlertTriangle,
  "file-spreadsheet": FileSpreadsheet,
  "clipboard-check": ClipboardCheck,
  "table-2": Table2,
  scale: Scale,
  "user-cog": UserCog,
  history: History,
  settings: Settings,
};

interface AppShellProps {
  user: AuthenticatedUser;
  children: React.ReactNode;
}

function SidebarContent({
  user,
  onNavigate,
  onLogout,
  loggingOut,
}: {
  user: AuthenticatedUser;
  onNavigate?: () => void;
  onLogout: () => void;
  loggingOut: boolean;
}) {
  const pathname = usePathname();
  const webRole = user.role === "petugas" ? null : user.role;

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Brand header */}
      <div className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-[#E2E8F0] px-4">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-white">
          <Zap className="size-4" strokeWidth={2} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-semibold tracking-tight text-[#0F172A]">
            Monitoring PLN
          </p>
          <p className="truncate text-[10.5px] font-medium text-[#64748B]">
            Operasional PT DEI
          </p>
        </div>
      </div>

      {/* Navigation groups */}
      <nav
        aria-label="Navigasi utama"
        className="flex-1 space-y-3 overflow-y-auto px-3 py-2.5"
      >
        {SIDEBAR_NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(
            (item) =>
              item.available && webRole !== null && item.roles.includes(webRole)
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.title} className="space-y-0.5">
              <p className="px-2.5 pb-0.5 text-[10.5px] font-semibold tracking-wider text-[#64748B] uppercase">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = ICON_MAP[item.icon];
                  const isActive =
                    item.available &&
                    (pathname === item.href ||
                      pathname.startsWith(`${item.href}/`));

                  if (!item.available) {
                    return (
                      <div
                        key={item.href}
                        aria-disabled="true"
                        title={`${item.label} (akan hadir pada tahap berikutnya)`}
                        className="flex h-8 items-center justify-between rounded-lg px-2.5 text-[13px] text-[#64748B]/80 select-none"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className="size-4 shrink-0 text-[#94A3B8]"
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-[#64748B]">
                          Segera
                        </span>
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onNavigate}
                      className={cn(
                        "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors",
                        isActive
                          ? "bg-[#EFF6FF] text-[#1D4ED8]"
                          : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          isActive ? "text-[#1D4ED8]" : "text-[#475569]"
                        )}
                        strokeWidth={1.75}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Bottom user profile + logout block */}
      <div className="shrink-0 border-t border-[#E2E8F0] p-2.5">
        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-semibold text-[#0F172A]">
                {user.name}
              </p>
              <p className="truncate font-mono text-[11px] text-[#64748B]">
                @{user.username}
              </p>
            </div>
            <RoleBadge role={user.role} />
          </div>
          {user.officeName ? (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#475569]">
              <Building2 className="size-3.5 shrink-0 text-[#64748B]" />
              <span className="truncate" title={user.officeName}>
                {user.officeName}
              </span>
            </div>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loggingOut}
            onClick={onLogout}
            aria-label="Keluar dari sistem"
            title="Keluar dari sistem"
            className="mt-2 h-8 w-full justify-center gap-2 border-[#CBD5E1] bg-white text-[12.5px] font-medium text-[#334155] hover:bg-[#FEF2F2] hover:text-[#991B1B] hover:border-[#FECACA]"
          >
            <LogOut className="size-3.5" strokeWidth={1.75} />
            {loggingOut ? "Keluar..." : "Keluar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ user, children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isFullWidthPage =
    pathname === "/peta" ||
    pathname.startsWith("/peta/") ||
    pathname === "/qa" ||
    pathname.startsWith("/qa/");
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) {
        toast.error("Gagal keluar dari sesi. Silakan coba lagi.");
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      toast.error("Koneksi terganggu saat keluar.");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-[#F4F6F9]">
      {/* Fixed desktop sidebar (>= 1024px) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-[248px] lg:border-r lg:border-[#E2E8F0]">
        <SidebarContent
          user={user}
          onLogout={handleLogout}
          loggingOut={loggingOut}
        />
      </aside>

      {/* Tablet/mobile drawer (< 1024px) */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[264px] p-0" showCloseButton={true}>
          <SheetHeader className="sr-only">
            <SheetTitle>Menu Navigasi</SheetTitle>
          </SheetHeader>
          <SidebarContent
            user={user}
            onNavigate={() => setMobileOpen(false)}
            onLogout={handleLogout}
            loggingOut={loggingOut}
          />
        </SheetContent>
      </Sheet>

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[248px]">
        {/* Mobile/tablet top bar */}
        <header className="sticky top-0 z-20 flex h-[60px] items-center justify-between border-b border-[#E2E8F0] bg-white px-4 lg:hidden">
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-label="Buka menu navigasi"
              title="Buka menu navigasi"
              onClick={() => setMobileOpen(true)}
              className="border-[#CBD5E1]"
            >
              <Menu className="size-5 text-[#0F172A]" />
            </Button>
            <div className="flex items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-md bg-[#0F172A] text-white">
                <Zap className="size-3.5" />
              </div>
              <span className="text-[14px] font-semibold text-[#0F172A]">
                Monitoring PLN
              </span>
            </div>
          </div>
          <RoleBadge role={user.role} />
        </header>

        <main
          className={cn(
            "w-full flex-1",
            isFullWidthPage
              ? "p-3 lg:p-4"
              : "mx-auto max-w-[1440px] p-5 lg:p-6"
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
