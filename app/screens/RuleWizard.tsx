"use client";

import { useMemo, useState } from "react";

import { useLiveData } from "../live-data";
import type { IndexDto, RuleDto, UnitDto } from "@/lib/accrual/snapshot";
import type { RunPlan } from "@/lib/accrual/engine";
import { formatCount, formatPercent, formatTry } from "@/lib/format";
import { formatDateTr, formatPeriodTr, periodOf } from "@/lib/period";

const STEPS = ["Temel bilgiler", "Hedef kitle", "Tutar ve artış", "Zamanlama ve önizleme"];

type Draft = {
  name: string;
  direction: string;
  category: string;
  status: string;
  targetType: string;
  targetRef: string;
  useShareRatio: boolean;
  baseAmount: string;
  rateMode: string;
  indexId: string;
  manualRate: string;
  rounding: string;
  frequency: string;
  dayOfMonth: string;
  startPeriod: string;
  endPeriod: string;
  descriptionTemplate: string;
};

function draftFromRule(rule: RuleDto | null): Draft {
  if (!rule) {
    return {
      name: "",
      direction: "income",
      category: "Aidat",
      status: "active",
      targetType: "all-units",
      targetRef: "",
      useShareRatio: false,
      baseAmount: "",
      rateMode: "none",
      indexId: "",
      manualRate: "0",
      rounding: "none",
      frequency: "monthly",
      dayOfMonth: "1",
      startPeriod: periodOf(new Date()),
      endPeriod: "",
      descriptionTemplate: "{donem} {kural}",
    };
  }

  return {
    name: rule.name,
    direction: rule.direction,
    category: rule.category,
    status: rule.status,
    targetType: rule.targetType,
    targetRef: rule.targetRef,
    useShareRatio: rule.useShareRatio,
    baseAmount: String(rule.baseAmount),
    rateMode: rule.rateMode,
    indexId: rule.indexId ?? "",
    manualRate: String(rule.manualRate),
    rounding: rule.rounding,
    frequency: rule.frequency,
    dayOfMonth: String(rule.dayOfMonth),
    startPeriod: rule.startPeriod,
    endPeriod: rule.endPeriod ?? "",
    descriptionTemplate: rule.descriptionTemplate,
  };
}

function toPayload(draft: Draft) {
  return {
    ...draft,
    baseAmount: Number(draft.baseAmount.replace(",", ".")) || 0,
    manualRate: Number(draft.manualRate.replace(",", ".")) || 0,
    dayOfMonth: Number(draft.dayOfMonth) || 1,
    endPeriod: draft.endPeriod || null,
    indexId: draft.rateMode === "index" ? draft.indexId : null,
  };
}

/** Adım geçilebilir mi — kullanıcıyı eksik veriyle ilerletmemek için. */
function stepBlockers(draft: Draft, step: number): string[] {
  const problems: string[] = [];
  if (step === 0) {
    if (draft.name.trim().length < 2) problems.push("Kural adı en az 2 karakter olmalı.");
    if (draft.category.trim() === "") problems.push("Gelir/gider türü zorunlu.");
  }
  if (step === 1 && draft.targetType !== "all-units" && draft.targetRef.trim() === "") {
    problems.push("Seçilen hedef için bir değer belirtin.");
  }
  if (step === 2) {
    const amount = Number(draft.baseAmount.replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) problems.push("Baz tutar 0'dan büyük olmalı.");
    if (draft.rateMode === "index" && !draft.indexId) problems.push("Endeks modunda bir artış endeksi seçin.");
  }
  if (step === 3) {
    if (!/^\d{4}-\d{2}$/.test(draft.startPeriod)) problems.push("Başlangıç dönemi seçilmeli.");
  }
  return problems;
}

export default function RuleWizard({
  initial,
  indexes,
  units,
  onClose,
  onSaved,
}: {
  initial: RuleDto | null;
  indexes: IndexDto[];
  units: UnitDto[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { call } = useLiveData();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(initial));
  const [plans, setPlans] = useState<RunPlan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const blockers = stepBlockers(draft, step);
  const blocks = useMemo(() => [...new Set(units.map((unit) => unit.block))], [units]);
  const duesGroups = useMemo(() => [...new Set(units.map((unit) => unit.duesGroup))], [units]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setPlans(null);
  }

  async function preview() {
    setBusy(true);
    setError("");
    const result = await call("/api/tahakkuk/onizleme", {
      method: "POST",
      body: JSON.stringify({ ruleId: initial?.id ?? "", rule: toPayload(draft) }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPlans((result.data.plans as RunPlan[]) ?? []);
  }

  async function save() {
    setBusy(true);
    setError("");
    const body = JSON.stringify(toPayload(draft));
    const result = initial
      ? await call(`/api/tahakkuk/kurallar/${initial.id}`, { method: "PATCH", body })
      : await call("/api/tahakkuk/kurallar", { method: "POST", body });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved(initial ? "Kural güncellendi." : "Yeni otomatik işlem kuralı oluşturuldu.");
  }

  const previewTotals = plans
    ? {
        periods: plans.length,
        entries: plans.reduce((carry, plan) => carry + plan.entries.length, 0),
        total: plans.reduce((carry, plan) => carry + plan.totalAmount, 0),
      }
    : null;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal wizard" role="dialog" aria-modal="true" aria-labelledby="wizard-title">
        <div className="modal-head">
          <div>
            <span className="modal-icon">⚙</span>
            <div>
              <h2 id="wizard-title">{initial ? "Kuralı düzenle" : "Yeni otomatik işlem kuralı"}</h2>
              <p>Adım {step + 1} / {STEPS.length} · {STEPS[step]}</p>
            </div>
          </div>
          <button aria-label="Kapat" onClick={onClose}>×</button>
        </div>

        <ol className="wizard-steps">
          {STEPS.map((label, index) => (
            <li key={label} className={index === step ? "current" : index < step ? "done" : ""}>
              <b>{index + 1}</b>
              <span>{label}</span>
            </li>
          ))}
        </ol>

        <div className="modal-body">
          {step === 0 && (
            <div className="dynamic-form">
              <label>
                <span>Kural adı</span>
                <input value={draft.name} placeholder="Aylık aidat" onChange={(event) => update("name", event.target.value)} />
              </label>
              <label>
                <span>Yön</span>
                <select value={draft.direction} onChange={(event) => update("direction", event.target.value)}>
                  <option value="income">Gelir (mesken borçlandırma)</option>
                  <option value="expense">Gider (cari borç)</option>
                </select>
              </label>
              <label>
                <span>{draft.direction === "income" ? "Gelir türü" : "Gider türü"}</span>
                <input value={draft.category} placeholder="Aidat" onChange={(event) => update("category", event.target.value)} />
              </label>
              <label>
                <span>Durum</span>
                <select value={draft.status} onChange={(event) => update("status", event.target.value)}>
                  <option value="active">Aktif</option>
                  <option value="paused">Duraklatıldı</option>
                </select>
              </label>
            </div>
          )}

          {step === 1 && (
            <div className="dynamic-form">
              <label>
                <span>Hedef türü</span>
                <select
                  value={draft.targetType}
                  onChange={(event) => {
                    update("targetType", event.target.value);
                    update("targetRef", "");
                  }}
                >
                  <option value="all-units">Tüm bağımsız bölümler</option>
                  <option value="block">Tek blok</option>
                  <option value="dues-group">Aidat grubu</option>
                  <option value="unit">Tek mesken</option>
                  <option value="current-account">Cari hesap (gider)</option>
                </select>
              </label>

              {draft.targetType === "block" && (
                <label>
                  <span>Blok</span>
                  <select value={draft.targetRef} onChange={(event) => update("targetRef", event.target.value)}>
                    <option value="">Seçiniz</option>
                    {blocks.map((block) => <option key={block} value={block}>{block}</option>)}
                  </select>
                </label>
              )}

              {draft.targetType === "dues-group" && (
                <label>
                  <span>Aidat grubu</span>
                  <select value={draft.targetRef} onChange={(event) => update("targetRef", event.target.value)}>
                    <option value="">Seçiniz</option>
                    {duesGroups.map((group) => <option key={group} value={group}>{group}</option>)}
                  </select>
                </label>
              )}

              {draft.targetType === "unit" && (
                <label>
                  <span>Mesken</span>
                  <select value={draft.targetRef} onChange={(event) => update("targetRef", event.target.value)}>
                    <option value="">Seçiniz</option>
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>{unit.block} / {unit.doorNo} · {unit.residentName}</option>
                    ))}
                  </select>
                </label>
              )}

              {draft.targetType === "current-account" && (
                <label>
                  <span>Cari ünvan</span>
                  <input value={draft.targetRef} placeholder="ABC Asansör Ltd." onChange={(event) => update("targetRef", event.target.value)} />
                </label>
              )}

              {draft.targetType !== "current-account" && (
                <label className="switch-field">
                  <span>Arsa payı ile çarp</span>
                  <input
                    type="checkbox"
                    checked={draft.useShareRatio}
                    onChange={(event) => update("useShareRatio", event.target.checked)}
                  />
                  <small>Açıkken her mesken kendi payı oranında borçlandırılır.</small>
                </label>
              )}

              <p className="hint-line full-field">
                {draft.targetType === "all-units"
                  ? `${formatCount(units.filter((unit) => unit.active).length)} aktif mesken hedeflenecek.`
                  : draft.targetType === "current-account"
                    ? "Tek bir cari borcu oluşturulur, mesken borçlandırılmaz."
                    : "Seçime uyan aktif meskenler hedeflenir."}
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="dynamic-form">
              <label>
                <span>Baz tutar (₺)</span>
                <input
                  type="number"
                  step="0.01"
                  value={draft.baseAmount}
                  placeholder="3500"
                  onChange={(event) => update("baseAmount", event.target.value)}
                />
              </label>
              <label>
                <span>Artış kaynağı</span>
                <select value={draft.rateMode} onChange={(event) => update("rateMode", event.target.value)}>
                  <option value="none">Artış yok</option>
                  <option value="index">Artış endeksi (tanımdan oku)</option>
                  <option value="manual">Elle tek seferlik oran</option>
                </select>
              </label>

              {draft.rateMode === "index" && (
                <label>
                  <span>Artış endeksi</span>
                  <select value={draft.indexId} onChange={(event) => update("indexId", event.target.value)}>
                    <option value="">Seçiniz</option>
                    {indexes.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.code} · {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {draft.rateMode === "manual" && (
                <label>
                  <span>Oran (%)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={draft.manualRate}
                    onChange={(event) => update("manualRate", event.target.value)}
                  />
                </label>
              )}

              <label>
                <span>Yuvarlama</span>
                <select value={draft.rounding} onChange={(event) => update("rounding", event.target.value)}>
                  <option value="none">Yuvarlama yok</option>
                  <option value="nearest-1">En yakın 1 ₺</option>
                  <option value="nearest-10">En yakın 10 ₺</option>
                  <option value="up-10">Yukarı 10 ₺</option>
                  <option value="up-100">Yukarı 100 ₺</option>
                </select>
              </label>

              <p className="hint-line full-field">
                {draft.rateMode === "index"
                  ? "Oran kurala kopyalanmaz. Endeks tanımındaki dönem oranları bileşik uygulanır; oran düzeltilirse bu kural da otomatik güncellenir."
                  : draft.rateMode === "manual"
                    ? "Elle oran, başlangıç döneminden sonraki tüm dönemlere tek seferlik artış olarak uygulanır."
                    : "Baz tutar her dönem aynı kalır."}
              </p>
            </div>
          )}

          {step === 3 && (
            <>
              <div className="dynamic-form">
                <label>
                  <span>Sıklık</span>
                  <select value={draft.frequency} onChange={(event) => update("frequency", event.target.value)}>
                    <option value="monthly">Her ay</option>
                    <option value="quarterly">3 ayda bir</option>
                    <option value="yearly">Yılda bir</option>
                  </select>
                </label>
                <label>
                  <span>Ayın günü</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={draft.dayOfMonth}
                    onChange={(event) => update("dayOfMonth", event.target.value)}
                  />
                </label>
                <label>
                  <span>Başlangıç dönemi</span>
                  <input type="month" value={draft.startPeriod} onChange={(event) => update("startPeriod", event.target.value)} />
                </label>
                <label>
                  <span>Bitiş dönemi (boş = süresiz)</span>
                  <input type="month" value={draft.endPeriod} onChange={(event) => update("endPeriod", event.target.value)} />
                </label>
                <label className="full-field">
                  <span>Açıklama şablonu</span>
                  <input
                    value={draft.descriptionTemplate}
                    onChange={(event) => update("descriptionTemplate", event.target.value)}
                  />
                  <small>Kullanılabilir alanlar: {"{donem} {kural} {blok} {kapi} {sakin} {tutar}"}</small>
                </label>
              </div>

              <div className="preview-bar">
                <div>
                  <b>Çalışma anı</b>
                  <span>Her dönemin {draft.dayOfMonth}. günü saat 03:00 (Europe/Istanbul)</span>
                </div>
                <button className="secondary" disabled={busy} onClick={preview}>
                  {busy ? "Hesaplanıyor..." : "Önizle"}
                </button>
              </div>

              {previewTotals && (
                <div className="preview-summary">
                  <article><span>Bekleyen dönem</span><b>{formatCount(previewTotals.periods)}</b></article>
                  <article><span>Üretilecek kayıt</span><b>{formatCount(previewTotals.entries)}</b></article>
                  <article><span>Toplam tutar</span><b>{formatTry(previewTotals.total)}</b></article>
                </div>
              )}

              {plans && plans.length === 0 && (
                <div className="empty-state">
                  <b>Şu an bekleyen dönem yok</b>
                  <span>Kural kaydedilir ve ilk tahakkuk anı geldiğinde otomatik çalışır.</span>
                </div>
              )}

              {plans && plans.length > 0 && (
                <div className="table-wrap preview-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Dönem</th>
                        <th>Uygulanan artış</th>
                        <th>Birim tutar</th>
                        <th>Kayıt</th>
                        <th>Toplam</th>
                        <th>Vade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plans.map((plan) => (
                        <tr key={plan.period}>
                          <td>{formatPeriodTr(plan.period)}</td>
                          <td>{formatPercent(plan.appliedRate, 2)}</td>
                          <td>{formatTry(plan.unitAmount)}</td>
                          <td>{formatCount(plan.entries.length)}</td>
                          <td>{formatTry(plan.totalAmount)}</td>
                          <td>{plan.entries[0] ? formatDateTr(plan.entries[0].dueDate) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {plans && plans.some((plan) => plan.missingRatePeriods.length > 0) && (
                <div className="inline-warning">
                  Eksik oran uyarısı:{" "}
                  {[...new Set(plans.flatMap((plan) => plan.missingRatePeriods))]
                    .map((period) => formatPeriodTr(period))
                    .join(", ")}{" "}
                  dönemleri için endekste oran yok; bu aylar %0 artış kabul edildi.
                </div>
              )}
            </>
          )}

          {blockers.length > 0 && <div className="inline-warning">{blockers.join(" ")}</div>}
          {error && <div className="inline-error" role="alert">{error}</div>}
        </div>

        <div className="modal-foot">
          <button className="secondary" disabled={step === 0} onClick={() => setStep((value) => Math.max(0, value - 1))}>
            Geri
          </button>
          {step < STEPS.length - 1 ? (
            <button
              className="primary"
              disabled={blockers.length > 0}
              onClick={() => setStep((value) => Math.min(STEPS.length - 1, value + 1))}
            >
              İleri
            </button>
          ) : (
            <button className="primary" disabled={busy || blockers.length > 0} onClick={save}>
              {initial ? "Değişikliği kaydet" : "Kuralı oluştur"}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
