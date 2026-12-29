import { NextResponse } from "next/server";
import { ADMIN_ROLES, requireApiSession } from "@/lib/auth/guards";
import { loadOfficerMatchingContext } from "@/lib/imports/matching";
import { parseImportExcelFile } from "@/lib/imports/parser";
import {
  cleanupExpiredTempImports,
  deleteTempImportFile,
  saveTempImportFile,
  validateXlsxFileInput,
} from "@/lib/imports/storage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const guard = await requireApiSession(request, {
    roles: ADMIN_ROLES,
    channels: ["web"],
  });
  if (!guard.ok) return guard.response;

  // Bersihkan file sementara kedaluwarsa secara berkala
  await cleanupExpiredTempImports().catch((err) => {
    console.error("Gagal membersihkan file sementara import:", err);
  });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Request harus berupa multipart/form-data yang valid." },
      { status: 400 }
    );
  }

  const uploaded = formData.get("file");
  if (!(uploaded instanceof File)) {
    return NextResponse.json(
      { error: "File Excel (.xlsx) wajib dipilih sebelum pratinjau." },
      { status: 400 }
    );
  }

  const arrayBuffer = await uploaded.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const fileError = validateXlsxFileInput(uploaded.name, buffer);
  if (fileError) {
    return NextResponse.json({ error: fileError }, { status: 400 });
  }

  const { meta, filePath } = await saveTempImportFile({
    uploadedBy: guard.session.user.id,
    originalFileName: uploaded.name,
    buffer,
  });

  try {
    const { activeOfficers, aliasMap } = await loadOfficerMatchingContext();
    const parsed = await parseImportExcelFile({
      filePath,
      activeOfficers,
      aliasMap,
      includePreviewRows: true,
    });

    if (parsed.missingRequiredHeaders.length > 0) {
      await deleteTempImportFile(meta.previewId);
      return NextResponse.json(
        {
          error: `Header wajib tidak ditemukan di sheet pertama: ${parsed.missingRequiredHeaders.join(", ")}. Pastikan file mengikuti format 37 kolom standar PLN.`,
        },
        { status: 400 }
      );
    }

    if (parsed.summary.totalRows === 0) {
      await deleteTempImportFile(meta.previewId);
      return NextResponse.json(
        { error: "File Excel tidak memiliki baris data untuk diimpor." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      previewId: meta.previewId,
      fileName: meta.originalFileName,
      fileSize: meta.fileSize,
      expiresAt: meta.expiresAt,
      summary: parsed.summary,
      unmappedOfficers: parsed.unmappedOfficers,
      activeOfficers,
      rows: parsed.previewRows,
    });
  } catch (err) {
    await deleteTempImportFile(meta.previewId);
    console.error("Gagal membaca file Excel untuk pratinjau:", err);
    return NextResponse.json(
      {
        error:
          "File Excel tidak dapat dibaca atau rusak. Pastikan file berformat .xlsx yang valid.",
      },
      { status: 400 }
    );
  }
}
