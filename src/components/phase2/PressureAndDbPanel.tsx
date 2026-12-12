import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Calculator, Eye, Gauge, Radio } from 'lucide-react';
import { Language } from '../../data/earAnatomy';
import {
  EVERYDAY_DB_PRESETS,
  ISO226_CONTOURS,
  ISO226_FREQS,
  SPEED_OF_SOUND,
  calcCanalFundamentalHz,
  calcDistanceDbDrop,
  calcIntensityFromDb,
  calcMultiSourceDb,
  calcPressureGain,
  calcWavelengthM,
} from '../../data/phase2Data';

interface PressureAndDbPanelProps {
  lang: Language;
  areaRatio: number;
  leverRatio: number;
  soundDb: number;
  frequencyHz: number;
  motionEnabled?: boolean;
  showPhysicsOverlay?: boolean;
  onTogglePhysicsOverlay?: () => void;
  onChangeAreaRatio: (val: number) => void;
  onChangeLeverRatio: (val: number) => void;
  onChangeSoundDb: (db: number) => void;
  onChangeFrequency: (hz: number) => void;
}

function formatSciIntensity(intensity: number): string {
  const exp = Math.floor(Math.log10(intensity));
  const mant = intensity / Math.pow(10, exp);
  return `${mant.toFixed(2)} × 10^${exp} W/m²`;
}

export const PressureAndDbPanel: React.FC<PressureAndDbPanelProps> = ({
  lang,
  areaRatio,
  leverRatio,
  soundDb,
  frequencyHz,
  motionEnabled = true,
  showPhysicsOverlay = true,
  onTogglePhysicsOverlay,
  onChangeAreaRatio,
  onChangeLeverRatio,
  onChangeSoundDb,
  onChangeFrequency,
}) => {
  const [subMode, setSubMode] = useState<'pressure' | 'decibel'>('pressure');
  const [nSources, setNSources] = useState<number>(2);
  const [distanceRatio, setDistanceRatio] = useState<number>(2);
  const [animT, setAnimT] = useState<number>(0);

  useEffect(() => {
    if (!motionEnabled || subMode !== 'pressure') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      setAnimT((prev) => (prev + dt * 3.4) % (Math.PI * 200));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [motionEnabled, subMode]);

  const pressure = useMemo(() => calcPressureGain(areaRatio, leverRatio), [areaRatio, leverRatio]);
  const oscPhase = motionEnabled ? Math.sin(animT) : 0;
  const gainNorm = Math.max(0, Math.min(1, (pressure.pressureGain - 1) / 28));
  const heatColor =
    gainNorm < 0.45
      ? '#38bdf8'
      : gainNorm < 0.8
      ? '#f59e0b'
      : '#ef4444';
  const dotCount = Math.max(1, Math.min(30, Math.round(areaRatio)));
  const intensity = useMemo(() => calcIntensityFromDb(soundDb), [soundDb]);
  const combinedDb = useMemo(() => calcMultiSourceDb(soundDb, nSources), [soundDb, nSources]);
  const distanceDropDb = useMemo(() => calcDistanceDbDrop(distanceRatio), [distanceRatio]);
  const distanceResultDb = soundDb + distanceDropDb;
  const wavelengthM = useMemo(() => calcWavelengthM(frequencyHz), [frequencyHz]);
  const canalResonanceHz = useMemo(() => calcCanalFundamentalHz(), []);

  const safetyBadge =
    soundDb >= 120
      ? { zh: '痛閾危險 (>120 dB)', en: 'Pain Threshold (>120 dB)', color: '#f87171' }
      : soundDb >= 85
      ? { zh: '長期暴露有 NIHL 風險 (>85 dB)', en: 'NIHL Risk (>85 dB)', color: '#fbbf24' }
      : { zh: '安全聽覺範圍 (<85 dB)', en: 'Safe Hearing Range (<85 dB)', color: '#2dd4bf' };

  const chartW = 420;
  const chartH = 220;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const freqToX = (hz: number) => {
    const t = (Math.log10(hz) - Math.log10(20)) / (Math.log10(16000) - Math.log10(20));
    return padL + Math.max(0, Math.min(1, t)) * plotW;
  };
  const dbToY = (db: number) => {
    const t = (Math.max(-10, Math.min(140, db)) + 10) / 150;
    return padT + (1 - t) * plotH;
  };

  const handleIsoChartClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * chartW;
    const py = ((e.clientY - rect.top) / rect.height) * chartH;
    const tx = Math.max(0, Math.min(1, (px - padL) / plotW));
    const ty = Math.max(0, Math.min(1, 1 - (py - padT) / plotH));
    const clickedHz = Math.round(Math.pow(10, Math.log10(20) + tx * (Math.log10(16000) - Math.log10(20))));
    const clampedHz = Math.max(100, Math.min(8000, clickedHz));
    const clickedDb = Math.round(Math.max(0, Math.min(130, -10 + ty * 150)));
    onChangeFrequency(clampedHz);
    onChangeSoundDb(clickedDb);
  };

  const pivotX = 220;
  const pivotY = 54;
  const ovalArmLen = 38;
  const drumArmLen = Math.max(36, Math.min(76, ovalArmLen * leverRatio));
  const incusTipX = pivotX + ovalArmLen;
  const ovalFaceX = incusTipX + 36;
  const ovalRy = Math.max(7, Math.min(24, 36 / Math.sqrt(Math.max(areaRatio, 1))));
  const footplateHalfH = Math.max(5.5, Math.min(13, ovalRy * 0.82));
  const leverDeg = -oscPhase * 3.2;
  const drumDx = oscPhase * 4.6;
  const stapesDx = oscPhase * 3.55;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Gauge size={16} color="#fbbf24" />
          <h2 style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
            {lang === 'zh' ? '② 中耳壓強放大（26×）與分貝曲線' : '2. Pressure Amplification (26×) & dB'}
          </h2>
        </div>
        <div
          style={{
            display: 'flex',
            background: 'rgba(15, 23, 42, 0.85)',
            borderRadius: '6px',
            padding: '2px',
            border: '1px solid rgba(148, 163, 184, 0.2)',
          }}
        >
          {(['pressure', 'decibel'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setSubMode(m)}
              style={{
                padding: '3px 9px',
                borderRadius: '4px',
                fontSize: '11px',
                cursor: 'pointer',
                border: 'none',
                fontWeight: subMode === m ? 600 : 400,
                color: subMode === m ? '#060a12' : '#cbd5e1',
                background: subMode === m ? '#fbbf24' : 'transparent',
              }}
            >
              {m === 'pressure'
                ? lang === 'zh'
                  ? '壓強放大 26×'
                  : '26× Pressure Gain'
                : lang === 'zh'
                ? '分貝 dB & 等響曲線'
                : 'dB & Equal-Loudness'}
            </button>
          ))}
        </div>
      </div>

      {subMode === 'pressure' ? (
        <>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              onClick={() => {
                onChangeAreaRatio(20);
                onChangeLeverRatio(1.3);
              }}
              style={{
                padding: '4px 8px',
                borderRadius: '5px',
                fontSize: '11px',
                cursor: 'pointer',
                color: Math.abs(areaRatio - 20) < 0.2 && Math.abs(leverRatio - 1.3) < 0.05 ? '#fef3c7' : '#cbd5e1',
                background:
                  Math.abs(areaRatio - 20) < 0.2 && Math.abs(leverRatio - 1.3) < 0.05
                    ? 'rgba(217, 119, 6, 0.35)'
                    : 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(251, 191, 36, 0.4)',
              }}
            >
              {lang === 'zh' ? 'HKDSE 物理預設 (20×1.3 = 26×)' : 'HKDSE Physics (20×1.3 = 26×)'}
            </button>
            <button
              onClick={() => {
                onChangeAreaRatio(17.2);
                onChangeLeverRatio(1.3);
              }}
              style={{
                padding: '4px 8px',
                borderRadius: '5px',
                fontSize: '11px',
                cursor: 'pointer',
                color: '#cbd5e1',
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(148, 163, 184, 0.25)',
              }}
            >
              {lang === 'zh' ? '生理實測 (55/3.2 ≈ 22.4×)' : 'Biometric (17.2×1.3 = 22.4×)'}
            </button>
            <button
              onClick={() => {
                onChangeAreaRatio(1);
                onChangeLeverRatio(1);
              }}
              style={{
                padding: '4px 8px',
                borderRadius: '5px',
                fontSize: '11px',
                cursor: 'pointer',
                color: '#fca5a5',
                background: 'rgba(127, 29, 29, 0.28)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
              }}
            >
              {lang === 'zh' ? '停用聽小骨 (1×)' : 'No Ossicles (1×)'}
            </button>
            {onTogglePhysicsOverlay && (
              <button
                onClick={onTogglePhysicsOverlay}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px',
                  borderRadius: '5px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  color: showPhysicsOverlay ? '#5eead4' : '#94a3b8',
                  background: showPhysicsOverlay ? 'rgba(13, 148, 136, 0.28)' : 'rgba(15, 23, 42, 0.65)',
                  border: `1px solid ${showPhysicsOverlay ? 'rgba(45, 212, 191, 0.5)' : 'rgba(148, 163, 184, 0.2)'}`,
                }}
              >
                <Eye size={11} />
                <span>{lang === 'zh' ? '3D 槓桿與力箭頭' : '3D Lever & Forces'}</span>
              </button>
            )}
          </div>

          <div
            style={{
              borderRadius: '8px',
              background: '#070d18',
              border: '1px solid rgba(56, 189, 248, 0.22)',
              padding: '8px',
            }}
          >
            <svg
              viewBox="0 0 420 202"
              role="img"
              aria-label={
                lang === 'zh'
                  ? `中耳聽小骨槓桿與面積比示意圖：面積比 ${areaRatio.toFixed(1)} 倍，槓桿比 ${leverRatio.toFixed(2)} 倍，壓強總放大 ${pressure.pressureGain.toFixed(1)} 倍`
                  : `Middle ear lever and area ratio diagram: ${areaRatio.toFixed(1)}x area ratio, ${leverRatio.toFixed(2)}x lever ratio, total pressure gain ${pressure.pressureGain.toFixed(1)}x`
              }
              style={{ width: '100%', height: 'auto', display: 'block' }}
            >
              <title>
                {lang === 'zh' ? '中耳槓桿力矩與鼓膜卵圓窗面積壓強放大圖' : 'Middle Ear Lever Moment & Area Amplification Diagram'}
              </title>
              <defs>
                <linearGradient id="boneRoofGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#475569" stopOpacity="0.18" />
                </linearGradient>
                <linearGradient id="ossicleBoneGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#f3ead8" />
                  <stop offset="55%" stopColor="#dfd1b7" />
                  <stop offset="100%" stopColor="#b9a482" />
                </linearGradient>
                <radialGradient id="drumMemGrad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.52" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.18" />
                </radialGradient>
                <linearGradient id="vestibuleFluidGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#0e7490" stopOpacity="0.06" />
                </linearGradient>
              </defs>

              {/* Trabecular Temporal Bone Roof + Suspensory Ligament */}
              <path
                d="M 136 18 L 304 18 L 292 38 C 260 34, 180 34, 148 38 Z"
                fill="url(#boneRoofGrad)"
                stroke="#64748b"
                strokeWidth="1"
              />
              {[158, 178, 198, 222, 244, 266, 282].map((bx, idx) => (
                <circle key={idx} cx={bx} cy={idx % 2 === 0 ? 27 : 29} r="2" fill="#cbd5e1" fillOpacity="0.24" />
              ))}
              <text x={pivotX} y="13.5" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="600">
                {lang === 'zh' ? '顳骨頂壁（Temporal Bone）' : 'Temporal Bone'}
              </text>

              {/* Cochlear Vestibule Fluid Chamber on Right */}
              <path
                d={`M ${ovalFaceX + 3} 84 L 408 84 A 18 18 0 0 1 408 152 L ${ovalFaceX + 3} 152 Z`}
                fill="url(#vestibuleFluidGrad)"
                stroke="rgba(45, 212, 191, 0.25)"
                strokeWidth="1"
              />

              <line x1={pivotX} y1="36" x2={pivotX} y2={pivotY} stroke="#94a3b8" strokeWidth="2.2" strokeDasharray="2 1.5" />
              <circle cx={pivotX} cy={pivotY} r="5" fill="#fbbf24" stroke="#060a12" strokeWidth="1.5" />
              <text x={pivotX + 11} y="51" fill="#fde68a" fontSize="9.5" fontWeight="600">
                {lang === 'zh' ? '樞軸' : 'pivot'}
              </text>

              {/* Lever Moment Arms Aligned to Force Application Joints */}
              <line x1={pivotX - drumArmLen} y1="70" x2={pivotX - 5} y2="70" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="3 2" />
              <line x1={pivotX - drumArmLen} y1="70" x2={pivotX - drumArmLen} y2="134" stroke="#38bdf8" strokeWidth="1" strokeDasharray="2 2.5" strokeOpacity="0.35" />
              <text x={pivotX - drumArmLen - 6} y="73" textAnchor="end" fill="#7dd3fc" fontSize="10" fontWeight="600">
                d_drum = {leverRatio.toFixed(1)} d_oval
              </text>

              <line x1={pivotX + 5} y1="70" x2={incusTipX} y2="70" stroke="#2dd4bf" strokeWidth="1.5" strokeDasharray="3 2" />
              <line x1={incusTipX} y1="70" x2={incusTipX} y2="113" stroke="#2dd4bf" strokeWidth="1" strokeDasharray="2 2.5" strokeOpacity="0.35" />
              <text x={incusTipX + 6} y="73" textAnchor="start" fill="#5eead4" fontSize="10" fontWeight="600">
                d_oval
              </text>

              {/* Anatomically Contoured Malleus -> Incus Lever Chain */}
              <g transform={`rotate(${leverDeg.toFixed(2)} ${pivotX} ${pivotY})`}>
                {/* Malleus Head + Manubrium attached down to Eardrum */}
                <path
                  d={`M ${pivotX - drumArmLen} 140 C ${pivotX - drumArmLen * 0.65} 120, ${pivotX - drumArmLen * 0.42} 84, ${pivotX - drumArmLen * 0.24} 54 C ${pivotX - drumArmLen * 0.24 - 7} 43, ${pivotX - drumArmLen * 0.1} 42, ${pivotX} 48 L ${pivotX} 62 C ${pivotX - drumArmLen * 0.18} 66, ${pivotX - drumArmLen * 0.45} 116, ${pivotX - drumArmLen} 140 Z`}
                  fill="url(#ossicleBoneGrad)"
                  stroke="#928067"
                  strokeWidth="1"
                />
                {/* Incus Body + Long Process */}
                <path
                  d={`M ${pivotX - 2} 48 C ${pivotX + 8} 44, ${pivotX + 18} 56, ${pivotX + ovalArmLen * 0.72} 102 L ${incusTipX + 2} 117 L ${incusTipX - 4} 120 C ${pivotX + ovalArmLen * 0.45} 86, ${pivotX - 2} 68, ${pivotX - 2} 60 Z`}
                  fill="url(#ossicleBoneGrad)"
                  stroke="#928067"
                  strokeWidth="1"
                />
                <circle cx={pivotX - drumArmLen} cy="140" r="3.8" fill="#38bdf8" stroke="#060a12" strokeWidth="1" />
                <circle cx={incusTipX} cy="118" r="3.6" fill={heatColor} stroke="#060a12" strokeWidth="1" />
              </g>

              {/* Closed Stirrup Stapes + Solid Flat Footplate Sealed to Oval Window */}
              <g transform={`translate(${stapesDx.toFixed(2)}, 0)`}>
                <path
                  d={`M ${incusTipX + 3} 116.5 Q ${incusTipX + 19} ${118 - footplateHalfH - 2.5} ${ovalFaceX - 1.5} ${118 - footplateHalfH} L ${ovalFaceX - 1.5} ${118 + footplateHalfH} Q ${incusTipX + 19} ${118 + footplateHalfH + 2.5} ${incusTipX + 3} 119.5 Z`}
                  fill="rgba(243, 234, 216, 0.12)"
                />
                <path
                  d={`M ${incusTipX + 3} 116.5 Q ${incusTipX + 19} ${118 - footplateHalfH - 2.5} ${ovalFaceX - 1.5} ${118 - footplateHalfH} M ${incusTipX + 3} 119.5 Q ${incusTipX + 19} ${118 + footplateHalfH + 2.5} ${ovalFaceX - 1.5} ${118 + footplateHalfH}`}
                  fill="none"
                  stroke="#ebe0cc"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <ellipse cx={incusTipX + 2} cy="118" rx="3" ry="3.6" fill="url(#ossicleBoneGrad)" stroke="#928067" strokeWidth="0.9" />
                <rect
                  x={ovalFaceX - 3.2}
                  y={118 - footplateHalfH - 0.8}
                  width="3.8"
                  height={footplateHalfH * 2 + 1.6}
                  rx="1.6"
                  fill="url(#ossicleBoneGrad)"
                  stroke="#928067"
                  strokeWidth="0.9"
                />
                <ellipse
                  cx={ovalFaceX + 3.5}
                  cy="118"
                  rx="5.5"
                  ry={ovalRy}
                  fill={`${heatColor}66`}
                  stroke={heatColor}
                  strokeWidth="2.2"
                />
                <line x1={ovalFaceX + 12} y1="118" x2={ovalFaceX + 58} y2="118" stroke={heatColor} strokeWidth="2.8" />
                <polygon
                  points={`${ovalFaceX + 64},118 ${ovalFaceX + 55},113 ${ovalFaceX + 55},123`}
                  fill={heatColor}
                />
              </g>

              {/* Eardrum Membrane + Applied Force F_drum */}
              <ellipse
                cx={pivotX - drumArmLen - 14 + drumDx}
                cy="140"
                rx="10.5"
                ry={Math.max(16, Math.min(42, 16 + areaRatio * 1.05))}
                fill="url(#drumMemGrad)"
                stroke="#38bdf8"
                strokeWidth="2"
              />
              <g transform={`translate(${drumDx.toFixed(1)}, 0)`}>
                <line x1={pivotX - drumArmLen - 58} y1="140" x2={pivotX - drumArmLen - 14} y2="140" stroke="#38bdf8" strokeWidth="2.5" />
                <polygon
                  points={`${pivotX - drumArmLen - 10},140 ${pivotX - drumArmLen - 18},135 ${pivotX - drumArmLen - 18},145`}
                  fill="#38bdf8"
                />
              </g>
              <text x={pivotX - drumArmLen - 38} y="128" textAnchor="middle" fill="#bae6fd" fontSize="9.5">
                F_drum
              </text>

              {/* Concise Bilingual Anatomical Labels */}
              <text x={pivotX - drumArmLen * 0.56 - 10} y="96" textAnchor="end" fill="#e2e8f0" fontSize="9" fontWeight="600">
                {lang === 'zh' ? '錘骨' : 'Malleus'}
              </text>
              <text x={pivotX + ovalArmLen * 0.55 + 8} y="92" textAnchor="start" fill="#e2e8f0" fontSize="9" fontWeight="600">
                {lang === 'zh' ? '砧骨' : 'Incus'}
              </text>
              <text
                x={(incusTipX + ovalFaceX) / 2}
                y={118 + Math.max(footplateHalfH, 8) + 12}
                textAnchor="middle"
                fill="#f3ead8"
                fontSize="9"
                fontWeight="600"
              >
                {lang === 'zh' ? '鐙骨' : 'Stapes'}
              </text>

              <text x={pivotX - drumArmLen - 16} y="194" textAnchor="middle" fill="#7dd3fc" fontSize="10" fontWeight="600">
                A_drum ({areaRatio.toFixed(1)}×) · 1P
              </text>
              <text x={ovalFaceX + 16} y="162" textAnchor="middle" fill={heatColor} fontSize="10" fontWeight="700">
                A_oval · {pressure.pressureGain.toFixed(1)}P
              </text>
              <text x={ovalFaceX + 12} y="102" textAnchor="start" fill="#fde68a" fontSize="9.5" fontWeight="600">
                F_oval = {pressure.forceRatio.toFixed(2)} F_drum
              </text>
            </svg>
          </div>

          {/* 20-Dot Area Packing Comparison + Air-to-Fluid Impedance Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: '8px' }}>
            <div
              style={{
                borderRadius: '8px',
                background: '#070d18',
                border: '1px solid rgba(45, 212, 191, 0.25)',
                padding: '7px',
              }}
            >
              <div style={{ fontSize: '10px', fontWeight: 700, color: '#5eead4', marginBottom: '2px' }}>
                {lang === 'zh' ? `面積直觀：1 鼓膜 = ${dotCount} 卵圓窗` : `Area Ratio: 1 Drum = ${dotCount} Oval`}
              </div>
              <svg viewBox="0 0 130 92" style={{ width: '100%', height: 'auto', display: 'block' }}>
                <circle cx="48" cy="46" r="36" fill="rgba(56, 189, 248, 0.14)" stroke="#38bdf8" strokeWidth="1.4" />
                {Array.from({ length: dotCount }).map((_, idx) => {
                  const rDot = Math.max(3.6, Math.min(26, 22 / Math.sqrt(dotCount)));
                  if (dotCount === 1) {
                    return <circle key={idx} cx="48" cy="46" r="28" fill="#38bdf8" opacity="0.72" />;
                  }
                  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
                  const dist = Math.sqrt((idx + 0.5) / dotCount) * 28.5;
                  const ang = idx * goldenAngle;
                  return (
                    <circle
                      key={idx}
                      cx={48 + Math.cos(ang) * dist}
                      cy={46 + Math.sin(ang) * dist}
                      r={rDot * 0.85}
                      fill={heatColor}
                      opacity="0.92"
                    />
                  );
                })}
                <text x="108" y="34" textAnchor="middle" fill="#cbd5e1" fontSize="9">
                  {lang === 'zh' ? '1× 卵圓窗' : '1× Oval'}
                </text>
                <circle cx="108" cy="52" r={Math.max(4.5, Math.min(18, 22 / Math.sqrt(dotCount)))} fill={heatColor} />
              </svg>
            </div>

            <div
              style={{
                borderRadius: '8px',
                background: '#070d18',
                border: '1px solid rgba(251, 191, 36, 0.25)',
                padding: '7px',
              }}
            >
              <div style={{ fontSize: '10px', fontWeight: 700, color: '#fde68a', marginBottom: '2px' }}>
                {lang === 'zh' ? '空氣 → 耳蝸液體介面（聲阻抗）' : 'Air → Fluid Impedance Match'}
              </div>
              <svg viewBox="0 0 180 92" style={{ width: '100%', height: 'auto', display: 'block' }}>
                <rect x="88" y="4" width="88" height="38" rx="4" fill="rgba(14, 116, 144, 0.28)" stroke="rgba(45,212,191,0.35)" />
                <text x="8" y="14" fill="#fca5a5" fontSize="8.5" fontWeight="600">
                  {lang === 'zh' ? '1× 無放大：多反射' : '1× Unmatched: Reflected'}
                </text>
                <path
                  d={`M 10 28 Q 29 ${28 + oscPhase * 7} 48 28 T 86 28`}
                  fill="none"
                  stroke="#f87171"
                  strokeWidth="1.6"
                  strokeDasharray="3 2"
                />
                <path
                  d={`M 90 28 Q 110 ${28 + oscPhase * 1.4} 130 28 T 170 28`}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="1.2"
                />

                <rect x="88" y="48" width="88" height="40" rx="4" fill="rgba(14, 116, 144, 0.35)" stroke="#2dd4bf" />
                <text x="8" y="58" fill="#5eead4" fontSize="8.5" fontWeight="700">
                  {lang === 'zh' ? `${pressure.pressureGain.toFixed(0)}× 放大：強透射` : `${pressure.pressureGain.toFixed(0)}× Matched`}
                </text>
                <path
                  d={`M 10 72 Q 29 ${72 + oscPhase * 5.5} 48 72 T 86 72`}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.8"
                />
                <path
                  d={`M 90 72 Q 110 ${72 + oscPhase * 10 * gainNorm + oscPhase * 2} 130 72 T 170 72`}
                  fill="none"
                  stroke={heatColor}
                  strokeWidth="2.4"
                />
              </svg>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '11.5px', color: '#cbd5e1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>
                  {lang === 'zh' ? '機制 1 · 面積比 (A_drum / A_oval)' : 'Mechanism 1 · Area Ratio (A_drum / A_oval)'}
                </span>
                <span className="mono" style={{ color: '#38bdf8', fontWeight: 600 }}>
                  {areaRatio.toFixed(1)}× (A_oval = {(1 / areaRatio).toFixed(3)} A_drum)
                </span>
              </div>
              <input
                type="range"
                className="med-slider"
                min={1}
                max={30}
                step={0.5}
                value={areaRatio}
                aria-label={lang === 'zh' ? '鼓膜與卵圓窗面積比' : 'Eardrum to Oval Window Area Ratio'}
                aria-valuetext={`${areaRatio.toFixed(1)}×`}
                onChange={(e) => onChangeAreaRatio(parseFloat(e.target.value))}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: '#cbd5e1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>
                  {lang === 'zh' ? '機制 2 · 聽小骨槓桿力臂比 (d_drum / d_oval)' : 'Mechanism 2 · Lever Ratio (d_drum / d_oval)'}
                </span>
                <span className="mono" style={{ color: '#fbbf24', fontWeight: 600 }}>
                  {leverRatio.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                className="med-slider"
                min={0.6}
                max={2.0}
                step={0.05}
                value={leverRatio}
                aria-label={lang === 'zh' ? '聽小骨槓桿力臂比' : 'Ossicular Lever Ratio'}
                aria-valuetext={`${leverRatio.toFixed(2)}×`}
                onChange={(e) => onChangeLeverRatio(parseFloat(e.target.value))}
              />
            </label>
          </div>

          <div
            className="mono"
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'rgba(15, 23, 42, 0.72)',
              border: '1px solid rgba(251, 191, 36, 0.35)',
              fontSize: '11.5px',
              lineHeight: 1.65,
              color: '#e2e8f0',
            }}
          >
            <div style={{ color: '#7dd3fc' }}>
              1) P = F / A ⇒ A_oval = {(1 / areaRatio).toFixed(3)} A_drum
            </div>
            <div style={{ color: '#fde68a' }}>
              2) Take moment about pivot: F_drum · d_drum = F_oval · d_oval ⇒ F_oval = {leverRatio.toFixed(2)} F_drum
            </div>
            <div
              style={{
                marginTop: '6px',
                padding: '6px 8px',
                borderRadius: '6px',
                background: 'rgba(251, 191, 36, 0.14)',
                border: '1px solid rgba(251, 191, 36, 0.5)',
                color: '#fef08a',
                fontWeight: 700,
                fontSize: '12.5px',
              }}
            >
              P_oval = F_oval / A_oval = {pressure.pressureGain.toFixed(1)} P_drum (+{pressure.dbGain.toFixed(1)} dB)
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Everyday Sound Level Presets + SIL Log10 Calculator + Distance Square-Inverse Law */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 600 }}>
                <Calculator size={14} color="#38bdf8" />
                {lang === 'zh' ? '聲強級 SIL (I₀ = 10⁻¹² W m⁻²)' : 'Sound Intensity Level SIL (I₀ = 10⁻¹² W m⁻²)'}
              </span>
              <span className="mono" style={{ fontSize: '10.5px', color: safetyBadge.color }}>
                {safetyBadge[lang]}
              </span>
            </div>

            {/* Everyday Sound Source Presets */}
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {EVERYDAY_DB_PRESETS.map((p) => {
                const active = Math.abs(soundDb - p.db) <= 1;
                const warnCol = p.db >= 120 ? '#f87171' : p.db >= 85 ? '#fbbf24' : '#38bdf8';
                return (
                  <button
                    key={p.id}
                    onClick={() => onChangeSoundDb(p.db)}
                    style={{
                      padding: '2.5px 6.5px',
                      borderRadius: '4px',
                      fontSize: '10.5px',
                      cursor: 'pointer',
                      color: active ? '#060a12' : '#cbd5e1',
                      fontWeight: active ? 700 : 400,
                      background: active ? warnCol : 'rgba(7, 12, 22, 0.72)',
                      border: `1px solid ${warnCol}55`,
                    }}
                  >
                    {p[lang]} dB
                  </button>
                );
              })}
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: '#cbd5e1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{lang === 'zh' ? '聲強級 L₁ (SIL)' : 'Level L₁ (SIL)'}</span>
                <span className="mono" style={{ color: '#38bdf8', fontWeight: 700 }}>
                  {soundDb} dB → I = {formatSciIntensity(intensity)}
                </span>
              </div>
              <input
                type="range"
                className="med-slider"
                min={0}
                max={130}
                step={1}
                value={soundDb}
                aria-label={lang === 'zh' ? '聲強級滑桿' : 'Sound Intensity Level Slider'}
                aria-valuetext={`${soundDb} dB`}
                onChange={(e) => onChangeSoundDb(parseInt(e.target.value, 10))}
              />
            </label>
            <div style={{ fontSize: '10.5px', color: '#94a3b8', lineHeight: 1.45 }}>
              {lang === 'zh'
                ? '註：瀏覽器純音試聽為保護聽力已作安全動態壓縮，耳機實際輸出遠低於所示數值（亦區別於聽力圖 dB HL 基準）。'
                : 'Note: Browser pure-tone playback is safety-compressed to protect hearing and does not emit true physical dB SPL (which also differs from clinical dB HL).'}
            </div>

            {/* N Identical Sources vs Inverse-Square Distance Comparison */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', color: '#cbd5e1' }}>
                {lang === 'zh' ? 'N 個相同聲源疊加：' : 'N Identical Sources:'}
              </span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {[1, 2, 4, 10].map((n) => (
                  <button
                    key={n}
                    onClick={() => setNSources(n)}
                    className="mono"
                    style={{
                      padding: '2px 7px',
                      borderRadius: '4px',
                      fontSize: '10.5px',
                      cursor: 'pointer',
                      color: nSources === n ? '#060a12' : '#cbd5e1',
                      background: nSources === n ? '#2dd4bf' : 'rgba(15, 23, 42, 0.8)',
                      border: '1px solid rgba(45, 212, 191, 0.35)',
                    }}
                  >
                    N={n}
                  </button>
                ))}
              </div>
            </div>
            <div className="mono" style={{ fontSize: '10.8px', color: '#5eead4' }}>
              L_total = {soundDb} + 10·log₁₀({nSources}) = <strong>{combinedDb.toFixed(2)} dB</strong>
              {nSources === 2 && (lang === 'zh' ? '（加倍僅 +3.01 dB）' : ' (+3.01 dB only)')}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap', paddingTop: '4px', borderTop: '1px solid rgba(148,163,184,0.14)' }}>
              <span style={{ fontSize: '11px', color: '#cbd5e1' }}>
                {lang === 'zh' ? '點聲源距離倍數 (I ∝ 1/r²)：' : 'Distance Ratio (I ∝ 1/r²):'}
              </span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {[1, 2, 4, 10].map((r) => (
                  <button
                    key={r}
                    onClick={() => setDistanceRatio(r)}
                    className="mono"
                    style={{
                      padding: '2px 7px',
                      borderRadius: '4px',
                      fontSize: '10.5px',
                      cursor: 'pointer',
                      color: distanceRatio === r ? '#060a12' : '#cbd5e1',
                      background: distanceRatio === r ? '#fbbf24' : 'rgba(15, 23, 42, 0.8)',
                      border: '1px solid rgba(251, 191, 36, 0.35)',
                    }}
                  >
                    {r}× r₀
                  </button>
                ))}
              </div>
            </div>
            <div className="mono" style={{ fontSize: '10.8px', color: '#fde68a' }}>
              ΔL = 10·log₁₀(1/{distanceRatio}²) = {distanceDropDb.toFixed(2)} dB →{' '}
              <strong>{distanceResultDb.toFixed(1)} dB</strong>
              {distanceRatio === 2 && (lang === 'zh' ? '（距離加倍約跌 6 dB）' : ' (~ -6 dB at 2× dist)')}
            </div>
          </div>

          {/* Wave & Ear Canal Standing Wave Resonance Link */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'rgba(14, 116, 144, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 600, color: '#7dd3fc' }}>
              <Radio size={13} />
              <span>{lang === 'zh' ? '波動連結：聲速、波長與外耳道駐波共振' : 'Wave Link: Speed, Wavelength & Canal Resonance'}</span>
            </div>
            <div className="mono" style={{ fontSize: '10.8px', color: '#cbd5e1', lineHeight: 1.55 }}>
              v ≈ {SPEED_OF_SOUND} m s⁻¹ · λ = v/f = <strong>{wavelengthM.toFixed(3)} m</strong> · f₁ = v/(4L) ≈{' '}
              <strong>{canalResonanceHz.toFixed(0)} Hz</strong> (L ≈ 0.025 m)
            </div>
          </div>

          {/* Approximate ISO 226 Equal-Loudness Curve Chart */}
          <div
            style={{
              padding: '8px',
              borderRadius: '8px',
              background: '#070d18',
              border: '1px solid rgba(56, 189, 248, 0.22)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2px', gap: '4px', flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 600, color: '#e2e8f0' }}>
                <Activity size={13} color="#2dd4bf" />
                {lang === 'zh' ? 'ISO 226 等響曲線（dB SPL 近似示意）' : 'ISO 226 Equal-Loudness Contours (dB SPL Approx.)'}
              </span>
              <span className="mono" style={{ fontSize: '10.5px', color: '#5eead4' }}>
                {frequencyHz} Hz · {soundDb} dB (SIL/SPL)
              </span>
            </div>
            <div style={{ fontSize: '10.5px', color: '#94a3b8', marginBottom: '4px' }}>
              {lang === 'zh'
                ? '響度（phon）≠ 聲強級（dB SPL）：等響線於 ~3–4 kHz 聽閾最低；臨床聽力圖則用 dB HL 標度。'
                : 'Loudness (phon) ≠ physical dB SPL: equal-loudness thresholds dip around 3–4 kHz (distinct from clinical dB HL).'}
            </div>

            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              role="img"
              aria-label={
                lang === 'zh'
                  ? '近似 ISO 226 等響曲線圖表，橫軸為頻率 20 至 16000 赫茲，縱軸為聲強級分貝，顯示 3 至 4 kHz 最敏感區域'
                  : 'Approximate ISO 226 equal-loudness contour chart plotting dB SPL against logarithmic frequency'
              }
              onClick={handleIsoChartClick}
              style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
            >
              <title>{lang === 'zh' ? '近似 ISO 226 等響曲線圖（點擊調整頻率與分貝）' : 'Approximate ISO 226 Contours'}</title>
              <rect
                x={freqToX(2500)}
                y={padT}
                width={freqToX(4500) - freqToX(2500)}
                height={plotH}
                fill="rgba(45, 212, 191, 0.12)"
              />
              <text x={freqToX(3400)} y={padT + 11} textAnchor="middle" fill="#5eead4" fontSize="8.5">
                ~3–4 kHz
              </text>

              {[0, 20, 40, 60, 80, 100, 120].map((d) => (
                <g key={d}>
                  <line x1={padL} y1={dbToY(d)} x2={chartW - padR} y2={dbToY(d)} stroke="rgba(148,163,184,0.12)" />
                  <text x={padL - 4} y={dbToY(d) + 3} textAnchor="end" fill="#64748b" fontSize="8.5">
                    {d}
                  </text>
                </g>
              ))}

              {[50, 100, 500, 1000, 4000, 10000].map((f) => (
                <g key={f}>
                  <line x1={freqToX(f)} y1={padT} x2={freqToX(f)} y2={chartH - padB} stroke="rgba(148,163,184,0.12)" />
                  <text x={freqToX(f)} y={chartH - 10} textAnchor="middle" fill="#64748b" fontSize="8.5">
                    {f >= 1000 ? `${f / 1000}k` : f}
                  </text>
                </g>
              ))}

              {ISO226_CONTOURS.map((curve) => {
                const pts = ISO226_FREQS.map((f, i) => `${freqToX(f).toFixed(1)},${dbToY(curve.dbValues[i]).toFixed(1)}`).join(' ');
                return (
                  <g key={curve.phon}>
                    <polyline
                      points={pts}
                      fill="none"
                      stroke={curve.color}
                      strokeWidth={curve.phon === 0 ? 1.4 : 1.7}
                      strokeDasharray={curve.phon === 0 ? '4 3' : undefined}
                      opacity={0.85}
                    />
                    <text
                      x={freqToX(1000) + 4}
                      y={dbToY(curve.dbValues[6]) - 3}
                      fill={curve.color}
                      fontSize="8"
                    >
                      {curve.phon}p
                    </text>
                  </g>
                );
              })}

              <circle
                cx={freqToX(frequencyHz)}
                cy={dbToY(soundDb)}
                r="5.5"
                fill="#fbbf24"
                stroke="#060a12"
                strokeWidth="1.5"
              />
            </svg>
          </div>
        </>
      )}
    </div>
  );
};
