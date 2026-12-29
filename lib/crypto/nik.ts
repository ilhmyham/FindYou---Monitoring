import crypto from "node:crypto";
import { getNikEncryptionKey } from "@/lib/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const VERSION_PREFIX = "v1";

/**
 * Enkripsi NIK memakai AES-256-GCM dengan IV acak 12 byte per baris.
 * Format tersimpan: v1:<ivHex>:<authTagHex>:<ciphertextHex>
 */
export function encryptNik(plainNik: string): string {
  const cleaned = plainNik.trim();
  if (!cleaned) {
    throw new Error("NIK tidak boleh kosong saat enkripsi.");
  }

  const key = getNikEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(cleaned, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION_PREFIX,
    iv.toString("hex"),
    authTag.toString("hex"),
    encrypted.toString("hex"),
  ].join(":");
}

export function decryptNik(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error("Format payload enkripsi NIK tidak valid.");
  }

  const [, ivHex, authTagHex, cipherHex] = parts;
  const key = getNikEncryptionKey();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const ciphertext = Buffer.from(cipherHex, "hex");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * Samarkan NIK secara default sesuai DESIGN.md: "3372••••••••0001".
 */
export function maskNik(plainNik: string | null | undefined): string {
  if (!plainNik) return "—";
  const cleaned = plainNik.trim();
  if (cleaned.length <= 8) {
    return "•".repeat(cleaned.length);
  }
  const head = cleaned.slice(0, 4);
  const tail = cleaned.slice(-4);
  return `${head}${"•".repeat(Math.max(4, cleaned.length - 8))}${tail}`;
}
