"use client";

import { useMemo, useState } from "react";

import { useLiveData } from "../live-data";
import { DataOriginPill, MiniStats, OfflineNotice, PageHead } from "../ui-kit";
import type { ScreenDef } from "../site360-model";
import type { IndexDto } from "@/lib/accrual/snapshot";
import { formatCount, formatPercent, formatTry } from "@/lib/format";
import { formatPeriodTr, periodOf } from "@/lib/period";

type ImpactRow = {
  ruleId: string;
  ruleName: string;
  newRate: number;
  newAmount: number;
  stalePeriods: string[];
};

const KIND_LABELS: Record<string, string> = {
  published: "Yayımlanan oran",
  fixed: "Sabit oran",
};

const emptyIndexDraft = { code: "", name: "", kind: "published", description: "" };

export default function IndexDefinitionsScreen({
  screen,
  notify,
}: {
  screen: ScreenDef;
  notify: (message: string) => void;
}) {
  const { snapshot, live, call, refresh } = useLiveData();
  const [selectedId, setSelectedId] = useState<string>("");
  const [indexDraft, setIndexDraft] = useState(emptyIndexDraft);
  const [editing, setEditing] = useState(false);
  const [rateDraft, setRateDraft] = useState({ period: periodOf(new Date()), rate: "", source: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [impact, setImpact] = useState<ImpactRow[] | null>(null);

  const indexes = snapshot.indexes;
  const selected = useMemo<IndexDto | undefined>(
    () => indexes.find((entry) => entry.id === selectedId) ?? indexes[0],
    [indexes, selectedId],
  );

  const totalRates = indexes.reduce((carry, entry) => carry + entry.rates.length, 0);
  const linkedRules = indexes.reduce((carry, entry) => carry + entry.linkedRuleCount, 0);

  async function submit(action: () => Promise<{ ok: boolean; data: Record<string, unknown>; error: string }>, success: string) {
    setBusy(true);
    setError("");
    const result = await action();
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return null;
    }
    await refresh();
    notify(success);
    setBusy(false);
    return result.data;
  }

  async function saveIndex() {
    const payload = JSON.stringify(indexDraft);
    const data = await submit(
      () =>
        editing && selected
          ? call(`/api/tahakkuk/endeksler/${selected.id}`, { method: "PATCH", body: payload })
          : call("/api/tahakkuk/endeksler", { method: "POST", body: payload }),
      editing ? "Endeks tanımı güncellendi." : "Yeni artış endeksi eklendi.",
    );
    if (!data) return;
    if (typeof data.id === "string") setSelectedId(data.id);
    setIndexDraft(emptyIndexDraft);
    setEditing(false);
  }

  async function saveRate() {
    if (!selected) return;
    const data = await submit(
      () =>
        call(`/api/tahakkuk/endeksler/${selected.id}/oranlar`, {
          method: "POST",
          body: JSON.stringify(rateDraft),
        }),
      "Dönem oranı kaydedildi.",
    );
    if (!data) return;
    setImpact((data.impact as ImpactRow[] | undefined) ?? []);
    setRateDraft((current) => ({ ...current, rate: "", note: "" }));
  }

  async function deleteRate(period: string) {
    if (!selected) return;
    const data = await submit(
      () =>
        call(`/api/tahakkuk/endeksler/${selected.id}/oranlar`, {
          method: "DELETE",
          body: JSON.stringify({ period }),
        }),
      `${formatPeriodTr(period)} oranı silindi.`,
    );
    if (data) setImpact((data.impact as ImpactRow[] | undefined) ?? []);
  }

  async function deleteIndex(target: IndexDto) {
    await submit(
      () => call(`/api/tahakkuk/endeksler/${target.id}`, { method: "DELETE" }),
      `${target.code} endeksi silindi.`,
    );
  }

  if (!live) {
    return (
      <div className="content page-content">
        <PageHead screen={screen} />
        <OfflineNotice reason={snapshot.reason} />
      </div>
    );
  }

  return (
    <div className="content page-content">
      <PageHead
        screen={screen}
        action={
          <button
            className="primary"
            onClick={() => {
              setEditing(false);
              setIndexDraft(emptyIndexDraft);
              document.getElementById("index-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          >
            ＋ Endeks tanımı ekle
          </button>
        }
      />

      <MiniStats
        items={[
          ["Tanımlı endeks", formatCount(indexes.length), `${formatCount(totalRates)} dönem oranı`],
          ["Bağlı kural", formatCount(linkedRules), "Oran buradan okunuyor"],
          [
            "Güncel oran",
            selected?.latestRate === null || selected?.latestRate === undefined
              ? "—"
              : formatPercent(selected.latestRate, 2),
            selected?.latestPeriod ? formatPeriodTr(selected.latestPeriod) : "Oran girilmemiş",
          ],
        ]}
      />

      {error && <div className="inline-error" role="alert">{error}</div>}

      <div className="index-layout">
        <aside className="panel index-list">
          <div className="panel-title">
            <div>
              <h3>Artış endeksleri</h3>
              <p>Oran kurala yazılmaz; kural buradaki tanımı okur.</p>
            </div>
            <DataOriginPill live />
          </div>

          {indexes.map((entry) => (
            <button
              key={entry.id}
              className={`index-card ${entry.id === selected?.id ? "active" : ""}`}
              onClick={() => {
                setSelectedId(entry.id);
                setImpact(null);
              }}
            >
              <span className="index-code">{entry.code}</span>
              <b>{entry.name}</b>
              <small>
                {KIND_LABELS[entry.kind] ?? entry.kind} · {entry.rates.length} dönem · {entry.linkedRuleCount} kural
              </small>
              <i>
                {entry.latestRate === null ? "Oran yok" : formatPercent(entry.latestRate, 2)}
                {entry.latestPeriod ? ` · ${formatPeriodTr(entry.latestPeriod)}` : ""}
              </i>
            </button>
          ))}

          {indexes.length === 0 && (
            <div className="empty-state">
              <b>Henüz endeks yok</b>
              <span>Aşağıdaki formdan ilk artış endeksini tanımlayın.</span>
            </div>
          )}
        </aside>

        <section className="index-detail">
          {selected && (
            <>
              <article className="panel">
                <div className="panel-title">
                  <div>
                    <h3>{selected.name}</h3>
                    <p>{selected.description || "Açıklama girilmemiş."}</p>
                  </div>
                  <div className="panel-actions">
                    <button
                      className="secondary"
                      onClick={() => {
                        setEditing(true);
                        setIndexDraft({
                          code: selected.code,
                          name: selected.name,
                          kind: selected.kind,
                          description: selected.description,
                        });
                        document.getElementById("index-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                    >
                      Düzenle
                    </button>
                    <button className="danger" disabled={busy} onClick={() => deleteIndex(selected)}>
                      Sil
                    </button>
                  </div>
                </div>

                <div className="definition-meta">
                  <div><span>Kod</span><b>{selected.code}</b></div>
                  <div><span>Tür</span><b>{KIND_LABELS[selected.kind] ?? selected.kind}</b></div>
                  <div><span>Bağlı kural</span><b>{formatCount(selected.linkedRuleCount)}</b></div>
                  <div><span>Dönem sayısı</span><b>{formatCount(selected.rates.length)}</b></div>
                </div>

                <p className="hint-line">
                  {selected.kind === "published"
                    ? "Yayımlanan endeks: her ay için oran girilmesi beklenir, eksik ay uyarı üretir."
                    : "Sabit endeks: yalnızca zam uygulanan dönemlere oran girilir, diğer aylar %0 kabul edilir."}
                </p>
              </article>

              <article className="panel">
                <div className="panel-title">
                  <div>
                    <h3>Dönem oranları</h3>
                    <p>Bir satırı değiştirmek bu endekse bağlı tüm kuralların tutarını günceller.</p>
                  </div>
                </div>

                <div className="rate-form">
                  <label>
                    <span>Dönem</span>
                    <input
                      type="month"
                      value={rateDraft.period}
                      onChange={(event) => setRateDraft((current) => ({ ...current, period: event.target.value }))}
                    />
                  </label>
                  <label>
                    <span>Oran (%)</span>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0,00"
                      value={rateDraft.rate}
                      onChange={(event) => setRateDraft((current) => ({ ...current, rate: event.target.value }))}
                    />
                  </label>
                  <label>
                    <span>Kaynak</span>
                    <input
                      placeholder="TÜİK aylık"
                      value={rateDraft.source}
                      onChange={(event) => setRateDraft((current) => ({ ...current, source: event.target.value }))}
                    />
                  </label>
                  <label className="grow">
                    <span>Not</span>
                    <input
                      placeholder="İsteğe bağlı"
                      value={rateDraft.note}
                      onChange={(event) => setRateDraft((current) => ({ ...current, note: event.target.value }))}
                    />
                  </label>
                  <button className="primary" disabled={busy} onClick={saveRate}>
                    Oranı kaydet
                  </button>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Dönem</th>
                        <th>Oran</th>
                        <th>Kaynak</th>
                        <th>Not</th>
                        <th>İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.rates.map((rate) => (
                        <tr key={rate.id}>
                          <td>{formatPeriodTr(rate.period)}</td>
                          <td className={rate.rate < 0 ? "negative-text" : "positive-text"}>
                            {formatPercent(rate.rate, 2)}
                          </td>
                          <td>{rate.source || "—"}</td>
                          <td>{rate.note || "—"}</td>
                          <td>
                            <button
                              className="row-action"
                              disabled={busy}
                              onClick={() => {
                                setRateDraft({ period: rate.period, rate: String(rate.rate), source: rate.source, note: rate.note });
                              }}
                            >
                              Düzenle
                            </button>
                            <button className="row-action danger" disabled={busy} onClick={() => deleteRate(rate.period)}>
                              Sil
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {selected.rates.length === 0 && (
                    <div className="empty-state">
                      <b>Bu endekse henüz oran girilmemiş</b>
                      <span>Oran girilmeyen dönemler %0 artış kabul edilir.</span>
                    </div>
                  )}
                </div>
              </article>

              {impact && (
                <article className="panel impact-panel">
                  <div className="panel-title">
                    <div>
                      <h3>Değişikliğin etkisi</h3>
                      <p>Yeni oran bağlı kuralların güncel tutarına hemen yansır.</p>
                    </div>
                  </div>

                  {impact.length === 0 && <p className="hint-line">Bu endekse bağlı kural yok; değişiklik hiçbir tahakkuku etkilemedi.</p>}

                  {impact.map((row) => (
                    <div key={row.ruleId} className="impact-row">
                      <div>
                        <b>{row.ruleName}</b>
                        <small>Yeni birikimli artış {formatPercent(row.newRate, 2)}</small>
                      </div>
                      <div className="impact-amount">{formatTry(row.newAmount)}</div>
                      <div className={row.stalePeriods.length > 0 ? "impact-warn" : "impact-ok"}>
                        {row.stalePeriods.length > 0
                          ? `${row.stalePeriods.length} dönem eski oranla yazılmış — düzeltmek için o çalıştırmaları geri alıp tekrar çalıştırın.`
                          : "Yazılmış dönem etkilenmedi."}
                      </div>
                    </div>
                  ))}
                </article>
              )}
            </>
          )}

          <article className="panel" id="index-form">
            <div className="panel-title">
              <div>
                <h3>{editing ? "Endeks tanımını düzenle" : "Yeni endeks tanımı"}</h3>
                <p>Kod, kurallarda ve raporlarda görünen kısa kimliktir (TUFE, SABIT-10).</p>
              </div>
            </div>

            <div className="dynamic-form">
              <label>
                <span>Kod</span>
                <input
                  value={indexDraft.code}
                  placeholder="TUFE"
                  onChange={(event) => setIndexDraft((current) => ({ ...current, code: event.target.value }))}
                />
              </label>
              <label>
                <span>Ad</span>
                <input
                  value={indexDraft.name}
                  placeholder="TÜFE (Tüketici Fiyat Endeksi)"
                  onChange={(event) => setIndexDraft((current) => ({ ...current, name: event.target.value }))}
                />
              </label>
              <label>
                <span>Tür</span>
                <select
                  value={indexDraft.kind}
                  onChange={(event) => setIndexDraft((current) => ({ ...current, kind: event.target.value }))}
                >
                  <option value="published">Yayımlanan oran (aylık)</option>
                  <option value="fixed">Sabit oran (dönemsel)</option>
                </select>
              </label>
              <label className="full-field">
                <span>Açıklama</span>
                <textarea
                  rows={3}
                  value={indexDraft.description}
                  placeholder="Oranın kaynağı ve nasıl uygulandığı"
                  onChange={(event) => setIndexDraft((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
            </div>

            <div className="form-actions">
              <button
                className="secondary"
                onClick={() => {
                  setIndexDraft(emptyIndexDraft);
                  setEditing(false);
                  setError("");
                }}
              >
                Temizle
              </button>
              <button className="primary" disabled={busy} onClick={saveIndex}>
                {editing ? "Değişikliği kaydet" : "Endeksi ekle"}
              </button>
            </div>
          </article>
        </section>
      </div>
    </div>
  );
}
