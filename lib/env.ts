import { z } from "zod";

const hexKey64Schema = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "NIK_ENCRYPTION_KEY harus tepat 64 karakter hex (32 byte)");

export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET belum dikonfigurasi atau terlalu pendek (minimal 16 karakter)."
    );
  }
  return secret;
}

export function getNikEncryptionKey(): Buffer {
  const raw = process.env.NIK_ENCRYPTION_KEY?.trim() ?? "";
  const parsed = hexKey64Schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "NIK_ENCRYPTION_KEY tidak valid.");
  }
  return Buffer.from(parsed.data, "hex");
}

export function isSessionCookieSecure(): boolean {
  return process.env.SESSION_COOKIE_SECURE === "true";
}

export function getAppTimezone(): string {
  return process.env.APP_TIMEZONE?.trim() || "Asia/Jakarta";
}

export function getUploadDir(): string {
  return process.env.UPLOAD_DIR?.trim() || "./uploads";
}
