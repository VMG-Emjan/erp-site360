/**
 * Parola saklama — WebCrypto PBKDF2-SHA256.
 *
 * Workers çalışma zamanında bcrypt/argon2 yoktur (native modül yüklenemez),
 * bu yüzden platformun sağladığı tek yavaşlatılmış türetme fonksiyonu olan
 * PBKDF2 kullanılır. Tuz her kullanıcıya özeldir ve iterasyon sayısı satıra
 * yazılır: ileride sayı artırıldığında eski kayıtlar kendi sayılarıyla
 * doğrulanmaya devam eder, kimse kilitlenmez.
 */

import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

const ITERATIONS = 210_000;
const KEY_BITS = 256;
const SALT_BYTES = 16;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  // Hosted Workers yerel crypto çağrılarında 100.000 üstünü reddeder.
  // Aynı algoritma ve kayıt biçimi, mevcut 210.000 tur korunarak çalışır.
  return pbkdf2Async(sha256, new TextEncoder().encode(password), salt, {
    c: iterations, dkLen: KEY_BITS / 8,
  });
}

export type PasswordRecord = { hash: string; salt: string; iterations: number };

export async function hashPassword(password: string): Promise<PasswordRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derive(password, salt, ITERATIONS);
  return { hash: toBase64(derived), salt: toBase64(salt), iterations: ITERATIONS };
}

/**
 * Sabit zamanlı karşılaştırma.
 *
 * `===` ilk farklı baytta döner ve harcanan süre doğru ön ek uzunluğunu
 * sızdırır. Tüm baytlar her durumda taranır.
 */
function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

export async function verifyPassword(password: string, record: PasswordRecord): Promise<boolean> {
  if (!record.hash || !record.salt) return false;
  try {
    const derived = await derive(password, fromBase64(record.salt), record.iterations || ITERATIONS);
    return equalBytes(derived, fromBase64(record.hash));
  } catch {
    return false;
  }
}

/** Parola kuralı — tek yerde, hem kayıt hem değiştirme aynı kapıdan geçsin. */
export function passwordProblem(password: string): string | null {
  if (typeof password !== "string" || password.length < 10) {
    return "Parola en az 10 karakter olmalı.";
  }
  if (password.length > 200) return "Parola çok uzun.";
  if (!/[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(password) || !/[0-9]/.test(password)) {
    return "Parola en az bir harf ve bir rakam içermeli.";
  }
  return null;
}
