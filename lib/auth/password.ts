import bcrypt from "bcryptjs";
import { z } from "zod";

export const BCRYPT_COST_FACTOR = 10;
export const MAX_PASSWORD_UTF8_BYTES = 72;

export function isPasswordWithinBcryptLimit(password: string): boolean {
  return Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_UTF8_BYTES;
}

export const passwordSchema = z
  .string()
  .min(8, "Password minimal 8 karakter")
  .refine(isPasswordWithinBcryptLimit, {
    message: "Password maksimal 72 byte UTF-8",
  });

export const loginPasswordSchema = z
  .string()
  .min(1, "Password wajib diisi")
  .refine(isPasswordWithinBcryptLimit, {
    message: "Password maksimal 72 byte UTF-8",
  });

export async function hashPassword(plainPassword: string): Promise<string> {
  if (!isPasswordWithinBcryptLimit(plainPassword)) {
    throw new Error("Password melebihi batas 72 byte UTF-8 untuk bcrypt.");
  }
  return bcrypt.hash(plainPassword, BCRYPT_COST_FACTOR);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  if (!plainPassword || !isPasswordWithinBcryptLimit(plainPassword)) {
    return false;
  }
  return bcrypt.compare(plainPassword, passwordHash);
}
