import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import { decryptNik, maskNik } from "@/lib/crypto/nik";
import { canActorUnmaskCustomerNik } from "@/lib/customers/queries";

function parseId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const actor = guard.session.user;
  const { id: rawId } = await context.params;
  const customerId = parseId(rawId);

  if (!customerId) {
    return NextResponse.json(
      { error: "ID pelanggan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const [customer] = await db
      .select({
        id: customers.id,
        idpel: customers.idpel,
        nikEncrypted: customers.nikEncrypted,
      })
      .from(customers)
      .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)))
      .limit(1);

    if (!customer) {
      return NextResponse.json(
        { error: "Data pelanggan tidak ditemukan." },
        { status: 404 }
      );
    }

    const allowed = await canActorUnmaskCustomerNik(actor, customer.id);
    if (!allowed) {
      return NextResponse.json(
        {
          error:
            "Anda hanya memiliki izin membuka masker NIK untuk pelanggan di bawah tim petugas Anda.",
        },
        { status: 403 }
      );
    }

    if (!customer.nikEncrypted) {
      return NextResponse.json(
        { error: "Pelanggan ini belum memiliki data NIK tersimpan." },
        { status: 404 }
      );
    }

    let plainNik: string;
    try {
      plainNik = decryptNik(customer.nikEncrypted);
    } catch (decryptErr) {
      console.error("Gagal mendekripsi NIK pelanggan:", decryptErr);
      return NextResponse.json(
        { error: "Data NIK tidak dapat didekripsi." },
        { status: 500 }
      );
    }

    const maskedNik = maskNik(plainNik);

    // Catat aksi buka masker NIK ke audit_logs TANPA menyimpan nilai NIK asli
    await writeAuditLog({
      actorId: actor.id,
      action: "unmask",
      entity: "customers",
      entityId: customer.id,
      beforeData: null,
      afterData: {
        idpel: customer.idpel,
        field: "nik",
        masked_preview: maskedNik,
      },
    });

    return NextResponse.json(
      {
        data: {
          nik: plainNik,
          maskedNik,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Gagal membuka masker NIK:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membuka masker NIK." },
      { status: 500 }
    );
  }
}
