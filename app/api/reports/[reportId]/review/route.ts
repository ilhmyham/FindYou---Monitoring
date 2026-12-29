import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { arrears, customers, reports, users, type ReviewStatus } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { requireApiSession, WEB_ROLES } from "@/lib/auth/guards";
import {
  canActorDecideForCoordinator,
  getReportDetailById,
} from "@/lib/approvals/queries";
import { safeMaskEncryptedNik } from "@/lib/customers/queries";
import { UUID_REGEX } from "@/lib/mobile/validation";

const reviewBodySchema = z.object({
  decision: z.enum(["disahkan", "ditolak"], {
    message: "Keputusan pengesahan harus bernilai 'disahkan' atau 'ditolak'.",
  }),
  reviewNote: z.string().trim().max(1000, "Catatan maksimal 1000 karakter.").optional().nullable(),
});

type ReviewTxResult =
  | { kind: "not_found" }
  | { kind: "forbidden" }
  | { kind: "conflict"; currentStatus: ReviewStatus }
  | {
      kind: "ok";
      decision: "disahkan" | "ditolak";
      promotedFields: string[];
    };

export async function POST(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const guard = await requireApiSession(request, {
    roles: WEB_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  const actor = guard.session.user;
  const { reportId: rawId } = await context.params;
  const reportId = rawId.toLowerCase();

  if (!UUID_REGEX.test(reportId)) {
    return NextResponse.json(
      { error: "Parameter ID laporan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = reviewBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Payload keputusan pengesahan tidak valid.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { decision } = parsed.data;
    const trimmedNote = (parsed.data.reviewNote ?? "").trim();

    // FR-30: penolakan wajib menyertakan alasan minimal 5 karakter
    if (decision === "ditolak" && trimmedNote.length < 5) {
      return NextResponse.json(
        {
          error: "Alasan penolakan wajib diisi minimal 5 karakter.",
          code: "REVIEW_NOTE_REQUIRED",
        },
        { status: 400 }
      );
    }

    const normalizedNote = trimmedNote.length > 0 ? trimmedNote : null;
    const now = new Date();

    const result: ReviewTxResult = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: reports.id,
          arrearsId: reports.arrearsId,
          officerId: reports.officerId,
          reviewStatus: reports.reviewStatus,
          reviewNote: reports.reviewNote,
          submittedNikEncrypted: reports.submittedNikEncrypted,
          submittedPhone1: reports.submittedPhone1,
          submittedPhone2: reports.submittedPhone2,
          coordinatorId: users.coordinatorId,
          customerId: customers.id,
          idpel: customers.idpel,
        })
        .from(reports)
        .innerJoin(arrears, eq(reports.arrearsId, arrears.id))
        .innerJoin(customers, eq(arrears.customerId, customers.id))
        .innerJoin(users, eq(reports.officerId, users.id))
        .where(and(eq(reports.id, reportId), isNull(customers.deletedAt)))
        .limit(1);

      if (!existing) {
        return { kind: "not_found" };
      }

      // Periksa otorisasi lintas Koordinator di server
      if (!canActorDecideForCoordinator(actor, existing.coordinatorId)) {
        return { kind: "forbidden" };
      }

      // Update kondisional WHERE id = $1 AND review_status = 'menunggu' untuk cegah race condition
      const [updatedReport] = await tx
        .update(reports)
        .set({
          reviewStatus: decision,
          reviewedBy: actor.id,
          reviewedAt: now,
          reviewNote: normalizedNote,
        })
        .where(
          and(eq(reports.id, reportId), eq(reports.reviewStatus, "menunggu"))
        )
        .returning();

      if (!updatedReport) {
        const [latest] = await tx
          .select({ reviewStatus: reports.reviewStatus })
          .from(reports)
          .where(eq(reports.id, reportId))
          .limit(1);
        return {
          kind: "conflict",
          currentStatus: latest?.reviewStatus ?? existing.reviewStatus,
        };
      }

      const promotedFields: string[] = [];
      let nikUpdated = false;

      // Promosi snapshot laporan ke master customers saat disahkan (hanya kolom terisi)
      if (decision === "disahkan") {
        const [currentCustomer] = await tx
          .select({
            id: customers.id,
            idpel: customers.idpel,
            nikEncrypted: customers.nikEncrypted,
            phone1: customers.phone1,
            phone2: customers.phone2,
          })
          .from(customers)
          .where(eq(customers.id, existing.customerId))
          .for("update")
          .limit(1);

        if (currentCustomer) {
          const customerUpdates: Partial<typeof customers.$inferInsert> = {};

          // Salin ciphertext AES-256-GCM langsung tanpa mendekripsi/mencatat plaintext
          if (
            updatedReport.submittedNikEncrypted &&
            updatedReport.submittedNikEncrypted.trim() !== ""
          ) {
            customerUpdates.nikEncrypted = updatedReport.submittedNikEncrypted;
            promotedFields.push("nik");
            nikUpdated = true;
          }

          if (
            updatedReport.submittedPhone1 &&
            updatedReport.submittedPhone1.trim() !== ""
          ) {
            customerUpdates.phone1 = updatedReport.submittedPhone1.trim();
            promotedFields.push("phone_1");
          }

          if (
            updatedReport.submittedPhone2 &&
            updatedReport.submittedPhone2.trim() !== ""
          ) {
            customerUpdates.phone2 = updatedReport.submittedPhone2.trim();
            promotedFields.push("phone_2");
          }

          if (Object.keys(customerUpdates).length > 0) {
            await tx
              .update(customers)
              .set(customerUpdates)
              .where(eq(customers.id, currentCustomer.id));

            const nextNikEncrypted =
              customerUpdates.nikEncrypted ?? currentCustomer.nikEncrypted;
            const nextPhone1 =
              customerUpdates.phone1 ?? currentCustomer.phone1;
            const nextPhone2 =
              customerUpdates.phone2 ?? currentCustomer.phone2;

            await writeAuditLog(
              {
                actorId: actor.id,
                action: "update",
                entity: "customers",
                entityId: currentCustomer.id,
                beforeData: {
                  idpel: currentCustomer.idpel,
                  hasNik: Boolean(currentCustomer.nikEncrypted),
                  maskedNik: safeMaskEncryptedNik(currentCustomer.nikEncrypted),
                  phone1: currentCustomer.phone1,
                  phone2: currentCustomer.phone2,
                },
                afterData: {
                  idpel: currentCustomer.idpel,
                  hasNik: Boolean(nextNikEncrypted),
                  maskedNik: safeMaskEncryptedNik(nextNikEncrypted),
                  phone1: nextPhone1,
                  phone2: nextPhone2,
                  nikUpdated,
                  promotedFields,
                  promotedFromReportId: reportId,
                },
              },
              tx
            );
          }
        }
      }

      await writeAuditLog(
        {
          actorId: actor.id,
          action: "update",
          entity: "reports",
          entityId: reportId,
          beforeData: {
            reviewStatus: "menunggu",
            reviewedBy: null,
            reviewedAt: null,
            reviewNote: existing.reviewNote,
          },
          afterData: {
            reviewStatus: decision,
            reviewedBy: actor.id,
            reviewedAt: now.toISOString(),
            reviewNote: normalizedNote,
            customerId: existing.customerId,
            idpel: existing.idpel,
            customerPromoted: promotedFields.length > 0,
            promotedFields,
            nikUpdated,
          },
        },
        tx
      );

      return { kind: "ok", decision, promotedFields };
    });

    switch (result.kind) {
      case "not_found":
        return NextResponse.json(
          { error: "Laporan lapangan tidak ditemukan." },
          { status: 404 }
        );
      case "forbidden":
        return NextResponse.json(
          {
            error:
              "Anda hanya dapat mengesahkan atau menolak laporan petugas di bawah tim Anda sendiri.",
            code: "REPORT_REVIEW_FORBIDDEN",
          },
          { status: 403 }
        );
      case "conflict":
        return NextResponse.json(
          {
            error: `Laporan ini sudah diputuskan sebelumnya (status saat ini: ${result.currentStatus}) dan tidak dapat diproses ulang.`,
            code: "REPORT_ALREADY_REVIEWED",
            currentStatus: result.currentStatus,
          },
          { status: 409 }
        );
      case "ok": {
        const updatedDetail = await getReportDetailById(actor, reportId);
        return NextResponse.json(
          {
            data: updatedDetail,
            promotedFields: result.promotedFields,
            message:
              result.decision === "disahkan"
                ? result.promotedFields.length > 0
                  ? "Laporan berhasil disahkan dan data snapshot pelanggan telah diperbarui."
                  : "Laporan berhasil disahkan."
                : "Laporan telah ditolak dan dikembalikan untuk diperbaiki petugas.",
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }
  } catch (error) {
    console.error("Gagal memproses keputusan pengesahan laporan:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan keputusan pengesahan." },
      { status: 500 }
    );
  }
}
