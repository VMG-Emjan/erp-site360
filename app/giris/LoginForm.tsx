"use client";

import { useState } from "react";

/**
 * Giriş formu.
 *
 * Yanıt gövdesindeki `redirect` takip edilir; hedefi sunucu belirler
 * (kiracı → `/`, platform → `/admin`). Rol istemcide okunup dallanmaz, aksi
 * halde kullanıcı hedefi kendisi seçebilirmiş gibi görünürdü.
 */
export default function LoginForm({ returnTo }: { returnTo: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/auth/giris", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; redirect?: string };

      if (!response.ok || data.ok === false) {
        setError(data.error ?? `Giriş başarısız (${response.status}).`);
        return;
      }

      const target = data.redirect === "/admin" ? "/admin" : returnTo || "/";
      window.location.assign(target);
    } catch {
      setError("Sunucuya ulaşılamadı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-form" onSubmit={submit}>
      <label>
        <span>E-posta</span>
        <input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="ornek@site360.com"
        />
      </label>
      <label>
        <span>Parola</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••••"
        />
      </label>
      {error && <p className="login-error" role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={busy}>
        {busy ? "Giriş yapılıyor…" : "Giriş yap"}
      </button>
    </form>
  );
}
