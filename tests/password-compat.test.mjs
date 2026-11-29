import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../lib/auth/password.ts';

test('parola türetimi eski WebCrypto kayıtlarıyla uyumlu kalır', async () => {
  const password = 'TürkçeŞifre2026';
  const record = await hashPassword(password);
  assert.equal(record.iterations, 210000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', salt:Buffer.from(record.salt,'base64'), iterations:record.iterations, hash:'SHA-256'}, key, 256);
  assert.equal(record.hash, Buffer.from(bits).toString('base64'));
  assert.equal(await verifyPassword(password, record), true);
  assert.equal(await verifyPassword('YanlışParola1', record), false);
});
