import { and, asc, count, eq, ilike, isNotNull, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { offices, users, type UserRole } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import {
  ADMIN_ROLES,
  canManageTargetRole,
  requireApiSession,
} from "@/lib/auth/guards";
import { hashPassword, passwordSchema } from "@/lib/auth/password";

const createUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama minimal 2 karakter")
    .max(120, "Nama maksimal 120 karakter"),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(50, "Username maksimal 50 karakter")
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "Username hanya boleh berisi huruf, angka, titik, garis bawah, atau strip"
    ),
  password: passwordSchema,
  role: z.enum(["admin", "koordinator", "petugas"], {
    message: "Role tidak valid",
  }),
  coordinatorId: z.number().int().positive().nullable().optional(),
  officeId: z.number().int().positive().nullable().optional(),
});

const ALLOWED_PAGE_SIZES = [25, 50, 100];

export async function GET(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim() ?? "";
  const roleParam = searchParams.get("role")?.trim() ?? "all";
  const statusParam = searchParams.get("status")?.trim() ?? "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = ALLOWED_PAGE_SIZES.includes(rawPageSize) ? rawPageSize : 25;

  const conditions = [];

  if (search) {
    conditions.push(
      or(ilike(users.name, `%${search}%`), ilike(users.username, `%${search}%`))
    );
  }

  if (
    roleParam === "superuser" ||
    roleParam === "admin" ||
    roleParam === "koordinator" ||
    roleParam === "petugas"
  ) {
    conditions.push(eq(users.role, roleParam as UserRole));
  }

  if (statusParam === "active") {
    conditions.push(and(eq(users.isActive, true), isNull(users.deletedAt)));
  } else if (statusParam === "inactive") {
    conditions.push(or(eq(users.isActive, false), isNotNull(users.deletedAt)));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const coordinatorAlias = alias(users, "coordinator_user");

  const [{ total }] = await db
    .select({ total: count() })
    .from(users)
    .where(whereClause);

  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
      coordinatorId: users.coordinatorId,
      coordinatorName: coordinatorAlias.name,
      officeId: users.officeId,
      officeName: offices.name,
      isActive: users.isActive,
      createdAt: users.createdAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .leftJoin(coordinatorAlias, eq(users.coordinatorId, coordinatorAlias.id))
    .leftJoin(offices, eq(users.officeId, offices.id))
    .where(whereClause)
    .orderBy(asc(users.role), asc(users.name))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const activeCoordinators = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
    })
    .from(users)
    .where(
      and(
        eq(users.role, "koordinator"),
        eq(users.isActive, true),
        isNull(users.deletedAt)
      )
    )
    .orderBy(asc(users.name));

  return NextResponse.json({
    data: rows,
    pagination: {
      page,
      pageSize,
      total: Number(total),
      totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)),
    },
    coordinators: activeCoordinators,
  });
}

export async function POST(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const actor = guard.session.user;

  try {
    const body = await request.json().catch(() => null);
    const parsed = createUserSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Data pengguna tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;

    if (!canManageTargetRole(actor.role, input.role)) {
      return NextResponse.json(
        {
          error: `Role ${actor.role} tidak memiliki izin membuat akun dengan role ${input.role}.`,
        },
        { status: 403 }
      );
    }

    let coordinatorId: number | null = null;
    const officeId: number | null = input.officeId ?? null;

    if (input.role === "petugas") {
      if (!input.coordinatorId) {
        return NextResponse.json(
          { error: "Petugas wajib memiliki seorang Koordinator." },
          { status: 400 }
        );
      }
      if (!officeId) {
        return NextResponse.json(
          { error: "Petugas wajib memiliki satu Kantor." },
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
        .where(eq(users.id, input.coordinatorId))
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

      coordinatorId = coord.id;
    } else if (input.coordinatorId) {
      return NextResponse.json(
        {
          error: "Hanya akun ber-role petugas yang dapat memiliki Koordinator.",
        },
        { status: 400 }
      );
    }

    if (officeId !== null) {
      const [office] = await db
        .select({ id: offices.id })
        .from(offices)
        .where(eq(offices.id, officeId))
        .limit(1);
      if (!office) {
        return NextResponse.json(
          { error: "Kantor yang dipilih tidak ditemukan." },
          { status: 400 }
        );
      }
    }

    const existingUsername = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, input.username))
      .limit(1);

    if (existingUsername[0]) {
      return NextResponse.json(
        { error: "Username sudah digunakan. Pilih username lain." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(input.password);

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(users)
        .values({
          name: input.name,
          username: input.username,
          passwordHash,
          role: input.role,
          coordinatorId,
          officeId,
          isActive: true,
        })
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

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "create",
          entity: "users",
          entityId: inserted.id,
          beforeData: null,
          afterData: inserted,
        },
        tx
      );

      return inserted;
    });

    return NextResponse.json({ data: created }, { status: 201 });
  } catch (error) {
    console.error("Gagal membuat pengguna:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan data pengguna." },
      { status: 500 }
    );
  }
}
