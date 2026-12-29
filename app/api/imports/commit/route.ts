import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  arrears,
  customers,
  importBatches,
  officerAliases,
} from "@/db/schema";
import { writeAuditLog } from "@/lib/audit";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import { IMPORT_UPSERT_CHUNK_SIZE } from "@/lib/imports/constants";
import { loadOfficerMatchingContext } from "@/lib/imports/matching";
import {
  normalizePersonKey,
  parseImportExcelFile,
} from "@/lib/imports/parser";
import {
  cleanupExpiredTempImports,
  deleteTempImportFile,
  loadTempImportForUser,
} from "@/lib/imports/storage";

export const runtime = "nodejs";

const commitSchema = z.object({
  previewId: z.string().uuid("previewId harus berupa UUID yang valid."),
  officerMappings: z
    .record(z.string(), z.number().int().positive())
    .optional()
    .default({}),
  overwriteOfficer: z.boolean().optional().default(false),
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
          "Parameter konfirmasi import tidak valid.",
      },
      { status: 400 }
    );
  }

  const { previewId, officerMappings, overwriteOfficer } = parsedBody.data;

  // Re-validasi kepemilikan previewId & ketersediaan file sementara di server
  const tempRes = await loadTempImportForUser(previewId, guard.session.user.id);
  if (!tempRes.ok) {
    return NextResponse.json(
      { error: tempRes.error },
      { status: tempRes.status }
    );
  }

  const { meta, filePath } = tempRes;
  const { activeOfficers, aliasMap } = await loadOfficerMatchingContext();
  const activeOfficerIds = new Set(activeOfficers.map((o) => o.id));

  // Normalisasi & validasi seluruh target userId di officerMappings harus role petugas & aktif
  const normalizedManualMappings: Record<string, number> = {};
  for (const [rawAlias, targetUserId] of Object.entries(officerMappings)) {
    const aliasKey = normalizePersonKey(rawAlias);
    if (!aliasKey) continue;
    if (!activeOfficerIds.has(targetUserId)) {
      return NextResponse.json(
        {
          error: `Akun tujuan pemetaan untuk "${rawAlias}" tidak valid atau bukan petugas aktif.`,
        },
        { status: 400 }
      );
    }
    normalizedManualMappings[aliasKey] = targetUserId;
  }

  // Re-parse file Excel dari disk (tidak pernah mempercayai payload baris dari client)
  let parsedExcel: Awaited<ReturnType<typeof parseImportExcelFile>>;
  try {
    parsedExcel = await parseImportExcelFile({
      filePath,
      activeOfficers,
      aliasMap,
      manualMappings: normalizedManualMappings,
      includePreviewRows: false,
    });
  } catch (err) {
    console.error("Gagal membaca ulang file Excel saat commit:", err);
    return NextResponse.json(
      { error: "File Excel sementara gagal dibaca ulang saat konfirmasi." },
      { status: 400 }
    );
  }

  if (parsedExcel.missingRequiredHeaders.length > 0) {
    return NextResponse.json(
      {
        error: `Header wajib tidak ditemukan: ${parsedExcel.missingRequiredHeaders.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  if (parsedExcel.validRecords.length === 0) {
    return NextResponse.json(
      {
        error:
          "Tidak ada baris valid untuk disimpan. Perbaiki data di file Excel terlebih dahulu.",
      },
      { status: 400 }
    );
  }

  if (parsedExcel.unmappedOfficers.length > 0) {
    const missingNames = parsedExcel.unmappedOfficers
      .slice(0, 5)
      .map((u) => `"${u.rawName}"`)
      .join(", ");
    const suffix =
      parsedExcel.unmappedOfficers.length > 5
        ? ` (+${parsedExcel.unmappedOfficers.length - 5} lainnya)`
        : "";
    return NextResponse.json(
      {
        error: `Masih terdapat ${parsedExcel.unmappedOfficers.length} nama PETUGAS yang belum dipetakan: ${missingNames}${suffix}. Petakan semua petugas sebelum menyimpan.`,
        unmappedOfficers: parsedExcel.unmappedOfficers,
      },
      { status: 400 }
    );
  }

  const validRecords = parsedExcel.validRecords;

  // Tentukan alias baru yang perlu disimpan ke officer_aliases
  const usedPetugasKeys = new Set(validRecords.map((r) => r.petugasKey));
  const aliasesToSave: Array<{ alias: string; userId: number }> = [];
  for (const [aliasKey, targetUserId] of Object.entries(
    normalizedManualMappings
  )) {
    if (!usedPetugasKeys.has(aliasKey)) continue;
    aliasesToSave.push({ alias: aliasKey, userId: targetUserId });
  }

  try {
    const txResult = await db.transaction(async (tx) => {
      // 1. Buat entri batch import
      const [batch] = await tx
        .insert(importBatches)
        .values({
          fileName: meta.originalFileName,
          uploadedBy: guard.session.user.id,
          rowCount: validRecords.length,
        })
        .returning({
          id: importBatches.id,
          fileName: importBatches.fileName,
          rowCount: importBatches.rowCount,
          createdAt: importBatches.createdAt,
        });

      // 2. Simpan pemetaan manual baru ke officer_aliases
      let aliasesCreated = 0;
      let aliasesUpdated = 0;
      if (aliasesToSave.length > 0) {
        const savedAliases = await tx
          .insert(officerAliases)
          .values(aliasesToSave)
          .onConflictDoUpdate({
            target: officerAliases.alias,
            set: {
              userId: sql`excluded.user_id`,
            },
          })
          .returning({
            alias: officerAliases.alias,
            inserted: sql<boolean>`(xmax = 0)`,
          });

        for (const item of savedAliases) {
          if (item.inserted) aliasesCreated++;
          else aliasesUpdated++;
        }
      }

      // 3. Chunked batch upsert customers (JANGAN pernah menimpa tagged_lat/lng/at, nik_encrypted, phone_1/2)
      const customerIdByIdpel = new Map<string, number>();
      let customersInserted = 0;
      let customersUpdated = 0;

      for (let i = 0; i < validRecords.length; i += IMPORT_UPSERT_CHUNK_SIZE) {
        const chunk = validRecords.slice(i, i + IMPORT_UPSERT_CHUNK_SIZE);
        const customerValues = chunk.map((r) => ({
          idpel: r.idpel,
          name: r.name,
          address: r.address,
          gol: r.gol,
          tarif: r.tarif,
          daya: r.daya,
          noRbm: r.noRbm,
          gardu: r.gardu,
          kodeBaca: r.kodeBaca,
          hariBaca: r.hariBaca,
          sourceLat: r.sourceLat,
          sourceLng: r.sourceLng,
        }));

        const upsertedCustomers = await tx
          .insert(customers)
          .values(customerValues)
          .onConflictDoUpdate({
            target: customers.idpel,
            set: {
              name: sql`excluded.name`,
              address: sql`excluded.address`,
              gol: sql`excluded.gol`,
              tarif: sql`excluded.tarif`,
              daya: sql`excluded.daya`,
              noRbm: sql`excluded.no_rbm`,
              gardu: sql`excluded.gardu`,
              kodeBaca: sql`excluded.kode_baca`,
              hariBaca: sql`excluded.hari_baca`,
              sourceLat: sql`excluded.source_lat`,
              sourceLng: sql`excluded.source_lng`,
            },
          })
          .returning({
            id: customers.id,
            idpel: customers.idpel,
            inserted: sql<boolean>`(xmax = 0)`,
          });

        for (const c of upsertedCustomers) {
          customerIdByIdpel.set(c.idpel, c.id);
          if (c.inserted) customersInserted++;
          else customersUpdated++;
        }
      }

      // 4. Chunked batch upsert arrears (JANGAN pernah menimpa stage, first_input_at, paid_at;
      //    officer_id hanya diperbarui bila overwriteOfficer = true)
      let arrearsInserted = 0;
      let arrearsUpdated = 0;

      for (let i = 0; i < validRecords.length; i += IMPORT_UPSERT_CHUNK_SIZE) {
        const chunk = validRecords.slice(i, i + IMPORT_UPSERT_CHUNK_SIZE);
        const arrearsValues = chunk.map((r) => {
          const customerId = customerIdByIdpel.get(r.idpel);
          if (!customerId) {
            throw new Error(`Customer ID untuk IDPEL ${r.idpel} tidak ditemukan.`);
          }
          if (!r.officerId) {
            throw new Error(`Petugas untuk IDPEL ${r.idpel} belum dipetakan.`);
          }
          return {
            batchId: batch.id,
            customerId,
            officerId: r.officerId,
            blAwal: r.blAwal,
            blAkhir: r.blAkhir,
            lbr: r.lbr,
            rptag: r.rptag,
            rpbk: r.rpbk,
            total: r.total,
            cluster2: r.cluster2,
            cluster3: r.cluster3,
            kategori: r.kategori,
            extra: r.extra,
          };
        });

        const baseConflictSet = {
          batchId: sql`excluded.batch_id`,
          blAwal: sql`excluded.bl_awal`,
          lbr: sql`excluded.lbr`,
          rptag: sql`excluded.rptag`,
          rpbk: sql`excluded.rpbk`,
          total: sql`excluded.total`,
          cluster2: sql`excluded.cluster_2`,
          cluster3: sql`excluded.cluster_3`,
          kategori: sql`excluded.kategori`,
          extra: sql`excluded.extra`,
        };

        const conflictSet = overwriteOfficer
          ? { ...baseConflictSet, officerId: sql`excluded.officer_id` }
          : baseConflictSet;

        const upsertedArrears = await tx
          .insert(arrears)
          .values(arrearsValues)
          .onConflictDoUpdate({
            target: [arrears.customerId, arrears.blAkhir],
            set: conflictSet,
          })
          .returning({
            id: arrears.id,
            inserted: sql<boolean>`(xmax = 0)`,
          });

        for (const a of upsertedArrears) {
          if (a.inserted) arrearsInserted++;
          else arrearsUpdated++;
        }
      }

      const summaryData = {
        fileName: meta.originalFileName,
        totalRows: parsedExcel.summary.totalRows,
        validRows: validRecords.length,
        skippedErrorRows: parsedExcel.summary.errorRows,
        warningRows: parsedExcel.summary.warningRows,
        customersInserted,
        customersUpdated,
        arrearsInserted,
        arrearsUpdated,
        aliasesCreated,
        aliasesUpdated,
        overwriteOfficer,
      };

      // 5. Catat 1 entri ringkasan per batch di audit_logs (jangan insert per baris)
      await writeAuditLog(
        {
          actorId: guard.session.user.id,
          action: "create",
          entity: "import_batches",
          entityId: batch.id,
          afterData: summaryData,
        },
        tx
      );

      return { batch, summary: summaryData };
    });

    // Hapus file sementara setelah commit berhasil
    await deleteTempImportFile(previewId);
    await cleanupExpiredTempImports().catch(() => undefined);

    return NextResponse.json(txResult, { status: 201 });
  } catch (err) {
    console.error("Gagal menyimpan batch import ke database:", err);
    return NextResponse.json(
      {
        error:
          "Terjadi kesalahan saat menyimpan data import ke database. Seluruh perubahan batch telah dibatalkan (rollback).",
      },
      { status: 500 }
    );
  }
}
