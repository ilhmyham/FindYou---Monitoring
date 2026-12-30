import { NextResponse } from "next/server";
import { z } from "zod";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import type {
  ReconColumnMapping,
  ReconPreviewResponse,
} from "@/lib/reconciliation/constants";
import { matchParsedPaymentRows } from "@/lib/reconciliation/matcher";
import { parsePaymentStatementFile } from "@/lib/reconciliation/parser";
import {
  cleanupExpiredTempRecons,
  deleteTempReconFile,
  loadTempReconForUser,
  saveTempReconFile,
  validateReconFileInput,
} from "@/lib/reconciliation/storage";

export const runtime = "nodejs";

const columnMappingSchema = z
  .object({
    idpel: z.string().trim().min(1).nullable().optional(),
    amount: z.string().trim().min(1).nullable().optional(),
    paidAt: z.string().trim().min(1).nullable().optional(),
    externalRef: z.string().trim().min(1).nullable().optional(),
    blAkhir: z.string().trim().min(1).nullable().optional(),
  })
  .optional();

const remapRequestSchema = z.object({
  previewId: z.string().uuid("previewId harus berupa UUID yang valid."),
  columnMapping: columnMappingSchema,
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

  await cleanupExpiredTempRecons().catch((err) => {
    console.error("[Reconciliation Preview] Gagal membersihkan file sementara:", err);
  });

  const contentType = request.headers.get("content-type") ?? "";

  // Mode B: Remap kolom ulang menggunakan previewId yang sama (JSON, tanpa upload ulang)
  if (contentType.includes("application/json")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Body request harus berupa JSON yang valid." },
        { status: 400 }
      );
    }

    const parsedBody = remapRequestSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error:
            parsedBody.error.issues[0]?.message ??
            "Parameter pemetaan ulang tidak valid.",
        },
        { status: 400 }
      );
    }

    const { previewId, columnMapping, arrearsSelections } = parsedBody.data;
    const tempRes = await loadTempReconForUser(previewId, guard.session.user.id);
    if (!tempRes.ok) {
      return NextResponse.json(
        { error: tempRes.error },
        { status: tempRes.status }
      );
    }

    try {
      const parsed = await parsePaymentStatementFile({
        filePath: tempRes.filePath,
        fileType: tempRes.meta.fileType,
        columnMappingOverride: columnMapping as Partial<ReconColumnMapping>,
      });

      if (parsed.headers.length === 0) {
        return NextResponse.json(
          { error: "File tidak memiliki baris header yang dapat dibaca." },
          { status: 400 }
        );
      }

      if (parsed.missingRequiredMappings.length > 0) {
        const payload: ReconPreviewResponse = {
          previewId: tempRes.meta.previewId,
          fileName: tempRes.meta.originalFileName,
          fileType: tempRes.meta.fileType,
          fileSize: tempRes.meta.fileSize,
          expiresAt: tempRes.meta.expiresAt,
          headers: parsed.headers,
          columnMapping: parsed.columnMapping,
          missingRequiredMappings: parsed.missingRequiredMappings,
          summary: {
            totalRows: parsed.totalDataRows,
            cocok: 0,
            selisih: 0,
            tidakDitemukan: 0,
            perluPilihPeriode: 0,
            sudahLunas: 0,
            duplikat: 0,
            invalid: 0,
            siapSimpan: 0,
            totalNominalSiapSimpan: 0,
          },
          rows: [],
        };
        return NextResponse.json(payload);
      }

      const matched = await matchParsedPaymentRows({
        parsedRows: parsed.rows,
        manualArrearsSelections: arrearsSelections,
      });

      const payload: ReconPreviewResponse = {
        previewId: tempRes.meta.previewId,
        fileName: tempRes.meta.originalFileName,
        fileType: tempRes.meta.fileType,
        fileSize: tempRes.meta.fileSize,
        expiresAt: tempRes.meta.expiresAt,
        headers: parsed.headers,
        columnMapping: parsed.columnMapping,
        missingRequiredMappings: [],
        summary: matched.summary,
        rows: matched.rows,
      };
      return NextResponse.json(payload);
    } catch (err) {
      console.error("[Reconciliation Preview Remap] Gagal membaca file:", err);
      return NextResponse.json(
        { error: "File sementara gagal diproses ulang saat pemetaan kolom." },
        { status: 400 }
      );
    }
  }

  // Mode A: Unggah file baru (multipart/form-data)
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Request harus berupa multipart/form-data atau JSON yang valid." },
      { status: 400 }
    );
  }

  const uploaded = formData.get("file");
  if (!(uploaded instanceof File)) {
    return NextResponse.json(
      { error: "File pembayaran (.xlsx atau .csv) wajib dipilih." },
      { status: 400 }
    );
  }

  // Opsional columnMapping disertakan dalam formData (JSON string)
  let formMappingOverride: Partial<ReconColumnMapping> | null = null;
  const rawMappingField = formData.get("columnMapping");
  if (typeof rawMappingField === "string" && rawMappingField.trim().length > 0) {
    try {
      const parsedJson = JSON.parse(rawMappingField);
      const checked = columnMappingSchema.safeParse(parsedJson);
      if (checked.success && checked.data) {
        formMappingOverride = checked.data;
      }
    } catch {
      return NextResponse.json(
        { error: "Format JSON columnMapping tidak valid." },
        { status: 400 }
      );
    }
  }

  const arrayBuffer = await uploaded.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const fileCheck = validateReconFileInput(uploaded.name, buffer);
  if (!fileCheck.ok) {
    return NextResponse.json({ error: fileCheck.error }, { status: 400 });
  }

  const { meta, filePath } = await saveTempReconFile({
    uploadedBy: guard.session.user.id,
    originalFileName: uploaded.name,
    fileType: fileCheck.fileType,
    buffer,
  });

  try {
    const parsed = await parsePaymentStatementFile({
      filePath,
      fileType: meta.fileType,
      columnMappingOverride: formMappingOverride,
    });

    if (parsed.headers.length === 0) {
      await deleteTempReconFile(meta.previewId);
      return NextResponse.json(
        { error: "File tidak memiliki baris header yang terbaca." },
        { status: 400 }
      );
    }

    if (parsed.totalDataRows === 0) {
      await deleteTempReconFile(meta.previewId);
      return NextResponse.json(
        { error: "File pembayaran tidak memiliki baris data untuk dicocokkan." },
        { status: 400 }
      );
    }

    // Jika kolom wajib belum terdeteksi otomatis (header non-standar), simpan previewId agar user bisa mapping manual
    if (parsed.missingRequiredMappings.length > 0) {
      const payload: ReconPreviewResponse = {
        previewId: meta.previewId,
        fileName: meta.originalFileName,
        fileType: meta.fileType,
        fileSize: meta.fileSize,
        expiresAt: meta.expiresAt,
        headers: parsed.headers,
        columnMapping: parsed.columnMapping,
        missingRequiredMappings: parsed.missingRequiredMappings,
        summary: {
          totalRows: parsed.totalDataRows,
          cocok: 0,
          selisih: 0,
          tidakDitemukan: 0,
          perluPilihPeriode: 0,
          sudahLunas: 0,
          duplikat: 0,
          invalid: 0,
          siapSimpan: 0,
          totalNominalSiapSimpan: 0,
        },
        rows: [],
      };
      return NextResponse.json(payload);
    }

    const matched = await matchParsedPaymentRows({
      parsedRows: parsed.rows,
    });

    const payload: ReconPreviewResponse = {
      previewId: meta.previewId,
      fileName: meta.originalFileName,
      fileType: meta.fileType,
      fileSize: meta.fileSize,
      expiresAt: meta.expiresAt,
      headers: parsed.headers,
      columnMapping: parsed.columnMapping,
      missingRequiredMappings: [],
      summary: matched.summary,
      rows: matched.rows,
    };

    return NextResponse.json(payload);
  } catch (err) {
    await deleteTempReconFile(meta.previewId);
    console.error("[Reconciliation Preview] Gagal memproses file pembayaran:", err);
    return NextResponse.json(
      {
        error:
          "File pembayaran gagal dibaca atau rusak. Pastikan format .xlsx atau .csv valid.",
      },
      { status: 400 }
    );
  }
}
