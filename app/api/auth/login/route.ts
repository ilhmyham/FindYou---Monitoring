import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { offices, users } from "@/db/schema";
import { loginPasswordSchema, verifyPassword } from "@/lib/auth/password";
import { createSession, setWebSessionCookie } from "@/lib/auth/session";

const loginBodySchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi").max(100),
  password: loginPasswordSchema,
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginBodySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Data login tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { username, password } = parsed.data;

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        passwordHash: users.passwordHash,
        role: users.role,
        coordinatorId: users.coordinatorId,
        officeId: users.officeId,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
        officeName: offices.name,
      })
      .from(users)
      .leftJoin(offices, eq(users.officeId, offices.id))
      .where(eq(users.username, username))
      .limit(1);

    const user = rows[0];
    if (!user || user.deletedAt !== null || !user.isActive) {
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    const passwordValid = await verifyPassword(password, user.passwordHash);
    if (!passwordValid) {
      return NextResponse.json(
        { error: "Username atau password salah." },
        { status: 401 }
      );
    }

    // PRD 2.1: Aplikasi mobile hanya untuk Petugas; Web untuk Superuser, Admin, Koordinator.
    if (user.role === "petugas") {
      return NextResponse.json(
        {
          error:
            "Akun petugas hanya dapat digunakan pada aplikasi mobile, bukan web.",
        },
        { status: 403 }
      );
    }

    const session = await createSession(user.id, "web");
    await setWebSessionCookie(session.token, session.expiresAt);

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        officeId: user.officeId,
        officeName: user.officeName ?? null,
      },
    });
  } catch (error) {
    console.error("Error saat login:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses login. Silakan coba lagi." },
      { status: 500 }
    );
  }
}
