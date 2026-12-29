import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { offices, users } from "@/db/schema";
import { loginPasswordSchema, verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";

const mobileLoginSchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi").max(100),
  password: loginPasswordSchema,
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = mobileLoginSchema.safeParse(body);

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
    const coordinatorUser = alias(users, "coordinator_user");

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        passwordHash: users.passwordHash,
        role: users.role,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
        officeId: offices.id,
        officeName: offices.name,
        officeLat: offices.latitude,
        officeLng: offices.longitude,
        officeRadiusM: offices.radiusM,
        coordinatorId: coordinatorUser.id,
        coordinatorName: coordinatorUser.name,
        coordinatorUsername: coordinatorUser.username,
      })
      .from(users)
      .leftJoin(offices, eq(users.officeId, offices.id))
      .leftJoin(coordinatorUser, eq(users.coordinatorId, coordinatorUser.id))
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

    // PRD 2.1: Aplikasi mobile HANYA untuk role petugas; tolak role web (superuser/admin/koordinator).
    if (user.role !== "petugas") {
      return NextResponse.json(
        {
          error:
            "Akun web (superuser/admin/koordinator) tidak dapat masuk melalui aplikasi mobile.",
          code: "ROLE_NOT_ALLOWED_MOBILE",
        },
        { status: 403 }
      );
    }

    const session = await createSession(user.id, "mobile");

    return NextResponse.json({
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        office:
          user.officeId !== null &&
          user.officeName !== null &&
          user.officeLat !== null &&
          user.officeLng !== null &&
          user.officeRadiusM !== null
            ? {
                id: user.officeId,
                name: user.officeName,
                latitude: user.officeLat,
                longitude: user.officeLng,
                radiusM: user.officeRadiusM,
              }
            : null,
        coordinator:
          user.coordinatorId !== null &&
          user.coordinatorName !== null &&
          user.coordinatorUsername !== null
            ? {
                id: user.coordinatorId,
                name: user.coordinatorName,
                username: user.coordinatorUsername,
              }
            : null,
      },
    });
  } catch (error) {
    console.error("Error saat mobile login:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses login mobile." },
      { status: 500 }
    );
  }
}
