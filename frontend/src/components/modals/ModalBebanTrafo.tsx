import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../services/api';
import type {
  Measurement,
  Period,
  SaveMeasurementRequest,
  Transformer,
  TransformerWritePayload,
} from '../../types';
import { useNotification } from '../../context/NotificationContext';
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { ModalErrorAlert } from '../ModalErrorAlert';
import { ModalOverlay } from '../ModalOverlay';
import { computeIncomingAnalysis } from '../../features/transformers/analysis';
import { formatTanggalIndonesia, todayIsoDate } from '../../features/transformers/format';

const numericInputValue = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);

const dateInputValue = (value: string | null | undefined): string => {
  if (!value) return '';
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
};

const timeInputValue = (value: string | null | undefined): string => {
  if (!value) return '';
  const match = String(value).match(/^((?:[01]\d|2[0-3]):[0-5]\d)/);
  return match ? match[1] : '';
};

/** Angka arus ditampilkan seperti ground truth: tanpa desimal paksaan. */
const formatAngka = (value: number): string => String(value);

const formatPersen = (value: number): string => value.toFixed(1);

interface Draft {
  voltageR: string;
  voltageS: string;
  voltageT: string;
  currentR: string;
  currentS: string;
  currentT: string;
  currentN: string;
  date: string;
  time: string;
}

const emptyDraft = (): Draft => ({
  voltageR: '220',
  voltageS: '220',
  voltageT: '220',
  currentR: '0',
  currentS: '0',
  currentT: '0',
  currentN: '0',
  date: todayIsoDate(),
  time: '',
});

const draftFromMeasurement = (measurement: Measurement | null): Draft => {
  if (!measurement) return emptyDraft();
  return {
    voltageR: numericInputValue(measurement.voltage.r),
    voltageS: numericInputValue(measurement.voltage.s),
    voltageT: numericInputValue(measurement.voltage.t),
    currentR: numericInputValue(measurement.incoming.r),
    currentS: numericInputValue(measurement.incoming.s),
    currentT: numericInputValue(measurement.incoming.t),
    currentN: numericInputValue(measurement.incoming.n),
    date: dateInputValue(measurement.measurementDate) || todayIsoDate(),
    time: timeInputValue(measurement.measurementTime),
  };
};

type PeriodAnalysis = ReturnType<typeof computeIncomingAnalysis>;

interface PeriodCardProps {
  period: Period;
  activePeriod: Period;
  analysis: PeriodAnalysis;
  dateLabel: string;
  onSelect: (period: Period) => void;
}

function PeriodSummaryCard({
  period,
  activePeriod,
  analysis,
  dateLabel,
  onSelect,
}: PeriodCardProps) {
  const isWbp = period === 'wbp';
  const isActive = activePeriod === period;
  const borderClass = isWbp
    ? isActive
      ? 'border-2 border-orange-400 bg-orange-50/50'
      : 'border border-gray-200 bg-slate-50/70 hover:border-blue-300'
    : isActive
      ? 'border-2 border-plnBlue bg-blue-50/50'
      : 'border border-gray-200 bg-slate-50/70 hover:border-orange-300';

  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={() => onSelect(period)}
      className={`cursor-pointer p-3 rounded-xl transition-all text-left w-full ${borderClass}`}
    >
      <div className="flex items-center justify-between mb-1">
        <span
          className={`text-[11px] font-bold uppercase flex items-center ${
            isWbp ? 'text-orange-700' : 'text-plnDark'
          }`}
        >
          <i
            className={`fa-solid ${isWbp ? 'fa-moon' : 'fa-sun text-amber-500'} mr-1`}
            aria-hidden="true"
          ></i>
          Incoming {period.toUpperCase()} ({isWbp ? '17.00 - 22.00' : '22.00 - 17.00'})
        </span>
        <span
          className={`text-[10px] font-semibold text-gray-500 bg-white px-2 py-0.5 rounded-full border ${
            isWbp ? 'border-orange-100' : 'border-gray-200'
          }`}
        >
          {dateLabel}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between text-xs gap-1">
        <span className="font-mono font-bold text-gray-800">
          R:{formatAngka(analysis.ir)} | S:{formatAngka(analysis.is)} | T:
          {formatAngka(analysis.it)} | N:{formatAngka(analysis.inVal)} A
        </span>
        <span className="text-[11px] font-semibold text-gray-600">
          Beban: {formatPersen(analysis.loadingPercent)}% | Pincang:{' '}
          {formatPersen(analysis.unbalance)}%
        </span>
      </div>
    </button>
  );
}

function getRecommendation(
  analysis: PeriodAnalysis,
  period: Period,
): { boxClass: string; message: React.ReactNode } {
  const pLabel = period.toUpperCase();
  const unbalance = formatPersen(analysis.unbalance);
  const loadingPercent = formatPersen(analysis.loadingPercent);

  let fasaTertinggi: 'R' | 'S' | 'T' = 'R';
  if (analysis.is > analysis.ir && analysis.is >= analysis.it) fasaTertinggi = 'S';
  if (analysis.it > analysis.ir && analysis.it > analysis.is) fasaTertinggi = 'T';

  let fasaTerendah: 'R' | 'S' | 'T' = 'R';
  if (analysis.is < analysis.ir && analysis.is <= analysis.it) fasaTerendah = 'S';
  if (analysis.it < analysis.ir && analysis.it < analysis.is) fasaTerendah = 'T';

  if (analysis.loadingPercent > 80) {
    return {
      boxClass: 'bg-red-50 border-red-200 text-red-700',
      message: (
        <>
          <strong>Peringatan Trafo Overload ({pLabel}):</strong> Pembebanan Incoming
          mencapai {loadingPercent}% (melebihi batas 80%) dengan ketidakseimbangan{' '}
          {unbalance}%. Pertimbangkan pecah beban, sisip trafo, atau uprating
          kapasitas trafo.
        </>
      ),
    };
  }
  if (analysis.unbalance > 15 || analysis.inVal > 40) {
    return {
      boxClass: 'bg-red-50 border-red-200 text-red-700',
      message: (
        <>
          <strong>Peringatan Trafo Pincang Kritis ({pLabel}):</strong>{' '}
          Ketidakseimbangan Incoming tinggi ({unbalance}%) dengan arus netral{' '}
          {formatAngka(analysis.inVal)} A. Beban fasa {fasaTertinggi} (
          {formatAngka(Math.max(analysis.ir, analysis.is, analysis.it))} A) jauh lebih
          tinggi dibanding fasa {fasaTerendah} (
          {formatAngka(Math.min(analysis.ir, analysis.is, analysis.it))} A). Segera
          lakukan pemerataan beban dari fasa {fasaTertinggi} ke {fasaTerendah}.
        </>
      ),
    };
  }
  if (analysis.unbalance > 10) {
    return {
      boxClass: 'bg-amber-50 border-amber-200 text-amber-700',
      message: (
        <>
          <strong>Waspada Trafo Pincang ({pLabel}):</strong> Ketidakseimbangan
          Incoming {unbalance}%. Fasa {fasaTertinggi} mendominasi pembebanan. Pantau
          pemanasan di sambungan terminal bushing fasa {fasaTertinggi}.
        </>
      ),
    };
  }
  return {
    boxClass: 'bg-green-50 border-green-200 text-green-700',
    message: (
      <>
        <strong>Kondisi Seimbang &amp; Aman ({pLabel}):</strong> Ketidakseimbangan
        Incoming {unbalance}% dan pembebanan {loadingPercent}%. Arus netral aman (
        {formatAngka(analysis.inVal)} A) dan tegangan pangkal stabil.
      </>
    ),
  };
}

interface ModalBebanTrafoProps {
  trafoId: string | null;
  /** Periode analisis yang sedang aktif saat dialog dibuka. */
  initialPeriod?: Period;
  onClose: () => void;
  onSaved: () => void;
}

export const ModalBebanTrafo: React.FC<ModalBebanTrafoProps> = ({
  trafoId,
  initialPeriod = 'wbp',
  onClose,
  onSaved,
}) => {
  const { showNotif } = useNotification();
  const dialogRef = useRef<HTMLDivElement>(null);
  const loadRequestRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<Period>(initialPeriod);
  const [transformer, setTransformer] = useState<Transformer | null>(null);
  const [wbpMeasurement, setWbpMeasurement] = useState<Measurement | null>(null);
  const [lwbpMeasurement, setLwbpMeasurement] = useState<Measurement | null>(null);
  const [drafts, setDrafts] = useState<{ wbp: Draft; lwbp: Draft }>({
    wbp: emptyDraft(),
    lwbp: emptyDraft(),
  });
  const [grounding, setGrounding] = useState('');
  const initialGroundingRef = useRef<string | null>(null);

  useModalAccessibility(dialogRef, onClose, Boolean(trafoId));

  useEffect(() => {
    if (trafoId) {
      void loadData(trafoId);
    }
    return () => {
      loadRequestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trafoId]);

  const loadData = async (id: string) => {
    const requestId = ++loadRequestRef.current;
    try {
      setLoading(true);
      setLoaded(false);
      setError('');
      setActiveTab(initialPeriod === 'lwbp' ? 'lwbp' : 'wbp');
      setTransformer(null);
      setWbpMeasurement(null);
      setLwbpMeasurement(null);
      setDrafts({ wbp: emptyDraft(), lwbp: emptyDraft() });
      setGrounding('');
      initialGroundingRef.current = null;

      const [transformerRes, measurementRes] = await Promise.all([
        api.getTransformerById(id),
        api.getMeasurements(id),
      ]);
      if (requestId !== loadRequestRef.current) return;
      if (!transformerRes?.data || !measurementRes?.data) {
        throw new Error('Data pengukuran tidak dapat dimuat.');
      }

      const loadedTransformer = transformerRes.data;
      const storedGrounding = loadedTransformer.grounding ?? null;
      const { wbp, lwbp } = measurementRes.data;

      setTransformer(loadedTransformer);
      setGrounding(storedGrounding ?? '');
      initialGroundingRef.current = storedGrounding;
      setWbpMeasurement(wbp);
      setLwbpMeasurement(lwbp);
      setDrafts({
        wbp: draftFromMeasurement(wbp),
        lwbp: draftFromMeasurement(lwbp),
      });
      setLoaded(true);
    } catch (caught: unknown) {
      if (requestId !== loadRequestRef.current) return;
      const message =
        caught instanceof Error ? caught.message : 'Data pengukuran tidak dapat dimuat.';
      setError(message);
      showNotif('Gagal Memuat', message);
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  };

  const updateActiveDraft = (field: keyof Draft, value: string) => {
    setDrafts((previous) => ({
      ...previous,
      [activeTab]: { ...previous[activeTab], [field]: value },
    }));
  };

  const activeDraft = drafts[activeTab];
  const activeMeasurement = activeTab === 'wbp' ? wbpMeasurement : lwbpMeasurement;

  const parsedCapacity = parseFloat(transformer?.capacity ?? '');
  const capacityKva =
    transformer?.capacityKva && transformer.capacityKva > 0
      ? transformer.capacityKva
      : Number.isFinite(parsedCapacity) && parsedCapacity > 0
        ? parsedCapacity
        : 100;

  const wbpAnalysis = computeIncomingAnalysis(wbpMeasurement?.incoming, capacityKva);
  const lwbpAnalysis = computeIncomingAnalysis(lwbpMeasurement?.incoming, capacityKva);
  const activeAnalysis = activeTab === 'wbp' ? wbpAnalysis : lwbpAnalysis;

  const formatMetricVoltage = (
    measurement: Measurement | null,
    phase: 'r' | 's' | 't',
  ): string => {
    if (!measurement) return '220';
    const value = measurement.voltage[phase];
    return value === null || value === undefined ? '-' : formatAngka(value);
  };

  const activeVoltage = {
    r: formatMetricVoltage(activeMeasurement, 'r'),
    s: formatMetricVoltage(activeMeasurement, 's'),
    t: formatMetricVoltage(activeMeasurement, 't'),
  };

  const loadingLabel =
    activeAnalysis.loadingPercent > 80
      ? 'Overload'
      : activeAnalysis.loadingPercent > 60
        ? 'Optimal'
        : 'Aman';
  const loadingClass =
    activeAnalysis.loadingPercent > 80
      ? 'text-red-600'
      : activeAnalysis.loadingPercent > 60
        ? 'text-green-600'
        : 'text-blue-600';

  const unbalanceLabel =
    activeAnalysis.unbalance > 20
      ? 'Pincang Kritis'
      : activeAnalysis.unbalance > 10
        ? 'Pincang Waspada'
        : 'Seimbang';
  const unbalanceClass =
    activeAnalysis.unbalance > 20
      ? 'text-red-600'
      : activeAnalysis.unbalance > 10
        ? 'text-amber-600'
        : 'text-green-600';

  const groundingConnected = grounding === 'Ada';
  const groundingBroken = grounding === 'Putus';
  const groundingText = groundingConnected
    ? 'Pentanahan: Tersambung (Baik)'
    : groundingBroken
      ? 'Pentanahan: PUTUS / ANOMALI'
      : `Pentanahan: ${grounding || 'Belum diisi'}`;
  const groundingClass = groundingConnected
    ? 'text-green-600 font-semibold'
    : groundingBroken
      ? 'text-red-600 font-bold'
      : 'text-gray-500 font-semibold';

  const barMax = Math.max(
    activeAnalysis.ir,
    activeAnalysis.is,
    activeAnalysis.it,
    activeAnalysis.nominalA * 0.8,
    1,
  );
  const barPercent = (value: number): string =>
    `${Math.min(100, Math.round((value / barMax) * 100))}%`;

  const recommendation = getRecommendation(activeAnalysis, activeTab);

  const lastUpdatedLabel =
    formatTanggalIndonesia(
      activeMeasurement?.measurementDate,
      activeMeasurement?.measurementTime,
    ) ?? 'Belum ada update manual';

  const activeBranches = activeMeasurement?.branches ?? [];

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trafoId || !transformer) return;

    const voltageInputs = [activeDraft.voltageR, activeDraft.voltageS, activeDraft.voltageT];
    const currentInputs = [
      activeDraft.currentR,
      activeDraft.currentS,
      activeDraft.currentT,
      activeDraft.currentN,
    ];
    const parsedVoltage = voltageInputs.map((value) => Number(value));
    const parsedCurrent = currentInputs.map((value) => Number(value));

    if (
      voltageInputs.some((value) => value.trim() === '') ||
      parsedVoltage.some((value) => !Number.isFinite(value) || value < 0 || value > 500)
    ) {
      setError('Tegangan R, S, dan T wajib diisi dengan angka antara 0 dan 500 V.');
      return;
    }
    if (
      currentInputs.some((value) => value.trim() === '') ||
      parsedCurrent.some((value) => !Number.isFinite(value) || value < 0)
    ) {
      setError('Arus incoming R, S, T, dan N wajib diisi dengan angka nol atau lebih besar.');
      return;
    }

    const branches = activeBranches.map((branch) => ({
      name: branch.name,
      r: branch.r,
      s: branch.s,
      t: branch.t,
      n: branch.n,
      fuse: branch.fuse,
      note: branch.note,
    }));

    const payload: SaveMeasurementRequest = {
      period: activeTab,
      voltage: {
        r: parsedVoltage[0],
        s: parsedVoltage[1],
        t: parsedVoltage[2],
      },
      incoming: {
        r: parsedCurrent[0],
        s: parsedCurrent[1],
        t: parsedCurrent[2],
        n: parsedCurrent[3],
      },
      branches,
      measurementDate: activeDraft.date.trim() || null,
      measurementTime: activeDraft.time.trim() || null,
    };

    const nextGrounding = grounding.trim() || null;
    const nextBrand = transformer.brand ?? null;
    const metadataChanges: { brand?: string | null; grounding?: string | null } = {};
    if (nextGrounding !== initialGroundingRef.current) {
      metadataChanges.brand = nextBrand;
      metadataChanges.grounding = nextGrounding;
    }

    setSaving(true);
    setError('');
    let metadataSaved = false;
    try {
      if (Object.keys(metadataChanges).length > 0) {
        const writePayload: TransformerWritePayload = {
          name: transformer.name,
          feeder: transformer.feeder ?? null,
          capacity: transformer.capacity ?? null,
          capacityKva: transformer.capacityKva ?? null,
          brand: nextBrand,
          grounding: nextGrounding,
          location: transformer.location ?? null,
          rawCoordinates: transformer.rawCoordinates ?? null,
        };
        await api.updateTransformer(trafoId, writePayload);
        setTransformer((previous) =>
          previous ? { ...previous, brand: nextBrand, grounding: nextGrounding } : previous,
        );
        initialGroundingRef.current = nextGrounding;
        metadataSaved = true;
      }
    } catch (caught: unknown) {
      const message =
        caught instanceof Error ? caught.message : 'Metadata trafo tidak dapat disimpan.';
      const metadataError = `Metadata trafo gagal disimpan. Pengukuran belum disimpan. ${message}`;
      setError(metadataError);
      showNotif('Gagal Menyimpan', metadataError);
      setSaving(false);
      return;
    }

    try {
      await api.saveMeasurement(trafoId, payload);
    } catch (caught: unknown) {
      const message =
        caught instanceof Error ? caught.message : 'Data pengukuran tidak dapat disimpan.';
      if (metadataSaved) {
        const partialSaveMessage = `Penyimpanan sebagian berhasil: metadata trafo telah disimpan, tetapi data pengukuran belum berhasil disimpan. ${message} Silakan coba lagi untuk menyimpan pengukuran.`;
        setError(partialSaveMessage);
        showNotif('Penyimpanan Sebagian Berhasil', partialSaveMessage);
      } else {
        setError(message);
        showNotif('Gagal Menyimpan', message);
      }
      setSaving(false);
      return;
    }

    setSaving(false);
    showNotif(
      'Tersimpan',
      `Data pengukuran beban ${activeTab.toUpperCase()} berhasil disimpan ke database.`,
    );
    onSaved();
    onClose();
  };

  if (!trafoId) return null;

  const storedGrounding = initialGroundingRef.current;
  const showEmptyGroundingOption = storedGrounding === null || storedGrounding === '';
  const showCustomGroundingOption =
    typeof storedGrounding === 'string' &&
    storedGrounding !== '' &&
    storedGrounding !== 'Ada' &&
    storedGrounding !== 'Putus';

  return (
    <ModalOverlay>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="beban-modal-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl p-6 fade-in border border-gray-100 max-h-[92vh] overflow-y-auto"
      >
        {/* Header Modal */}
        <div className="flex justify-between items-start mb-4 border-b pb-3 gap-3">
          <div>
            <h3
              id="beban-modal-title"
              className="text-lg font-bold text-gray-800 flex items-center"
            >
              <i
                className="fa-solid fa-bolt text-yellow-500 mr-2"
                aria-hidden="true"
              ></i>
              Pengukuran Beban: {transformer?.name ?? ''} ({transformer?.brand || 'PLN'})
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Penyulang: {transformer?.feeder || '-'} | Kapasitas:{' '}
              {transformer?.capacity || '-'} | Koordinat: {transformer?.rawCoordinates || '-'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Tutup"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-2xl font-bold leading-none cursor-pointer"
          >
            &times;
          </button>
        </div>

        {loading ? (
          <div className="py-16 text-center text-gray-400" aria-live="polite">
            <i
              className="fa-solid fa-circle-notch fa-spin text-2xl text-[#00A2E9] mb-3 block"
              aria-hidden="true"
            ></i>
            Memuat data formulir pengukuran...
          </div>
        ) : !loaded && error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 space-y-3">
            <ModalErrorAlert message={error} className="border-0 bg-transparent px-0 py-0" />
            <button
              type="button"
              onClick={() => trafoId && loadData(trafoId)}
              className="px-3 py-1.5 border border-red-200 bg-white text-red-700 rounded-lg font-semibold hover:bg-red-100 transition-colors"
            >
              Coba lagi
            </button>
          </div>
        ) : (
          <>
            <ModalErrorAlert message={error} />

            {/* Banner Info Update Terbaru & Selector WBP / LWBP */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4 bg-blue-50/60 border border-blue-100 rounded-xl p-3">
              <div className="inline-flex bg-white p-1 rounded-xl border border-gray-200 shadow-sm w-fit">
                <button
                  type="button"
                  onClick={() => setActiveTab('wbp')}
                  aria-pressed={activeTab === 'wbp'}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center cursor-pointer ${
                    activeTab === 'wbp'
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'text-gray-600 hover:text-plnBlue'
                  }`}
                >
                  <i className="fa-solid fa-moon mr-1.5" aria-hidden="true"></i> WBP (Beban
                  Puncak)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('lwbp')}
                  aria-pressed={activeTab === 'lwbp'}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center cursor-pointer ${
                    activeTab === 'lwbp'
                      ? 'bg-plnBlue text-white shadow-sm'
                      : 'text-gray-600 hover:text-orange-600'
                  }`}
                >
                  <i className="fa-solid fa-sun mr-1.5" aria-hidden="true"></i> LWBP (Luar
                  Beban Puncak)
                </button>
              </div>
              <div className="text-xs text-gray-700 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center bg-white border border-blue-200 text-plnDark px-3 py-1.5 rounded-lg font-semibold shadow-sm">
                  <i
                    className="fa-regular fa-calendar-check text-plnBlue mr-1.5"
                    aria-hidden="true"
                  ></i>
                  Update Terbaru (<span className="font-bold">{activeTab.toUpperCase()}</span>):
                  <strong className="ml-1 text-plnDark">{lastUpdatedLabel}</strong>
                </span>
              </div>
            </div>

            {/* Ringkasan Perbandingan Incoming WBP vs LWBP */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
              <PeriodSummaryCard
                period="wbp"
                activePeriod={activeTab}
                analysis={wbpAnalysis}
                dateLabel={
                  wbpMeasurement?.measurementDate
                    ? (formatTanggalIndonesia(wbpMeasurement.measurementDate) ??
                      'Belum diupdate')
                    : 'Belum diupdate'
                }
                onSelect={setActiveTab}
              />
              <PeriodSummaryCard
                period="lwbp"
                activePeriod={activeTab}
                analysis={lwbpAnalysis}
                dateLabel={
                  lwbpMeasurement?.measurementDate
                    ? (formatTanggalIndonesia(lwbpMeasurement.measurementDate) ??
                      'Belum diupdate')
                    : 'Belum diupdate'
                }
                onSelect={setActiveTab}
              />
            </div>

            {/* 4 Card Ringkasan Metrik */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-100">
                <span className="text-[11px] text-gray-500 block font-semibold">
                  Tegangan Pangkal (R/S/T)
                </span>
                <span className="text-sm font-bold text-plnDark mt-0.5 block">
                  {activeVoltage.r} / {activeVoltage.s} / {activeVoltage.t} V
                </span>
                <span className={`text-[10px] mt-0.5 block ${groundingClass}`}>
                  {groundingText}
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-[11px] text-gray-500 block font-semibold">
                  Arus Netral Incoming (IN)
                </span>
                <span className="text-sm font-bold text-gray-800 mt-0.5 block">
                  {formatAngka(activeAnalysis.inVal)} A
                </span>
                <span className="text-[10px] text-gray-400 mt-0.5 block">
                  Arus Balik Netral
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-[11px] text-gray-500 block font-semibold">
                  % Pembebanan (Incoming)
                </span>
                <span className={`text-sm font-bold mt-0.5 block ${loadingClass}`}>
                  {formatPersen(activeAnalysis.loadingPercent)}% ({loadingLabel})
                </span>
                <span className="text-[10px] text-gray-400 mt-0.5 block">
                  Kapasitas Maks: {activeAnalysis.nominalA.toFixed(0)} A
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-[11px] text-gray-500 block font-semibold">
                  Ketidakseimbangan (Incoming)
                </span>
                <span className={`text-sm font-bold mt-0.5 block ${unbalanceClass}`}>
                  {formatPersen(activeAnalysis.unbalance)}% ({unbalanceLabel})
                </span>
                <span className="text-[10px] text-gray-400 mt-0.5 block">
                  Standar SPLN: &lt; 10%
                </span>
              </div>
            </div>

            {/* Visualisasi Bar Keseimbangan Fasa R vs S vs T */}
            <div className="bg-slate-50/80 p-4 rounded-xl border border-gray-200 mb-5">
              <h4 className="text-xs font-bold text-gray-700 mb-3 flex items-center">
                <i
                  className="fa-solid fa-chart-simple text-plnBlue mr-2"
                  aria-hidden="true"
                ></i>
                Keseimbangan Arus Antar Fasa (Incoming Trafo — {activeTab.toUpperCase()})
              </h4>
              <div className="space-y-2.5 text-xs font-semibold">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-red-600 flex items-center">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 mr-1.5 inline-block"></span>
                      Fasa R
                    </span>
                    <span className="font-mono text-gray-700">
                      {formatAngka(activeAnalysis.ir)} A
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-red-500 h-full rounded-full transition-all duration-500"
                      style={{ width: barPercent(activeAnalysis.ir) }}
                    ></div>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-amber-500 flex items-center">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 mr-1.5 inline-block"></span>
                      Fasa S
                    </span>
                    <span className="font-mono text-gray-700">
                      {formatAngka(activeAnalysis.is)} A
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-amber-400 h-full rounded-full transition-all duration-500"
                      style={{ width: barPercent(activeAnalysis.is) }}
                    ></div>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-blue-600 flex items-center">
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500 mr-1.5 inline-block"></span>
                      Fasa T
                    </span>
                    <span className="font-mono text-gray-700">
                      {formatAngka(activeAnalysis.it)} A
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-blue-500 h-full rounded-full transition-all duration-500"
                      style={{ width: barPercent(activeAnalysis.it) }}
                    ></div>
                  </div>
                </div>
              </div>

              {/* Rekomendasi Otomatis */}
              <div
                className={`mt-3.5 p-2.5 rounded-lg border text-[11px] flex items-start space-x-2 ${recommendation.boxClass}`}
              >
                <i
                  className="fa-solid fa-triangle-exclamation text-amber-500 text-sm mt-0.5"
                  aria-hidden="true"
                ></i>
                <span>{recommendation.message}</span>
              </div>
            </div>

            {/* Tabel Pengukuran Persis Format Kertas Formulir PLN */}
            <div className="overflow-x-auto rounded-xl border border-gray-200 mb-5">
              <table className="w-full text-xs text-left text-gray-600">
                <thead className="bg-gray-100 text-gray-700 font-bold uppercase text-[10px] text-center">
                  <tr>
                    <th rowSpan={2} className="px-3 py-2 border-r border-gray-200">
                      Uraian Pengukuran
                    </th>
                    <th
                      colSpan={4}
                      className="px-3 py-1 border-b border-r border-gray-200 bg-blue-50/70"
                    >
                      Beban Arus (Ampere)
                    </th>
                    <th rowSpan={2} className="px-3 py-2 border-r border-gray-200">
                      Kapasitas Fuse
                    </th>
                    <th rowSpan={2} className="px-3 py-2 text-left">
                      Keterangan
                    </th>
                  </tr>
                  <tr className="bg-gray-50">
                    <th className="px-2 py-1 border-r border-gray-200 text-red-600">R</th>
                    <th className="px-2 py-1 border-r border-gray-200 text-amber-600">S</th>
                    <th className="px-2 py-1 border-r border-gray-200 text-blue-600">T</th>
                    <th className="px-2 py-1 border-r border-gray-200 text-gray-700">N</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 text-center font-mono">
                  <tr className="bg-blue-50/50 font-bold">
                    <td className="px-3 py-2 text-left font-sans text-plnDark">
                      ★ INCOMING {activeTab.toUpperCase()} (TOTAL TRAFO)
                    </td>
                    <td className="px-2 py-2 text-red-600">
                      {formatAngka(activeAnalysis.ir)}
                    </td>
                    <td className="px-2 py-2 text-amber-600">
                      {formatAngka(activeAnalysis.is)}
                    </td>
                    <td className="px-2 py-2 text-blue-600">
                      {formatAngka(activeAnalysis.it)}
                    </td>
                    <td className="px-2 py-2 text-gray-800">
                      {formatAngka(activeAnalysis.inVal)}
                    </td>
                    <td className="px-3 py-2 text-gray-500 font-sans">Fuse Utama</td>
                    <td className="px-3 py-2 text-gray-700 font-sans text-left">
                      Pentanahan: {grounding || '-'}
                    </td>
                  </tr>

                  {activeBranches.map((branch, index) => (
                    <tr key={index} className="hover:bg-gray-50">
                      <td className="px-3 py-2 text-left font-sans text-gray-700 font-medium">
                        {branch.name?.trim() || '-'}
                      </td>
                      <td className="px-2 py-2 text-red-600 font-semibold">
                        {branch.r === null || branch.r === undefined ? '-' : branch.r}
                      </td>
                      <td className="px-2 py-2 text-amber-600 font-semibold">
                        {branch.s === null || branch.s === undefined ? '-' : branch.s}
                      </td>
                      <td className="px-2 py-2 text-blue-600 font-semibold">
                        {branch.t === null || branch.t === undefined ? '-' : branch.t}
                      </td>
                      <td className="px-2 py-2 text-gray-700">
                        {branch.n === null || branch.n === undefined ? '-' : branch.n}
                      </td>
                      <td className="px-3 py-2 text-gray-600 font-sans">
                        {branch.fuse?.trim() || '-'}
                      </td>
                      <td className="px-3 py-2 text-gray-500 font-sans text-left">
                        {branch.note?.trim() || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Form Update Input Lapangan Manual WBP & LWBP */}
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                <p className="font-bold text-gray-700 flex items-center">
                  <i
                    className="fa-solid fa-pen-to-square text-plnBlue mr-1.5"
                    aria-hidden="true"
                  ></i>{' '}
                  Input Manual Data Beban RST (WBP &amp; LWBP)
                </p>
                <span className="text-[10px] text-gray-500 bg-white px-2.5 py-1 rounded-full border border-gray-200">
                  <i
                    className="fa-solid fa-circle-info text-plnBlue mr-1"
                    aria-hidden="true"
                  ></i>{' '}
                  Hitungan Pincang &amp; Overload menggunakan data Incoming
                </span>
              </div>
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="input-periode-beban"
                      className="block text-[10px] font-semibold text-gray-600 mb-1"
                    >
                      Periode Pengukuran
                    </label>
                    <select
                      id="input-periode-beban"
                      value={activeTab}
                      onChange={(event) =>
                        setActiveTab(event.target.value === 'lwbp' ? 'lwbp' : 'wbp')
                      }
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white font-semibold text-gray-700 focus:ring-1 focus:ring-plnBlue outline-none"
                    >
                      <option value="wbp">WBP (Waktu Beban Puncak)</option>
                      <option value="lwbp">LWBP (Luar Waktu Beban Puncak)</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="input-tanggal-ukur"
                      className="block text-[10px] font-semibold text-gray-600 mb-1"
                    >
                      Tanggal Update (Tgl / Bln / Thn)
                    </label>
                    <input
                      type="date"
                      id="input-tanggal-ukur"
                      value={activeDraft.date}
                      onChange={(event) => updateActiveDraft('date', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white font-semibold text-gray-700 focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-grounding"
                      className="block text-[10px] font-semibold text-gray-600 mb-1"
                    >
                      Kondisi Pentanahan
                    </label>
                    <select
                      id="input-grounding"
                      value={grounding}
                      onChange={(event) => setGrounding(event.target.value)}
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white font-semibold text-gray-700 focus:ring-1 focus:ring-plnBlue outline-none"
                    >
                      {showEmptyGroundingOption && <option value="">Belum diisi</option>}
                      {showCustomGroundingOption && (
                        <option value={storedGrounding ?? ''}>{storedGrounding}</option>
                      )}
                      <option value="Ada">Ada (Tersambung Baik)</option>
                      <option value="Putus">Putus / Anomali</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2.5">
                  <div>
                    <label
                      htmlFor="input-ir"
                      className="block text-[10px] text-red-600 font-semibold mb-1"
                    >
                      Arus R (A)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-ir"
                      value={activeDraft.currentR}
                      onChange={(event) => updateActiveDraft('currentR', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-is"
                      className="block text-[10px] text-amber-600 font-semibold mb-1"
                    >
                      Arus S (A)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-is"
                      value={activeDraft.currentS}
                      onChange={(event) => updateActiveDraft('currentS', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-it"
                      className="block text-[10px] text-blue-600 font-semibold mb-1"
                    >
                      Arus T (A)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-it"
                      value={activeDraft.currentT}
                      onChange={(event) => updateActiveDraft('currentT', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-in"
                      className="block text-[10px] text-gray-600 font-semibold mb-1"
                    >
                      Arus N (A)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-in"
                      value={activeDraft.currentN}
                      onChange={(event) => updateActiveDraft('currentN', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-vr"
                      className="block text-[10px] text-gray-500 mb-1"
                    >
                      Teg. R-N (V)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-vr"
                      value={activeDraft.voltageR}
                      onChange={(event) => updateActiveDraft('voltageR', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-vs"
                      className="block text-[10px] text-gray-500 mb-1"
                    >
                      Teg. S-N (V)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-vs"
                      value={activeDraft.voltageS}
                      onChange={(event) => updateActiveDraft('voltageS', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="input-vt"
                      className="block text-[10px] text-gray-500 mb-1"
                    >
                      Teg. T-N (V)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      id="input-vt"
                      value={activeDraft.voltageT}
                      onChange={(event) => updateActiveDraft('voltageT', event.target.value)}
                      required
                      className="w-full p-2 border border-gray-200 rounded-lg bg-white focus:ring-1 focus:ring-plnBlue outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={saving || loading || !loaded}
                      className="w-full bg-plnBlue hover:bg-plnDark text-white font-bold py-2 px-2 rounded-lg shadow transition-all cursor-pointer disabled:opacity-50"
                    >
                      <i
                        className={`fa-solid ${
                          saving ? 'fa-circle-notch fa-spin' : 'fa-floppy-disk'
                        } mr-1`}
                        aria-hidden="true"
                      ></i>{' '}
                      {saving ? 'Menyimpan...' : 'Simpan'}
                    </button>
                  </div>
                </div>
              </form>
            </div>

            {/* Tombol Aksi Bawah */}
            <div className="flex justify-end pt-4 border-t mt-4">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all cursor-pointer"
              >
                Tutup Jendela
              </button>
            </div>
          </>
        )}
      </div>
    </ModalOverlay>
  );
};
