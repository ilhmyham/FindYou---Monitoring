import { and, count, eq, isNull, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { offices, users } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import {
  ADMIN_ROLES,
  canManageTargetRole,
  requireApiSession,
} from "@/lib/auth/guards";
import { hashPassword, passwordSchema } from "@/lib/auth/password";
import { revokeAllUserSessions } from "@/lib/auth/session";

const updateUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama minimal 2 karakter")
    .max(120, "Nama maksimal 120 karakter")
    .optional(),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(50, "Username maksimal 50 karakter")
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "Username hanya boleh berisi huruf, angka, titik, garis bawah, atau strip"
    )
    .optional(),
  password: passwordSchema.optional(),
  role: z.enum(["admin", "koordinator", "petugas"]).optional(),
  coordinatorId: z.number().int().positive().nullable().optional(),
  officeId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

function parseId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const actor = guard.session.user;
  const { id: rawId } = await context.params;
  const targetId = parseId(rawId);

  if (!targetId) {
    return NextResponse.json(
      { error: "ID pengguna tidak valid." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = updateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Data perubahan tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        coordinatorId: users.coordinatorId,
        officeId: users.officeId,
        isActive: users.isActive,
        createdAt: users.createdAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Pengguna tidak ditemukan." },
        { status: 404 }
      );
    }

    if (existing.deletedAt !== null) {
      return NextResponse.json(
        { error: "Akun yang sudah di-soft-delete tidak dapat diubah." },
        { status: 400 }
      );
    }

    const isSelf = existing.id === actor.id;
    if (!isSelf && !canManageTargetRole(actor.role, existing.role)) {
      return NextResponse.json(
        { error: "Anda tidak memiliki izin mengubah akun dengan role ini." },
        { status: 403 }
      );
    }

    const input = parsed.data;

    if (isSelf && input.role && input.role !== existing.role) {
      return NextResponse.json(
        { error: "Anda tidak dapat mengubah role akun sendiri." },
        { status: 400 }
      );
    }

    if (isSelf && input.isActive === false) {
      return NextResponse.json(
        { error: "Anda tidak dapat menonaktifkan akun sendiri." },
        { status: 400 }
      );
    }

    const nextRole = input.role ?? existing.role;
    if (
      !isSelf &&
      nextRole !== existing.role &&
      !canManageTargetRole(actor.role, nextRole)
    ) {
      return NextResponse.json(
        { error: "Anda tidak memiliki izin menetapkan role tujuan ini." },
        { status: 403 }
      );
    }

    // Jika koordinator diubah rolenya atau dinonaktifkan, pastikan tidak masih membawahi petugas aktif
    if (
      existing.role === "koordinator" &&
      (nextRole !== "koordinator" || input.isActive === false)
    ) {
      const [{ activeSubordinates }] = await db
        .select({ activeSubordinates: count() })
        .from(users)
        .where(
          and(
            eq(users.coordinatorId, existing.id),
            eq(users.isActive, true),
            isNull(users.deletedAt)
          )
        );
      if (Number(activeSubordinates) > 0) {
        return NextResponse.json(
          {
            error:
              "Koordinator masih membawahi petugas aktif. Pindahkan petugas ke koordinator lain terlebih dahulu.",
          },
          { status: 400 }
        );
      }
    }

    const nextOfficeId =
      input.officeId !== undefined ? input.officeId : existing.officeId;
    let nextCoordinatorId: number | null =
      input.coordinatorId !== undefined
        ? input.coordinatorId
        : existing.coordinatorId;

    if (nextRole === "petugas") {
      if (!nextCoordinatorId) {
        return NextResponse.json(
          { error: "Petugas wajib memiliki seorang Koordinator." },
          { status: 400 }
        );
      }
      if (!nextOfficeId) {
        return NextResponse.json(
          { error: "Petugas wajib memiliki satu Kantor." },
          { status: 400 }
        );
      }
      if (nextCoordinatorId === existing.id) {
        return NextResponse.json(
          { error: "Pengguna tidak dapat menjadi koordinator bagi dirinya sendiri." },
          { status: 400 }
        );
      }

      const [coord] = await db
        .select({
          id: users.id,
          role: users.role,
          isActive: users.isActive,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, nextCoordinatorId))
        .limit(1);

      if (
        !coord ||
        coord.role !== "koordinator" ||
        coord.deletedAt !== null ||
        !coord.isActive
      ) {
        return NextResponse.json(
          {
            error:
              "Koordinator yang dipilih harus ber-role koordinator dan berstatus aktif.",
          },
          { status: 400 }
        );
      }
    } else {
      nextCoordinatorId = null;
    }

    if (nextOfficeId !== null) {
      const [office] = await db
        .select({ id: offices.id })
        .from(offices)
        .where(eq(offices.id, nextOfficeId))
        .limit(1);
      if (!office) {
        return NextResponse.json(
          { error: "Kantor yang dipilih tidak ditemukan." },
          { status: 400 }
        );
      }
    }

    const nextUsername = input.username ?? existing.username;
    if (nextUsername !== existing.username) {
      const duplicate = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.username, nextUsername), ne(users.id, existing.id)))
        .limit(1);
      if (duplicate[0]) {
        return NextResponse.json(
          { error: "Username sudah digunakan oleh akun lain." },
          { status: 409 }
        );
      }
    }

    const nextIsActive = input.isActive ?? existing.isActive;
    const passwordChanged = Boolean(input.password);
    const deactivated = existing.isActive && !nextIsActive;
    const newPasswordHash = input.password
      ? await hashPassword(input.password)
      : undefined;

    const updated = await db.transaction(async (tx) => {
      const updatePayload: Partial<typeof users.$inferInsert> = {
        name: input.name ?? existing.name,
        username: nextUsername,
        role: nextRole,
        coordinatorId: nextCoordinatorId,
        officeId: nextOfficeId,
        isActive: nextIsActive,
      };
      if (newPasswordHash) {
        updatePayload.passwordHash = newPasswordHash;
      }

      const [saved] = await tx
        .update(users)
        .set(updatePayload)
        .where(eq(users.id, existing.id))
        .returning({
          id: users.id,
          name: users.name,
          username: users.username,
          role: users.role,
          coordinatorId: users.coordinatorId,
          officeId: users.officeId,
          isActive: users.isActive,
          createdAt: users.createdAt,
          deletedAt: users.deletedAt,
        });

      // Cabut semua sesi aktif saat akun dinonaktifkan atau password diubah
      if (passwordChanged || deactivated) {
        await revokeAllUserSessions(existing.id, tx);
      }

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "update",
          entity: "users",
          entityId: existing.id,
          beforeData: existing,
          afterData: {
            ...saved,
            ...(passwordChanged ? { password_changed: true } : {}),
          },
        },
        tx
      );

      return saved;
    });

    return NextResponse.json({
      data: updated,
      sessionsRevoked: passwordChanged || deactivated,
    });
  } catch (error) {
    console.error("Gagal memperbarui pengguna:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memperbarui data pengguna." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const actor = guard.session.user;
  const { id: rawId } = await context.params;
  const targetId = parseId(rawId);

  if (!targetId) {
    return NextResponse.json(
      { error: "ID pengguna tidak valid." },
      { status: 400 }
    );
  }

  if (targetId === actor.id) {
    return NextResponse.json(
      { error: "Anda tidak dapat menonaktifkan akun sendiri." },
      { status: 400 }
    );
  }

  try {
    const [existing] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        coordinatorId: users.coordinatorId,
        officeId: users.officeId,
        isActive: users.isActive,
        createdAt: users.createdAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Pengguna tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!canManageTargetRole(actor.role, existing.role)) {
      return NextResponse.json(
        { error: "Anda tidak memiliki izin menonaktifkan akun dengan role ini." },
        { status: 403 }
      );
    }

    if (existing.deletedAt !== null) {
      return NextResponse.json(
        { error: "Akun ini sudah dinonaktifkan sebelumnya." },
        { status: 400 }
      );
    }

    if (existing.role === "koordinator") {
      const [{ activeSubordinates }] = await db
        .select({ activeSubordinates: count() })
        .from(users)
        .where(
          and(
            eq(users.coordinatorId, existing.id),
            eq(users.isActive, true),
            isNull(users.deletedAt)
          )
        );
      if (Number(activeSubordinates) > 0) {
        return NextResponse.json(
          {
            error:
              "Koordinator masih membawahi petugas aktif. Pindahkan petugas ke koordinator lain terlebih dahulu.",
          },
          { status: 400 }
        );
      }
    }

    const now = new Date();
    const deleted = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          isActive: false,
          deletedAt: now,
        })
        .where(eq(users.id, existing.id))
        .returning({
          id: users.id,
          name: users.name,
          username: users.username,
          role: users.role,
          coordinatorId: users.coordinatorId,
          officeId: users.officeId,
          isActive: users.isActive,
          createdAt: users.createdAt,
          deletedAt: users.deletedAt,
        });

      await revokeAllUserSessions(existing.id, tx);

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "delete",
          entity: "users",
          entityId: existing.id,
          beforeData: existing,
          afterData: updated,
        },
        tx
      );

      return updated;
    });

    return NextResponse.json({
      data: deleted,
      message: "Akun berhasil dinonaktifkan dan seluruh sesi aktif telah dicabut.",
    });
  } catch (error) {
    console.error("Gagal menonaktifkan pengguna:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menonaktifkan pengguna." },
      { status: 500 }
    );
  }
}
