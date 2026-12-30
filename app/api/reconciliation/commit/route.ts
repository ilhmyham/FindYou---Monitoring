import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { payments } from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import type { ReconColumnMapping } from "@/lib/reconciliation/constants";
import { matchParsedPaymentRows } from "@/lib/reconciliation/matcher";
import { parsePaymentStatementFile } from "@/lib/reconciliation/parser";
import {
  cleanupExpiredTempRecons,
  deleteTempReconFile,
  loadTempReconForUser,
} from "@/lib/reconciliation/storage";

export const runtime = "nodejs";

const COMMIT_CHUNK_SIZE = 500;

const commitSchema = z.object({
  previewId: z.string().uuid("previewId harus berupa UUID yang valid."),
  columnMapping: z
    .object({
      idpel: z.string().trim().min(1).nullable().optional(),
      amount: z.string().trim().min(1).nullable().optional(),
      paidAt: z.string().trim().min(1).nullable().optional(),
      externalRef: z.string().trim().min(1).nullable().optional(),
      blAkhir: z.string().trim().min(1).nullable().optional(),
    })
    .optional(),
  arrearsSelections: z
    .record(z.string(), z.number().int().positive())
    .optional()
    .default({}),
});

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

  const parsedBody = commitSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error:
          parsedBody.error.issues[0]?.message ??
          "Parameter penyimpanan rekonsiliasi tidak valid.",
      },
      { status: 400 }
    );
  }

  const { previewId, columnMapping, arrearsSelections } = parsedBody.data;

  // Re-validasi kepemilikan previewId & baca ulang file dari UPLOAD_DIR/tmp di server
  const tempRes = await loadTempReconForUser(previewId, guard.session.user.id);
  if (!tempRes.ok) {
    return NextResponse.json(
      { error: tempRes.error },
      { status: tempRes.status }
    );
  }

  const { meta, filePath } = tempRes;

  let parsed: Awaited<ReturnType<typeof parsePaymentStatementFile>>;
  try {
    parsed = await parsePaymentStatementFile({
      filePath,
      fileType: meta.fileType,
      columnMappingOverride: columnMapping as Partial<ReconColumnMapping>,
    });
  } catch (err) {
    console.error("[Reconciliation Commit] Gagal membaca ulang file temp:", err);
    return NextResponse.json(
      { error: "File sementara rekonsiliasi gagal dibaca ulang saat konfirmasi." },
      { status: 400 }
    );
  }

  if (parsed.missingRequiredMappings.length > 0) {
    return NextResponse.json(
      {
        error: `Pemetaan kolom wajib belum lengkap: ${parsed.missingRequiredMappings.join(", ")}. Lengkapi pemetaan kolom terlebih dahulu.`,
        missingRequiredMappings: parsed.missingRequiredMappings,
      },
      { status: 400 }
    );
  }

  const matched = await matchParsedPaymentRows({
    parsedRows: parsed.rows,
    manualArrearsSelections: arrearsSelections,
  });

  const rowsToInsert = matched.commitReadyRows;

  try {
    const txResult = await db.transaction(async (tx) => {
      let insertedCount = 0;
      const insertedIds: number[] = [];
      let conflictSkippedCount = 0;

      for (let i = 0; i < rowsToInsert.length; i += COMMIT_CHUNK_SIZE) {
        const chunk = rowsToInsert.slice(i, i + COMMIT_CHUNK_SIZE);
        const values = chunk.map((r) => ({
          arrearsId: r.arrearsId,
          idpel: r.idpel,
          blAkhir: r.blAkhir,
          externalRef: r.externalRef,
          dedupeKey: r.dedupeKey,
          amount: r.amount,
          paidAt: r.paidAtUtc,
          sourceFile: meta.originalFileName,
          matchStatus: r.matchStatus,
          matchNote: r.matchNote,
          uploadedBy: guard.session.user.id,
          approvedBy: null,
          approvedAt: null,
        }));

        // ON CONFLICT (dedupe_key) DO NOTHING menjamin idempotensi penuh
        const inserted = await tx
          .insert(payments)
          .values(values)
          .onConflictDoNothing({ target: payments.dedupeKey })
          .returning({ id: payments.id });

        insertedCount += inserted.length;
        conflictSkippedCount += chunk.length - inserted.length;
        for (const item of inserted) {
          insertedIds.push(item.id);
        }
      }

      const batchSummary = {
        previewId,
        sourceFile: meta.originalFileName,
        fileType: meta.fileType,
        columnMapping: parsed.columnMapping,
        totalRows: matched.summary.totalRows,
        insertedCount,
        conflictSkippedCount,
        cocok: matched.summary.cocok,
        selisih: matched.summary.selisih,
        tidakDitemukan: matched.summary.tidakDitemukan,
        perluPilihPeriode: matched.summary.perluPilihPeriode,
        sudahLunasSkipped: matched.summary.sudahLunas,
        duplicateSkipped: matched.summary.duplikat + conflictSkippedCount,
        invalidSkipped: matched.summary.invalid,
        totalNominalSiapSimpan: matched.summary.totalNominalSiapSimpan,
      };

      // Catat 1 ringkasan batch ke audit_logs
      await writeAuditLog(
        {
          actorId: guard.session.user.id,
          action: "create",
          entity: "reconciliation_batches",
          entityId: previewId,
          afterData: batchSummary,
        },
        tx
      );

      return {
        insertedCount,
        insertedIds,
        summary: batchSummary,
      };
    });

    // Hapus file sementara setelah commit sukses
    await deleteTempReconFile(previewId);
    await cleanupExpiredTempRecons().catch(() => undefined);

    return NextResponse.json(txResult, { status: 201 });
  } catch (err) {
    console.error("[Reconciliation Commit] Gagal menyimpan batch rekonsiliasi:", err);
    return NextResponse.json(
      {
        error:
          "Terjadi kesalahan saat menyimpan hasil rekonsiliasi ke database. Perubahan dibatalkan.",
      },
      { status: 500 }
    );
  }
}
