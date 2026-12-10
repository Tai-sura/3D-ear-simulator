import React, { useEffect, useState } from 'react';
import { Eye, Microscope, Volume2, VolumeX, Waves } from 'lucide-react';
import { Language } from '../../data/earAnatomy';
import {
  EVERYDAY_COCHLEA_SOUNDS,
  PathologyId,
  calcWavelengthM,
  freqToBasilarNorm,
} from '../../data/phase2Data';

interface CochleaPitchPanelProps {
  lang: Language;
  frequencyHz: number;
  secondFrequencyHz: number | null;
  pathology: PathologyId;
  motionEnabled: boolean;
  audioEnabled: boolean;
  crystalCochlea?: boolean;
  microView?: 'ear' | 'corti';
  onToggleCrystalCochlea?: () => void;
  onToggleMicroView?: () => void;
  onChangeFrequency: (hz: number) => void;
  onChangeSecondFrequency: (hz: number | null) => void;
  onToggleAudio: () => void;
}

const HAIR_CELL_COUNT = 16;

function bekesyEnvelope(u: number, peak: number): number {
  const d = u - peak;
  return d <= 0 ? Math.exp(-Math.pow(d / 0.22, 2)) : Math.exp(-Math.pow(d / 0.055, 2));
}

export const CochleaPitchPanel: React.FC<CochleaPitchPanelProps> = ({
  lang,
  frequencyHz,
  secondFrequencyHz,
  pathology,
  motionEnabled,
  audioEnabled,
  crystalCochlea = true,
  microView = 'ear',
  onToggleCrystalCochlea,
  onToggleMicroView,
  onChangeFrequency,
  onChangeSecondFrequency,
  onToggleAudio,
}) => {
  const [animT, setAnimT] = useState(0);

  useEffect(() => {
    if (!motionEnabled) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      setAnimT((prev) => (prev + dt * 2.2) % 100);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [motionEnabled]);

  const peak1 = freqToBasilarNorm(frequencyHz);
  const peak2 = secondFrequencyHz !== null ? freqToBasilarNorm(secondFrequencyHz) : null;
  const isNihl = pathology === 'nihl';

  const xBase = 58;
  const xApex = 374;
  const spanX = xApex - xBase;
  const membraneY = 104;

  const ovalOut = motionEnabled ? Math.sin(animT * 2.2) * 4.5 : 0;
  const roundOut = -ovalOut;

  const memPoints: string[] = [];
  const memPoints2: string[] = [];
  const envUpperPts: string[] = [];
  const envLowerPts: string[] = [];
  for (let i = 0; i <= 64; i++) {
    const u = i / 64;
    const px = xBase + u * spanX;
    const basalDamaged = isNihl && u < 0.34;
    const ampScale = basalDamaged ? 0.14 : pathology === 'conductiveLoss' ? 0.25 : 1.0;
    const env1 = bekesyEnvelope(u, peak1);
    const w1 = env1 * Math.sin(u * 26 - animT * 3.0) * 12.5 * ampScale;
    const env2 = peak2 !== null ? bekesyEnvelope(u, peak2) : 0;
    const w2 = peak2 !== null ? env2 * Math.sin(u * 14 - animT * 2.1) * 10.5 * ampScale : 0;
    const disp = motionEnabled ? w1 : env1 * 7.5 * ampScale;
    memPoints.push(`${px.toFixed(1)},${(membraneY + disp).toFixed(1)}`);
    if (peak2 !== null) {
      const disp2 = motionEnabled ? w2 : env2 * 6.5 * ampScale;
      memPoints2.push(`${px.toFixed(1)},${(membraneY + disp2).toFixed(1)}`);
    }
    const maxEnvAmp = Math.max(env1 * 12.5, env2 * 10.5) * ampScale;
    envUpperPts.push(`${px.toFixed(1)},${(membraneY - maxEnvAmp).toFixed(1)}`);
    envLowerPts.unshift(`${px.toFixed(1)},${(membraneY + maxEnvAmp).toFixed(1)}`);
  }

  const peakX1 = xBase + peak1 * spanX;
  const freqSliderT = (Math.log10(frequencyHz) - Math.log10(100)) / (Math.log10(8000) - Math.log10(100));
  const freq2SliderT =
    secondFrequencyHz !== null
      ? (Math.log10(secondFrequencyHz) - Math.log10(100)) / (Math.log10(8000) - Math.log10(100))
      : 0.25;
  const magDamaged = isNihl && frequencyHz >= 2500;
  const magOsc = motionEnabled && !magDamaged ? Math.sin(animT * 3.2) : 0;
  const magSparkOn = motionEnabled && !magDamaged && Math.abs(magOsc) > 0.35;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Waves size={16} color="#2dd4bf" />
          <h2 style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
            {lang === 'zh' ? '③ 耳蝸頻率分辨機制（展開圖 ＋ 3D 聯動）' : '3. Cochlea Frequency Discrimination'}
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          {onToggleMicroView && (
            <button
              onClick={onToggleMicroView}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: microView === 'corti' ? 700 : 500,
                cursor: 'pointer',
                color: microView === 'corti' ? '#060a12' : '#5eead4',
                background: microView === 'corti' ? '#2dd4bf' : 'rgba(15, 23, 42, 0.75)',
                border: `1px solid ${microView === 'corti' ? '#2dd4bf' : 'rgba(45, 212, 191, 0.45)'}`,
              }}
            >
              <Microscope size={12} />
              <span>{lang === 'zh' ? '3D 毛細胞微觀' : '3D Hair Cells'}</span>
            </button>
          )}

          {onToggleCrystalCochlea && (
            <button
              onClick={onToggleCrystalCochlea}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                borderRadius: '6px',
                fontSize: '11px',
                cursor: 'pointer',
                color: crystalCochlea ? '#bae6fd' : '#94a3b8',
                background: crystalCochlea ? 'rgba(14, 116, 144, 0.38)' : 'rgba(15, 23, 42, 0.75)',
                border: `1px solid ${crystalCochlea ? 'rgba(56, 189, 248, 0.65)' : 'rgba(148, 163, 184, 0.25)'}`,
              }}
            >
              <Eye size={12} />
              <span>{lang === 'zh' ? '水晶透視耳蝸' : 'Crystal 3D'}</span>
            </button>
          )}

          <button
            onClick={onToggleAudio}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: audioEnabled ? '#ecfeff' : '#cbd5e1',
              background: audioEnabled ? 'rgba(13, 148, 136, 0.5)' : 'rgba(15, 23, 42, 0.75)',
              border: `1px solid ${audioEnabled ? 'rgba(45, 212, 191, 0.7)' : 'rgba(148, 163, 184, 0.25)'}`,
            }}
          >
            {audioEnabled ? <Volume2 size={13} color="#5eead4" /> : <VolumeX size={13} color="#94a3b8" />}
            <span>{audioEnabled ? (lang === 'zh' ? '安全純音播放中' : 'Tone On (Safe)') : lang === 'zh' ? '試聽純音（預設靜音）' : 'Audio Off (Muted)'}</span>
          </button>
        </div>
      </div>

      {pathology === 'boneConduction' && audioEnabled && (
        <div style={{ fontSize: '10.8px', color: '#ddd6fe', background: 'rgba(167, 139, 250, 0.14)', padding: '5px 8px', borderRadius: '5px', border: '1px solid rgba(167, 139, 250, 0.3)' }}>
          {lang === 'zh'
            ? '註：喇叭播放純音僅作空氣聲示意；真實骨傳導經頭骨直接振動耳蝸，不經外耳道空氣傳導。'
            : 'Note: Speaker audio is illustrative only; real bone conduction vibrates the skull directly into the cochlea.'}
        </div>
      )}

      {/* 2D Unrolled Cochlea SVG */}
      <div
        style={{
          borderRadius: '8px',
          background: '#070d18',
          border: '1px solid rgba(45, 212, 191, 0.25)',
          padding: '8px',
        }}
      >
        <svg
          viewBox="0 0 420 218"
          role="img"
          aria-label={
            lang === 'zh'
              ? `耳蝸展開圖：主頻 ${frequencyHz} Hz 於基底膜對應位置振動並刺激該處感覺毛細胞`
              : `Unrolled cochlea diagram showing basilar membrane resonance at ${frequencyHz} Hz`
          }
          style={{ width: '100%', height: 'auto', display: 'block' }}
        >
          <title>{lang === 'zh' ? '耳蝸展開剖面與基底膜頻率分辨圖' : 'Unrolled Cochlea & Frequency Discrimination Map'}</title>
          <path
            d={`M 54 44 L 368 44 A 60 60 0 0 1 368 164 L 54 164 Z`}
            fill="rgba(14, 116, 144, 0.22)"
            stroke="#38bdf8"
            strokeWidth="1.8"
          />
          <rect x="54" y="88" width={spanX + 8} height="32" rx="14" fill="rgba(45, 212, 191, 0.14)" />

          <text x="165" y="58" fill="#7dd3fc" fontSize="9.5" fontWeight="600">
            {lang === 'zh' ? '上管（外淋巴）→' : 'Upper Canal (Perilymph) →'}
          </text>
          <text x="165" y="156" fill="#7dd3fc" fontSize="9.5" fontWeight="600">
            {lang === 'zh' ? '← 下管（外淋巴）' : '← Lower Canal (Perilymph)'}
          </text>

          <path
            d={`M 62 66 L ${peakX1.toFixed(1)} 66 L ${peakX1.toFixed(1)} 142 L 62 142`}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.6"
            strokeDasharray="6 4"
            strokeDashoffset={motionEnabled ? -animT * 12 : 0}
            opacity="0.72"
          />

          <ellipse cx={54 + ovalOut} cy="66" rx="5.5" ry="15" fill="#5eead4" stroke="#ecfeff" strokeWidth="1.2" />
          <text x="44" y="34" textAnchor="end" fill="#5eead4" fontSize="9" fontWeight="600">
            {lang === 'zh' ? '卵圓窗' : 'Oval'}
          </text>

          <ellipse cx={54 + roundOut} cy="142" rx="5.5" ry="15" fill="#fbbf24" stroke="#fef3c7" strokeWidth="1.2" />
          <text x="44" y="182" textAnchor="end" fill="#fde68a" fontSize="9" fontWeight="600">
            {lang === 'zh' ? '圓窗' : 'Round'}
          </text>

          <defs>
            <linearGradient id="stiffGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="50%" stopColor="#2dd4bf" />
              <stop offset="100%" stopColor="#fbbf24" />
            </linearGradient>
          </defs>
          <rect x={xBase} y="24" width={spanX} height="5" rx="2.5" fill="url(#stiffGrad)" opacity="0.75" />
          <text x={xBase} y="16" fill="#7dd3fc" fontSize="9" fontWeight="600">
            {lang === 'zh' ? '基部 Base（高頻 · 窄硬）' : 'Base (High f · Stiff)'}
          </text>
          <text x={xApex} y="16" textAnchor="end" fill="#fde68a" fontSize="9" fontWeight="600">
            {lang === 'zh' ? '頂部 Apex（低頻 · 寬柔）' : 'Apex (Low f · Flexible)'}
          </text>

          {/* Tapered Basilar Wedge Band + Békésy Traveling-Wave Envelope + Dual Waves */}
          <polygon
            points={`${xBase},${membraneY - 2.5} ${xApex},${membraneY - 8.5} ${xApex},${membraneY + 8.5} ${xBase},${membraneY + 2.5}`}
            fill="url(#stiffGrad)"
            opacity="0.24"
          />
          <polygon
            points={[...envUpperPts, ...envLowerPts].join(' ')}
            fill="rgba(56, 189, 248, 0.14)"
          />
          <polyline points={memPoints.join(' ')} fill="none" stroke="#38bdf8" strokeWidth="2.8" strokeLinecap="round" />
          {peak2 !== null && (
            <polyline points={memPoints2.join(' ')} fill="none" stroke="#fbbf24" strokeWidth="2.4" strokeLinecap="round" opacity="0.92" />
          )}

          {Array.from({ length: HAIR_CELL_COUNT }).map((_, i) => {
            const u = (i + 0.5) / HAIR_CELL_COUNT;
            const cx = xBase + u * spanX;
            const basalDamaged = isNihl && u < 0.34;
            const act1 = bekesyEnvelope(u, peak1);
            const act2 = peak2 !== null ? bekesyEnvelope(u, peak2) : 0;
            const act = basalDamaged ? 0 : Math.min(1, act1 + act2);
            const active = act > 0.42;
            const isAmberDom = peak2 !== null && act2 > act1;
            const fillCol = basalDamaged ? '#7f1d1d' : active ? (isAmberDom ? '#fbbf24' : '#38bdf8') : '#334155';
            const bend = motionEnabled && active ? Math.sin(animT * 3.0) * 3.5 * act : 0;
            const dotT = (animT * 0.45 + i * 0.1) % 1;

            return (
              <g key={i}>
                <rect
                  x={cx - 3.5 + bend * 0.35}
                  y={membraneY - 12}
                  width="7"
                  height="11"
                  rx="2.5"
                  fill={fillCol}
                  stroke={basalDamaged ? '#f87171' : active ? '#f8fafc' : '#64748b'}
                  strokeWidth={active ? 1.2 : 0.7}
                />
                <path
                  d={`M ${cx} ${membraneY + 2} Q ${cx + 6} 186, 220 202`}
                  fill="none"
                  stroke={active ? fillCol : 'rgba(100,116,139,0.28)'}
                  strokeWidth={active ? 1.6 : 0.8}
                />
                {active && (
                  <circle
                    cx={cx + (220 - cx) * dotT}
                    cy={membraneY + 4 + (200 - (membraneY + 4)) * dotT}
                    r="2.6"
                    fill={isAmberDom ? '#fbbf24' : '#7dd3fc'}
                  />
                )}
              </g>
            );
          })}

          <text x="220" y="213" textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontWeight="600">
            {lang === 'zh'
              ? '僅特定位置的感覺毛細胞受刺激 → 經聽神經送往大腦分辨高低頻音調'
              : 'Only specific hair cells stimulated → distinct signals sent to brain'}
          </text>
        </svg>
      </div>

      {/* Organ of Corti Microscopic Hair-Cell Stereocilia Bending Magnifier */}
      <div
        style={{
          borderRadius: '8px',
          background: '#070d18',
          border: `1px solid ${magDamaged ? 'rgba(248, 113, 113, 0.45)' : 'rgba(56, 189, 248, 0.25)'}`,
          padding: '7px 9px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10.8px', fontWeight: 700, color: magDamaged ? '#fca5a5' : '#7dd3fc' }}>
            <Microscope size={13} />
            {lang === 'zh' ? '顯微放大：柯蒂氏器感覺毛細胞纖毛彎曲' : 'Micro-View: Organ of Corti Stereocilia Bending'}
          </span>
          <span className="mono" style={{ fontSize: '10px', color: magDamaged ? '#f87171' : magSparkOn ? '#fde047' : '#94a3b8' }}>
            {magDamaged
              ? lang === 'zh'
                ? '纖毛受損倒伏 · 無電訊號'
                : 'Damaged · No Signal'
              : magSparkOn
              ? lang === 'zh'
                ? '纖毛頂觸蓋膜 → 放電脈衝'
                : 'Bent → Nerve Impulse!'
              : lang === 'zh'
              ? '靜止平衡位置'
              : 'Resting'}
          </span>
        </div>

        <svg viewBox="0 0 380 78" style={{ width: '100%', height: 'auto', display: 'block' }}>
          {/* Tectorial Membrane above */}
          <path
            d={`M 24 ${14 + magOsc * 2} Q 190 ${22 + magOsc * 2} 356 ${18 + magOsc * 2} L 356 8 L 24 8 Z`}
            fill="rgba(167, 139, 250, 0.22)"
            stroke="#a78bfa"
            strokeWidth="1.2"
          />
          <text x="28" y="17" fill="#ddd6fe" fontSize="8.5" fontWeight="600">
            {lang === 'zh' ? '蓋膜（Tectorial Membrane）' : 'Tectorial Membrane'}
          </text>

          {/* 3 Zoomed Sensory Hair Cells + Articulated Stereocilia */}
          {[115, 190, 265].map((hx, idx) => {
            const bendTip = magDamaged ? 14 : magOsc * 11;
            const sparkY = 58 + ((animT * 18 + idx * 7) % 16);
            return (
              <g key={hx}>
                {/* Nerve fiber exiting bottom */}
                <line x1={hx} y1="54" x2={hx} y2="75" stroke={magDamaged ? '#64748b' : '#fbbf24'} strokeWidth="1.6" />
                {magSparkOn && <circle cx={hx} cy={sparkY} r="2.8" fill="#fde047" />}

                {/* Hair cell body */}
                <rect
                  x={hx - 12}
                  y={32 + magOsc * 3}
                  width="24"
                  height="24"
                  rx="6"
                  fill={magDamaged ? '#7f1d1d' : magSparkOn ? '#0284c7' : '#1e293b'}
                  stroke={magDamaged ? '#f87171' : '#5eead4'}
                  strokeWidth="1.4"
                />

                {/* 4 articulated stereocilia cilia touching tectorial membrane */}
                {[-7, -2, 3, 8].map((ox, ci) => (
                  <line
                    key={ci}
                    x1={hx + ox}
                    y1={32 + magOsc * 3}
                    x2={hx + ox + bendTip}
                    y2={magDamaged ? 28 : 19 + magOsc * 2}
                    stroke={magDamaged ? '#f87171' : magSparkOn ? '#fde047' : '#7dd3fc'}
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ))}
              </g>
            );
          })}

          {/* Basilar Membrane below */}
          <rect x="24" y={57 + magOsc * 3} width="332" height="7" rx="3" fill="rgba(45, 212, 191, 0.35)" stroke="#2dd4bf" strokeWidth="1.2" />
          <text x="352" y="72" textAnchor="end" fill="#5eead4" fontSize="8.5" fontWeight="600">
            {lang === 'zh' ? '基底膜（隨行波上下振動）' : 'Basilar Membrane'}
          </text>
        </svg>
      </div>

      {/* Primary Frequency f1 Slider + Everyday Sounds Mapped onto Basilar Membrane */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', color: '#e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
            <span>{lang === 'zh' ? '主頻率 f₁（青藍）' : 'Primary Frequency f₁ (Cyan)'}</span>
            <span className="mono" style={{ color: '#5eead4', fontWeight: 700 }}>
              {frequencyHz} Hz (λ={calcWavelengthM(frequencyHz).toFixed(3)} m) ·{' '}
              {frequencyHz >= 2500
                ? lang === 'zh'
                  ? '高頻（近基部 Base）'
                  : 'High Frequency (Base)'
                : frequencyHz <= 450
                ? lang === 'zh'
                  ? '低頻（近頂部 Apex）'
                  : 'Low Frequency (Apex)'
                : lang === 'zh'
                ? '中頻（中段 Middle）'
                : 'Mid Frequency'}
            </span>
          </div>
          <input
            type="range"
            className="med-slider"
            min={0}
            max={1}
            step={0.005}
            value={freqSliderT}
            onChange={(e) => {
              const t = parseFloat(e.target.value);
              const hz = Math.round(Math.pow(10, Math.log10(100) + t * (Math.log10(8000) - Math.log10(100))));
              onChangeFrequency(hz);
            }}
          />
        </label>

        {/* Everyday Speech & Real-World Sounds Preset Strip */}
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
          {EVERYDAY_COCHLEA_SOUNDS.map((s) => {
            const active = Math.abs(frequencyHz - s.hz) < 35;
            return (
              <button
                key={s.id}
                onClick={() => onChangeFrequency(s.hz)}
                style={{
                  padding: '3.5px 7px',
                  borderRadius: '5px',
                  fontSize: '10.5px',
                  cursor: 'pointer',
                  color: active ? '#060a12' : '#cbd5e1',
                  fontWeight: active ? 700 : 400,
                  background: active ? '#2dd4bf' : 'rgba(15, 23, 42, 0.7)',
                  border: '1px solid rgba(45, 212, 191, 0.35)',
                }}
              >
                {s[lang]}
              </button>
            );
          })}
        </div>

        {/* Independent Dual-Tone Mode Toggle + Dedicated Second Frequency f2 Slider */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '2px' }}>
          <button
            onClick={() => onChangeSecondFrequency(secondFrequencyHz === null ? 250 : null)}
            style={{
              padding: '4px 9px',
              borderRadius: '5px',
              fontSize: '11px',
              cursor: 'pointer',
              color: secondFrequencyHz !== null ? '#fef3c7' : '#cbd5e1',
              background: secondFrequencyHz !== null ? 'rgba(217, 119, 6, 0.35)' : 'rgba(15, 23, 42, 0.7)',
              border: `1px solid ${secondFrequencyHz !== null ? 'rgba(251, 191, 36, 0.6)' : 'rgba(148, 163, 184, 0.25)'}`,
            }}
          >
            {secondFrequencyHz !== null
              ? lang === 'zh'
                ? '關閉雙頻比較'
                : 'Disable Dual-Tone'
              : lang === 'zh'
              ? '+ 開啟雙頻比較（f₁ & f₂）'
              : '+ Dual-Tone Mode (f₁ & f₂)'}
          </button>
          {secondFrequencyHz !== null && (
            <button
              onClick={() => {
                onChangeFrequency(4000);
                onChangeSecondFrequency(250);
              }}
              style={{
                padding: '3.5px 8px',
                borderRadius: '5px',
                fontSize: '10.5px',
                cursor: 'pointer',
                color: '#fde68a',
                background: 'rgba(15, 23, 42, 0.75)',
                border: '1px solid rgba(251, 191, 36, 0.4)',
              }}
            >
              {lang === 'zh' ? '經典對比：250 Hz & 4000 Hz' : 'Preset: 250 Hz & 4000 Hz'}
            </button>
          )}
        </div>

        {secondFrequencyHz !== null && (
          <label
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              fontSize: '11.5px',
              color: '#fde68a',
              padding: '6px 8px',
              borderRadius: '6px',
              background: 'rgba(217, 119, 6, 0.12)',
              border: '1px solid rgba(251, 191, 36, 0.32)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{lang === 'zh' ? '第二頻率 f₂（琥珀金）' : 'Second Frequency f₂ (Amber)'}</span>
              <span className="mono" style={{ fontWeight: 700 }}>
                {secondFrequencyHz} Hz
              </span>
            </div>
            <input
              type="range"
              className="med-slider"
              min={0}
              max={1}
              step={0.005}
              value={freq2SliderT}
              onChange={(e) => {
                const t = parseFloat(e.target.value);
                const hz = Math.round(Math.pow(10, Math.log10(100) + t * (Math.log10(8000) - Math.log10(100))));
                onChangeSecondFrequency(hz);
              }}
            />
          </label>
        )}
      </div>

      <div
        style={{
          padding: '9px 11px',
          borderRadius: '8px',
          background: 'rgba(15, 23, 42, 0.65)',
          border: '1px solid rgba(56, 189, 248, 0.2)',
          fontSize: '11px',
          lineHeight: 1.55,
          color: '#cbd5e1',
        }}
      >
        <div style={{ fontWeight: 700, color: '#7dd3fc', marginBottom: '3px' }}>
          {lang === 'zh' ? 'HKDSE 物理作答與語音連結（Chapter 1.3）' : 'HKDSE Key Points & Speech Application'}
        </div>
        <ul style={{ paddingLeft: '16px', margin: 0 }}>
          <li>
            {lang === 'zh'
              ? '基底膜剛度由基部向頂部遞減：高頻於基部共振，低頻於頂部共振。'
              : 'Stiffness decreases from base (high f) to apex (low f).'}
          </li>
          <li>
            {lang === 'zh'
              ? '語音能量跨數百至數千 Hz；若基部高頻毛細胞受損，子音（如 s/t/f ~3–6 kHz）會變得模糊難辨。'
              : 'Speech spans hundreds to thousands of Hz; basal high-frequency loss blurs crisp consonants.'}
          </li>
        </ul>
      </div>
    </div>
  );
};
