import { and, eq, inArray, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  arrears,
  customers,
  payments,
  type PaymentMatchStatus,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import { formatRupiah } from "@/lib/format";

export const runtime = "nodejs";

const approveSchema = z.object({
  paymentIds: z
    .array(z.number().int().positive())
    .min(1, "Pilih minimal 1 baris pembayaran untuk disetujui.")
    .max(500, "Maksimal 500 baris pembayaran dapat disetujui dalam satu transaksi."),
  allowSelisih: z.boolean().optional().default(false),
  overrides: z
    .array(
      z.object({
        paymentId: z.number().int().positive(),
        arrearsId: z.number().int().positive(),
      })
    )
    .optional()
    .default([]),
});

class ApproveHttpError extends Error {
  status: number;
  details?: Record<string, unknown>;

  constructor(status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function POST(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Body request harus berupa JSON yang valid." },
      { status: 400 }
    );
  }

  const parsed = approveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Parameter persetujuan rekonsiliasi tidak valid.",
      },
      { status: 400 }
    );
  }

  const uniquePaymentIds = Array.from(new Set(parsed.data.paymentIds));
  const { allowSelisih, overrides } = parsed.data;

  const overrideMap = new Map<number, number>();
  for (const ov of overrides) {
    overrideMap.set(ov.paymentId, ov.arrearsId);
  }

  try {
    const result = await db.transaction(async (tx) => {
      // 1. Ambil seluruh baris payments yang diminta
      const paymentRows = await tx
        .select({
          id: payments.id,
          arrearsId: payments.arrearsId,
          idpel: payments.idpel,
          amount: payments.amount,
          paidAt: payments.paidAt,
          matchStatus: payments.matchStatus,
          matchNote: payments.matchNote,
          approvedAt: payments.approvedAt,
          approvedBy: payments.approvedBy,
          sourceFile: payments.sourceFile,
          externalRef: payments.externalRef,
        })
        .from(payments)
        .where(inArray(payments.id, uniquePaymentIds));

      if (paymentRows.length !== uniquePaymentIds.length) {
        const foundSet = new Set(paymentRows.map((p) => p.id));
        const missingIds = uniquePaymentIds.filter((id) => !foundSet.has(id));
        throw new ApproveHttpError(
          404,
          `Data pembayaran tidak ditemukan: #${missingIds.join(", #")}.`,
          { missingIds }
        );
      }

      // 2. Tolak 409 Conflict jika ada baris yang sudah disetujui sebelumnya
      const alreadyApproved = paymentRows.filter((p) => p.approvedAt !== null);
      if (alreadyApproved.length > 0) {
        throw new ApproveHttpError(
          409,
          `Terdapat ${alreadyApproved.length} baris pembayaran yang sudah disetujui sebelumnya (#${alreadyApproved.map((p) => p.id).join(", #")}). Muat ulang daftar untuk melihat status terbaru.`,
          { conflictPaymentIds: alreadyApproved.map((p) => p.id) }
        );
      }

      // 3. Kumpulkan seluruh arrearsId target (dari DB atau override manual)
      const resolvedArrearsByPayment = new Map<number, number>();
      const missingTargetIds: number[] = [];

      for (const p of paymentRows) {
        const targetArrearsId = overrideMap.get(p.id) ?? p.arrearsId;
        if (!targetArrearsId) {
          missingTargetIds.push(p.id);
        } else {
          resolvedArrearsByPayment.set(p.id, targetArrearsId);
        }
      }

      if (missingTargetIds.length > 0) {
        throw new ApproveHttpError(
          400,
          `Baris pembayaran #${missingTargetIds.join(", #")} tidak memiliki tunggakan tujuan (status tidak ditemukan / periode belum dipilih) sehingga tidak dapat disetujui.`,
          { invalidPaymentIds: missingTargetIds }
        );
      }

      // Cegah dua pembayaran dalam satu batch menunjuk arrearsId yang sama
      const targetArrearsIds = Array.from(resolvedArrearsByPayment.values());
      const seenArrearsInBatch = new Map<number, number>();
      for (const [paymentId, arrearsId] of resolvedArrearsByPayment.entries()) {
        const prevPaymentId = seenArrearsInBatch.get(arrearsId);
        if (prevPaymentId !== undefined) {
          throw new ApproveHttpError(
            409,
            `Pembayaran #${prevPaymentId} dan #${paymentId} menunjuk tunggakan yang sama (#${arrearsId}). Setujui salah satu saja.`,
            { duplicateArrearsId: arrearsId }
          );
        }
        seenArrearsInBatch.set(arrearsId, paymentId);
      }

      // 4. Muat target arrears + customers untuk validasi kepemilikan IDPEL, status lunas, dan selisih nominal
      const arrearRows = await tx
        .select({
          id: arrears.id,
          customerId: arrears.customerId,
          blAkhir: arrears.blAkhir,
          total: arrears.total,
          paidAt: arrears.paidAt,
          idpel: customers.idpel,
          customerDeletedAt: customers.deletedAt,
        })
        .from(arrears)
        .innerJoin(customers, eq(customers.id, arrears.customerId))
        .where(inArray(arrears.id, targetArrearsIds));

      const arrearById = new Map(arrearRows.map((a) => [a.id, a]));

      const selisihPaymentIds: number[] = [];
      const plan: Array<{
        payment: (typeof paymentRows)[number];
        arrear: (typeof arrearRows)[number];
        effectiveMatchStatus: PaymentMatchStatus;
        updatedNote: string;
        diffAmount: number;
      }> = [];

      for (const p of paymentRows) {
        const targetArrearsId = resolvedArrearsByPayment.get(p.id)!;
        const targetArrear = arrearById.get(targetArrearsId);
        if (!targetArrear || targetArrear.customerDeletedAt !== null) {
          throw new ApproveHttpError(
            400,
            `Tunggakan tujuan #${targetArrearsId} untuk pembayaran #${p.id} tidak ditemukan atau pelanggan tidak aktif.`
          );
        }

        // Validasi IDPEL cocok agar override tidak dapat menunjuk pelanggan lain
        if (p.idpel && targetArrear.idpel !== p.idpel) {
          throw new ApproveHttpError(
            400,
            `Tunggakan tujuan #${targetArrearsId} (IDPEL ${targetArrear.idpel}) tidak sesuai dengan IDPEL pembayaran #${p.id} (${p.idpel}).`
          );
        }

        if (targetArrear.paidAt !== null) {
          throw new ApproveHttpError(
            409,
            `Tunggakan IDPEL ${targetArrear.idpel} periode ${targetArrear.blAkhir.trim()} sudah berstatus lunas sebelumnya.`,
            { conflictPaymentIds: [p.id], conflictArrearsId: targetArrear.id }
          );
        }

        const diff = p.amount - targetArrear.total;
        const effectiveMatchStatus: PaymentMatchStatus =
          diff === 0 ? "cocok" : "selisih";

        if (effectiveMatchStatus === "selisih") {
          selisihPaymentIds.push(p.id);
        }

        const blAkhirClean = targetArrear.blAkhir.trim();
        const updatedNote =
          effectiveMatchStatus === "cocok"
            ? `Disetujui SPV/MU. Nominal cocok dengan tagihan periode ${blAkhirClean} (${formatRupiah(targetArrear.total)}).`
            : `Disetujui SPV/MU dengan konfirmasi selisih ${diff > 0 ? "+" : ""}${formatRupiah(diff)} terhadap tagihan periode ${blAkhirClean} (${formatRupiah(targetArrear.total)}).`;

        plan.push({
          payment: p,
          arrear: targetArrear,
          effectiveMatchStatus,
          updatedNote,
          diffAmount: diff,
        });
      }

      // 5. Tolak baris selisih jika allowSelisih tidak dikonfirmasi secara eksplisit
      if (selisihPaymentIds.length > 0 && !allowSelisih) {
        throw new ApproveHttpError(
          400,
          `Terdapat ${selisihPaymentIds.length} baris dengan selisih nominal (#${selisihPaymentIds.join(", #")}). Konfirmasi persetujuan selisih secara eksplisit terlebih dahulu.`,
          { selisihPaymentIds, requiresSelisihConfirmation: true }
        );
      }

      // 6. Jalankan update kondisional (anti race-condition) pada payments dan arrears
      const approvedAt = new Date();
      let totalAmount = 0;
      const approvedItemsSummary: Array<{
        paymentId: number;
        arrearsId: number;
        idpel: string;
        blAkhir: string;
        amount: number;
        arrearTotal: number;
        diffAmount: number;
        matchStatus: PaymentMatchStatus;
        paidAt: string;
      }> = [];

      for (const item of plan) {
        const updatedPayments = await tx
          .update(payments)
          .set({
            approvedBy: guard.session.user.id,
            approvedAt,
            arrearsId: item.arrear.id,
            blAkhir: item.arrear.blAkhir.trim(),
            matchStatus: item.effectiveMatchStatus,
            matchNote: item.updatedNote,
          })
          .where(
            and(eq(payments.id, item.payment.id), isNull(payments.approvedAt))
          )
          .returning({ id: payments.id });

        if (updatedPayments.length === 0) {
          throw new ApproveHttpError(
            409,
            `Pembayaran #${item.payment.id} baru saja disetujui oleh permintaan lain. Muat ulang halaman.`,
            { conflictPaymentIds: [item.payment.id] }
          );
        }

        const updatedArrears = await tx
          .update(arrears)
          .set({
            paidAt: item.payment.paidAt,
          })
          .where(and(eq(arrears.id, item.arrear.id), isNull(arrears.paidAt)))
          .returning({ id: arrears.id });

        if (updatedArrears.length === 0) {
          throw new ApproveHttpError(
            409,
            `Tunggakan IDPEL ${item.arrear.idpel} periode ${item.arrear.blAkhir.trim()} baru saja ditandai lunas oleh permintaan lain.`,
            {
              conflictPaymentIds: [item.payment.id],
              conflictArrearsId: item.arrear.id,
            }
          );
        }

        totalAmount += item.payment.amount;
        approvedItemsSummary.push({
          paymentId: item.payment.id,
          arrearsId: item.arrear.id,
          idpel: item.arrear.idpel,
          blAkhir: item.arrear.blAkhir.trim(),
          amount: item.payment.amount,
          arrearTotal: item.arrear.total,
          diffAmount: item.diffAmount,
          matchStatus: item.effectiveMatchStatus,
          paidAt: item.payment.paidAt.toISOString(),
        });
      }

      // 7. Catat ke audit_logs (tanpa data sensitif)
      const entityId =
        approvedItemsSummary.length === 1
          ? String(approvedItemsSummary[0].paymentId)
          : `batch-${approvedAt.getTime()}`;

      await writeAuditLog(
        {
          actorId: guard.session.user.id,
          action: "update",
          entity: "payments",
          entityId,
          beforeData: {
            approvedAt: null,
            paymentIds: approvedItemsSummary.map((x) => x.paymentId),
            arrearsIds: approvedItemsSummary.map((x) => x.arrearsId),
          },
          afterData: {
            approvedBy: guard.session.user.id,
            approvedAt: approvedAt.toISOString(),
            allowSelisih,
            approvedCount: approvedItemsSummary.length,
            totalAmount,
            items: approvedItemsSummary.slice(0, 50),
          },
        },
        tx
      );

      return {
        approvedCount: approvedItemsSummary.length,
        totalAmount,
        approvedAt: approvedAt.toISOString(),
        approvedPaymentIds: approvedItemsSummary.map((x) => x.paymentId),
        updatedArrearsIds: approvedItemsSummary.map((x) => x.arrearsId),
      };
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ApproveHttpError) {
      return NextResponse.json(
        { error: err.message, ...(err.details ?? {}) },
        { status: err.status }
      );
    }
    console.error("[Reconciliation Approve] Gagal menyetujui rekonsiliasi:", err);
    return NextResponse.json(
      {
        error:
          "Terjadi kesalahan saat menyetujui rekonsiliasi. Seluruh perubahan dibatalkan.",
      },
      { status: 500 }
    );
  }
}
