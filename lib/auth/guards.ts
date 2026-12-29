import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import type { SessionChannel, UserRole } from "@/db/schema";
import {
  extractBearerToken,
  SESSION_COOKIE_NAME,
  validateSessionToken,
  type ActiveSession,
} from "@/lib/auth/session";

export const WEB_ROLES: Exclude<UserRole, "petugas">[] = [
  "superuser",
  "admin",
  "koordinator",
];

export const ADMIN_ROLES: Exclude<UserRole, "petugas" | "koordinator">[] = [
  "superuser",
  "admin",
];

export function isWebRole(role: UserRole): role is Exclude<UserRole, "petugas"> {
  return role !== "petugas";
}

/**
 * Matriks hak kelola akun sesuai PRD 2.1:
 * - Superuser dapat mengelola admin, koordinator, petugas (dan superuser lain bila diperlukan, kecuali nonaktif/hapus diri sendiri).
 * - Admin hanya dapat mengelola koordinator dan petugas.
 * - Koordinator & Petugas tidak dapat mengelola akun.
 */
export function canManageTargetRole(
  actorRole: UserRole,
  targetRole: UserRole
): boolean {
  if (actorRole === "superuser") {
    return (
      targetRole === "admin" ||
      targetRole === "koordinator" ||
      targetRole === "petugas"
    );
  }
  if (actorRole === "admin") {
    return targetRole === "koordinator" || targetRole === "petugas";
  }
  return false;
}

export function getManageableRoles(actorRole: UserRole): UserRole[] {
  if (actorRole === "superuser") {
    return ["admin", "koordinator", "petugas"];
  }
  if (actorRole === "admin") {
    return ["koordinator", "petugas"];
  }
  return [];
}

/**
 * Ambil sesi web aktif dari Server Component / Server Action.
 */
export async function getWebSession(): Promise<ActiveSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return validateSessionToken(token, ["web"]);
}

/**
 * Guard untuk halaman Server Component di dalam app/(dashboard).
 */
export async function requireWebPageSession(
  allowedRoles: UserRole[] = WEB_ROLES
): Promise<ActiveSession> {
  const session = await getWebSession();
  if (!session) {
    redirect("/login");
  }
  if (!allowedRoles.includes(session.user.role)) {
    redirect("/dashboard?error=forbidden");
  }
  return session;
}

export type ApiGuardResult =
  | { ok: true; session: ActiveSession }
  | { ok: false; response: NextResponse };

/**
 * Guard server-side untuk API route web & mobile.
 * Mengembalikan 401 jika tidak terautentikasi dan 403 jika role tidak diizinkan.
 */
export async function requireApiSession(
  request: Request,
  options: {
    roles?: UserRole[];
    channels?: SessionChannel[];
  } = {}
): Promise<ApiGuardResult> {
  const allowedChannels: SessionChannel[] = options.channels ?? ["web"];
  let rawToken: string | null = null;

  if (allowedChannels.includes("mobile")) {
    rawToken = extractBearerToken(request);
  }
  if (!rawToken && allowedChannels.includes("web")) {
    const cookieStore = await cookies();
    rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  }

  // Jika endpoint khusus web dipanggil memakai Bearer token mobile yang sah (mis. akun petugas),
  // kembalikan 403 Forbidden (bukan 401) karena pengguna terautentikasi namun tidak berhak.
  if (!rawToken && !allowedChannels.includes("mobile")) {
    const bearerToken = extractBearerToken(request);
    if (bearerToken) {
      const mobileSession = await validateSessionToken(bearerToken, ["mobile"]);
      if (mobileSession) {
        return {
          ok: false,
          response: NextResponse.json(
            {
              error:
                "Akun mobile / petugas tidak memiliki izin mengakses sumber daya web ini.",
            },
            { status: 403 }
          ),
        };
      }
    }
  }

  const session = await validateSessionToken(rawToken, allowedChannels);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sesi tidak valid atau telah berakhir. Silakan masuk kembali." },
        { status: 401 }
      ),
    };
  }

  if (options.roles && !options.roles.includes(session.user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Anda tidak memiliki izin untuk mengakses sumber daya ini." },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session };
}

export type MobileGuardResult =
  | { ok: true; session: ActiveSession; token: string }
  | { ok: false; response: NextResponse };

/**
 * Guard khusus endpoint /api/mobile/*.
 * Wajib memakai Authorization: Bearer <token> dengan channel = 'mobile'
 * dan akun role 'petugas' yang aktif serta belum di-soft-delete.
 * Tidak pernah menerima cookie sesi web.
 */
export async function requireMobileSession(
  request: Request
): Promise<MobileGuardResult> {
  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Header Authorization Bearer token wajib disertakan untuk API mobile.",
        },
        { status: 401 }
      ),
    };
  }

  const session = await validateSessionToken(token, ["mobile"]);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Token sesi mobile tidak valid, telah berakhir, atau akun tidak aktif.",
        },
        { status: 401 }
      ),
    };
  }

  if (session.user.role !== "petugas") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "API mobile hanya diizinkan untuk akun petugas." },
        { status: 403 }
      ),
    };
  }

  return { ok: true, session, token };
}
