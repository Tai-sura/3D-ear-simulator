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

const HAIR_CELL_COUNT = 18;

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
  const [diagramTab, setDiagramTab] = useState<'unrolled' | 'cross'>('unrolled');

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

  // Unrolled cochlea SVG geometry (viewBox 0 0 460 248)
  const xBase = 74;
  const xApex = 384;
  const spanX = xApex - xBase;
  const membraneY = 126;

  const ovalOut = motionEnabled ? Math.sin(animT * 2.4) * 4.2 : 0;
  const roundOut = -ovalOut;

  const memPoints: string[] = [];
  const memPoints2: string[] = [];
  const envUpperPts: string[] = [];
  const envLowerPts: string[] = [];
  const taperTopPts: string[] = [];
  const taperBotPts: string[] = [];
  for (let i = 0; i <= 68; i++) {
    const u = i / 68;
    const px = xBase + u * spanX;
    const basalDamaged = isNihl && u < 0.34;
    const ampScale = basalDamaged ? 0.14 : pathology === 'conductiveLoss' ? 0.25 : 1.0;
    const env1 = bekesyEnvelope(u, peak1);
    const w1 = env1 * Math.sin(u * 26 - animT * 3.0) * 10.5 * ampScale;
    const env2 = peak2 !== null ? bekesyEnvelope(u, peak2) : 0;
    const w2 = peak2 !== null ? env2 * Math.sin(u * 14 - animT * 2.1) * 9.0 * ampScale : 0;
    const disp = motionEnabled ? w1 : env1 * 6.5 * ampScale;
    memPoints.push(`${px.toFixed(1)},${(membraneY + disp).toFixed(1)}`);
    if (peak2 !== null) {
      const disp2 = motionEnabled ? w2 : env2 * 5.8 * ampScale;
      memPoints2.push(`${px.toFixed(1)},${(membraneY + disp2).toFixed(1)}`);
    }
    const maxEnvAmp = Math.max(env1 * 10.5, env2 * 9.0) * ampScale;
    envUpperPts.push(`${px.toFixed(1)},${(membraneY - maxEnvAmp).toFixed(1)}`);
    envLowerPts.unshift(`${px.toFixed(1)},${(membraneY + maxEnvAmp).toFixed(1)}`);

    const halfW = 1.8 + u * 6.2;
    taperTopPts.push(`${px.toFixed(1)},${(membraneY - halfW).toFixed(1)}`);
    taperBotPts.unshift(`${px.toFixed(1)},${(membraneY + halfW).toFixed(1)}`);
  }

  const peakX1 = xBase + peak1 * spanX;
  const freqSliderT = (Math.log10(frequencyHz) - Math.log10(100)) / (Math.log10(8000) - Math.log10(100));
  const freq2SliderT =
    secondFrequencyHz !== null
      ? (Math.log10(secondFrequencyHz) - Math.log10(100)) / (Math.log10(8000) - Math.log10(100))
      : 0.25;
  const magDamaged = isNihl && frequencyHz >= 2500;
  const magOsc = motionEnabled && !magDamaged ? Math.sin(animT * 1.8) : 0;
  const magSparkOn = motionEnabled && !magDamaged && magOsc > 0.25;

  const tonotopicTicks = [
    { hz: '20 kHz', u: freqToBasilarNorm(20000), col: '#fb7185' },
    { hz: '4 kHz', u: freqToBasilarNorm(4000), col: '#f59e0b' },
    { hz: '1 kHz', u: freqToBasilarNorm(1000), col: '#2dd4bf' },
    { hz: '250 Hz', u: freqToBasilarNorm(250), col: '#38bdf8' },
    { hz: '20 Hz', u: freqToBasilarNorm(20), col: '#818cf8' },
  ];

  // Helper for Organ of Corti curved stereocilia hairs (4 graduated cilia per cell)
  const outerHairCellsX = [116, 152, 188];
  const innerHairCellX = 278;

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

      {/* 2D Medical Cochlea Illustration Card (Unrolled 3-Chamber + Toggleable Cross-Section) */}
      <div
        style={{
          borderRadius: '8px',
          background: '#070d18',
          border: '1px solid rgba(45, 212, 191, 0.28)',
          padding: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '5px', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '10.8px', fontWeight: 700, color: '#99f6e4' }}>
            {diagramTab === 'unrolled'
              ? lang === 'zh'
                ? '耳蝸三腔展開解剖圖（前庭階・蝸管・鼓階）'
                : 'Unrolled 3-Chamber Cochlea Anatomy'
              : lang === 'zh'
              ? '耳蝸管道橫切面（骨迷路壁・三腔・蓋膜・柯蒂氏器）'
              : 'Cochlear Duct 3-Chamber Cross-Section'}
          </span>
          <div style={{ display: 'flex', background: 'rgba(15, 23, 42, 0.9)', borderRadius: '6px', padding: '2px', border: '1px solid rgba(148,163,184,0.22)' }}>
            <button
              type="button"
              onClick={() => setDiagramTab('unrolled')}
              style={{
                padding: '2.5px 7px',
                borderRadius: '4px',
                fontSize: '10px',
                fontWeight: diagramTab === 'unrolled' ? 700 : 500,
                cursor: 'pointer',
                border: 'none',
                color: diagramTab === 'unrolled' ? '#060a12' : '#94a3b8',
                background: diagramTab === 'unrolled' ? '#2dd4bf' : 'transparent',
              }}
            >
              {lang === 'zh' ? '展開圖' : 'Unrolled'}
            </button>
            <button
              type="button"
              onClick={() => setDiagramTab('cross')}
              style={{
                padding: '2.5px 7px',
                borderRadius: '4px',
                fontSize: '10px',
                fontWeight: diagramTab === 'cross' ? 700 : 500,
                cursor: 'pointer',
                border: 'none',
                color: diagramTab === 'cross' ? '#060a12' : '#94a3b8',
                background: diagramTab === 'cross' ? '#38bdf8' : 'transparent',
              }}
            >
              {lang === 'zh' ? '三腔橫切面' : 'Cross-Section'}
            </button>
          </div>
        </div>

        {diagramTab === 'unrolled' ? (
          <svg
            viewBox="0 0 460 248"
            role="img"
            aria-label={
              lang === 'zh'
                ? `耳蝸三腔展開解剖圖：主頻 ${frequencyHz} Hz 於基底膜對應位置產生行波共振並刺激感覺毛細胞`
                : `Unrolled 3-chamber cochlea diagram showing basilar membrane resonance at ${frequencyHz} Hz`
            }
            style={{ width: '100%', height: 'auto', display: 'block' }}
          >
            <title>{lang === 'zh' ? '耳蝸展開三腔解剖與基底膜頻率分辨圖' : 'Unrolled 3-Chamber Cochlea & Frequency Discrimination Map'}</title>
            <defs>
              <linearGradient id="stiffGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#fb7185" />
                <stop offset="32%" stopColor="#f59e0b" />
                <stop offset="62%" stopColor="#2dd4bf" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <linearGradient id="svChamberGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0284c7" stopOpacity="0.42" />
                <stop offset="100%" stopColor="#0c4a6e" stopOpacity="0.22" />
              </linearGradient>
              <linearGradient id="smChamberGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.16" />
              </linearGradient>
              <linearGradient id="stChamberGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0d9488" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#0f172a" stopOpacity="0.28" />
              </linearGradient>
              <linearGradient id="boneCapsuleGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#a89078" stopOpacity="0.26" />
                <stop offset="50%" stopColor="#6b5b49" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#8c7660" stopOpacity="0.26" />
              </linearGradient>
              <marker id="fluidArrowRed" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.6" markerHeight="4.6" orient="auto-start-reverse">
                <path d="M 1 2 L 8 5 L 1 8 z" fill="#f87171" />
              </marker>
            </defs>

            {/* Tonotopic Stiffness Scale Header */}
            <text x={xBase} y="13" fill="#fda4af" fontSize="8.8" fontWeight="700">
              {lang === 'zh' ? '基部 Base（窄硬 · 高頻）' : 'Base (Narrow/Stiff · High f)'}
            </text>
            <text x={xApex} y="13" textAnchor="end" fill="#7dd3fc" fontSize="8.8" fontWeight="700">
              {lang === 'zh' ? '頂部 Apex（寬柔 · 低頻）' : 'Apex (Wide/Flexible · Low f)'}
            </text>
            <rect x={xBase} y="18" width={spanX} height="4.5" rx="2.2" fill="url(#stiffGrad)" opacity="0.88" />
            {tonotopicTicks.map((tk) => {
              const tx = xBase + tk.u * spanX;
              return (
                <g key={tk.hz}>
                  <line x1={tx} y1="22.5" x2={tx} y2="27" stroke={tk.col} strokeWidth="1" opacity="0.8" />
                  <text x={tx} y="35" textAnchor="middle" fill={tk.col} fontSize="7.6" fontWeight="600">
                    {tk.hz}
                  </text>
                </g>
              );
            })}

            {/* Porous Otic Bony Capsule Outer Wall */}
            <path
              d="M 60 44 L 386 44 A 64 64 0 0 1 386 172 L 60 172 L 60 162 L 384 162 A 54 54 0 0 0 384 54 L 60 54 Z"
              fill="url(#boneCapsuleGrad)"
              stroke="rgba(214, 194, 165, 0.35)"
              strokeWidth="1"
            />

            {/* 1. Upper Chamber: Scala Vestibuli (Perilymph) + Helicotrema Turn */}
            <path
              d="M 66 54 L 384 54 A 54 54 0 0 1 434 108 L 414 108 A 34 34 0 0 0 382 90 L 66 90 Z"
              fill="url(#svChamberGrad)"
            />
            {/* 3. Lower Chamber: Scala Tympani (Perilymph) returning from Helicotrema */}
            <path
              d="M 434 108 A 54 54 0 0 1 384 162 L 66 162 L 66 126 L 382 126 A 34 34 0 0 0 414 108 Z"
              fill="url(#stChamberGrad)"
            />
            {/* 2. Middle Chamber: Cochlear Duct / Scala Media (Endolymph) */}
            <path
              d="M 66 90 L 382 90 A 18 18 0 0 1 382 126 L 66 126 Z"
              fill="url(#smChamberGrad)"
            />

            {/* Delicate Reissner's Membrane dividing Upper & Middle Canals */}
            <line x1="66" y1="90" x2="380" y2="90" stroke="#c4b5fd" strokeWidth="1.2" strokeOpacity="0.72" strokeDasharray="3 1.5" />
            <text x="380" y="86.5" textAnchor="end" fill="#ddd6fe" fontSize="7.4" fontWeight="600">
              {lang === 'zh' ? '前庭膜 (Reissner)' : "Reissner's Membrane"}
            </text>

            {/* Chamber Labels */}
            <text x="152" y="67" fill="#bae6fd" fontSize="8.8" fontWeight="700">
              {lang === 'zh' ? '前庭階 · 上管（外淋巴）' : 'Scala Vestibuli (Perilymph)'}
            </text>
            <text x="152" y="102.5" fill="#fde68a" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '蝸管 · 中管（內淋巴）' : 'Cochlear Duct / Scala Media'}
            </text>
            <text x="152" y="155" fill="#99f6e4" fontSize="8.8" fontWeight="700">
              {lang === 'zh' ? '← 鼓階 · 下管（外淋巴）' : '← Scala Tympani (Perilymph)'}
            </text>
            <text x="424" y="111" textAnchor="middle" fill="#7dd3fc" fontSize="7.5" fontWeight="600">
              {lang === 'zh' ? '蝸孔' : 'Helico-'}
            </text>
            {lang === 'en' && (
              <text x="424" y="120" textAnchor="middle" fill="#7dd3fc" fontSize="7.5" fontWeight="600">
                trema
              </text>
            )}

            {/* Animated Fluid-Pressure Traveling Arrows Crossing at Peak Resonance x(f1) */}
            <path
              d={`M 80 73 L ${Math.max(104, peakX1 - 16).toFixed(1)} 73 Q ${(peakX1 + 2).toFixed(1)} 73 ${(peakX1 + 2).toFixed(1)} 104 L ${(peakX1 + 2).toFixed(1)} 135 Q ${(peakX1 + 2).toFixed(1)} 145 ${Math.max(104, peakX1 - 16).toFixed(1)} 145 L 82 145`}
              fill="none"
              stroke="#f87171"
              strokeWidth="1.5"
              strokeDasharray="6 4"
              strokeDashoffset={motionEnabled ? -animT * 14 : 0}
              markerMid="url(#fluidArrowRed)"
              markerEnd="url(#fluidArrowRed)"
              opacity="0.86"
            />

            {/* Stapes Stirrup & Footplate vibrating Oval Window */}
            <g transform={`translate(${(ovalOut * 0.85).toFixed(2)}, 0)`}>
              {/* Crus arch */}
              <path
                d="M 24 66 C 36 59, 44 58, 59 59 M 24 66 C 36 73, 44 74, 59 73"
                fill="none"
                stroke="#e2d5c1"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <ellipse cx="22" cy="66" rx="4" ry="6" fill="#d6c5ad" stroke="#f8fafc" strokeWidth="0.9" />
              {/* Oval Window footplate */}
              <ellipse cx="62" cy="66" rx="5.5" ry="13.5" fill="#5eead4" stroke="#ecfeff" strokeWidth="1.3" />
            </g>
            <text x="12" y="45" fill="#5eead4" fontSize="8.3" fontWeight="700">
              {lang === 'zh' ? '鐙骨・卵圓窗' : 'Stapes · Oval'}
            </text>

            {/* Anti-Phase Elastic Round Window */}
            <ellipse cx={64 + roundOut} cy="144" rx="5.5" ry="13.5" fill="#fbbf24" stroke="#fef3c7" strokeWidth="1.3" />
            <text x="12" y="185" fill="#fde68a" fontSize="8.3" fontWeight="700">
              {lang === 'zh' ? '圓窗（反相釋壓）' : 'Round Window'}
            </text>

            {/* Tapered Stiffness Basilar Membrane Wedge + Békésy Envelope + Traveling Waves */}
            <polygon
              points={[...taperTopPts, ...taperBotPts].join(' ')}
              fill="url(#stiffGrad)"
              opacity="0.26"
            />
            <polygon points={[...envUpperPts, ...envLowerPts].join(' ')} fill="rgba(56, 189, 248, 0.16)" />
            <polyline points={memPoints.join(' ')} fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
            {peak2 !== null && (
              <polyline points={memPoints2.join(' ')} fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" opacity="0.92" />
            )}

            {/* Organ of Corti Hair Cells + Converging Golden Cochlear Nerve Afferents */}
            <path d="M 150 220 Q 230 225 320 220" fill="none" stroke="rgba(251, 191, 36, 0.35)" strokeWidth="4" strokeLinecap="round" />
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
              const bend = motionEnabled && active ? Math.sin(animT * 3.0) * 3.2 * act : 0;
              const dotT = (animT * 0.48 + i * 0.09) % 1;
              const ctrlX = cx + 10;
              const ctrlY = 196;
              const endX = 242;
              const endY = 222;
              // Quadratic Bezier point at t
              const bx = (1 - dotT) * (1 - dotT) * cx + 2 * (1 - dotT) * dotT * ctrlX + dotT * dotT * endX;
              const by = (1 - dotT) * (1 - dotT) * (membraneY + 2) + 2 * (1 - dotT) * dotT * ctrlY + dotT * dotT * endY;

              return (
                <g key={i}>
                  <rect
                    x={cx - 3.2 + bend * 0.35}
                    y={membraneY - 12}
                    width="6.4"
                    height="10.5"
                    rx="2.5"
                    fill={fillCol}
                    stroke={basalDamaged ? '#f87171' : active ? '#f8fafc' : '#64748b'}
                    strokeWidth={active ? 1.1 : 0.65}
                  />
                  <path
                    d={`M ${cx} ${membraneY + 2} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`}
                    fill="none"
                    stroke={active ? (isAmberDom ? '#fbbf24' : '#fde047') : 'rgba(100,116,139,0.22)'}
                    strokeWidth={active ? 1.55 : 0.7}
                  />
                  {active && (
                    <circle
                      cx={bx}
                      cy={by}
                      r="2.4"
                      fill={isAmberDom ? '#fbbf24' : '#fef08a'}
                    />
                  )}
                </g>
              );
            })}

            <text x="242" y="239" textAnchor="middle" fill="#e2e8f0" fontSize="9.2" fontWeight="600">
              {lang === 'zh'
                ? '特定位置毛細胞受刺激 → 聽神經纖維匯聚傳入腦幹及大腦分辨音調'
                : 'Specific stimulated hair cells → cochlear nerve encodes frequency by place'}
            </text>
          </svg>
        ) : (
          /* 3-Chamber Cochlear Cross-Section View (Bone Capsule + Upper/Middle/Lower Canals + Organ of Corti + Nerve) */
          <svg
            viewBox="0 0 460 248"
            role="img"
            aria-label={
              lang === 'zh'
                ? '耳蝸三腔橫切面圖：展示骨迷路壁、前庭階上管、前庭膜、蝸管中管、蓋膜、基底膜、柯蒂氏器、鼓階下管及耳蝸神經'
                : '3-chamber cochlear duct cross-section diagram showing bony capsule, scala vestibuli, scala media, organ of corti, basilar membrane, scala tympani and cochlear nerve'
            }
            style={{ width: '100%', height: 'auto', display: 'block' }}
          >
            <title>{lang === 'zh' ? '耳蝸三腔橫切面詳圖' : 'Cochlear 3-Chamber Cross-Section'}</title>
            <defs>
              <radialGradient id="crossBoneGrad" cx="48%" cy="50%" r="54%">
                <stop offset="68%" stopColor="#574738" stopOpacity="0.52" />
                <stop offset="100%" stopColor="#a89179" stopOpacity="0.82" />
              </radialGradient>
              <linearGradient id="crossUpperGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#0369a1" stopOpacity="0.18" />
              </linearGradient>
              <linearGradient id="crossMidGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#d97706" stopOpacity="0.14" />
              </linearGradient>
              <linearGradient id="crossLowGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#0f766e" stopOpacity="0.34" />
              </linearGradient>
            </defs>

            {/* Outer Bony Otic Capsule Wall + Modiolus Extension to Right */}
            <path
              d="M 192 22 C 110 22, 68 72, 68 124 C 68 176, 112 226, 192 226 C 248 226, 286 196, 304 162 L 380 156 L 380 92 L 304 86 C 286 52, 248 22, 192 22 Z"
              fill="url(#crossBoneGrad)"
              stroke="#d6c2a5"
              strokeOpacity="0.55"
              strokeWidth="1.6"
            />
            {/* Porous Trabecular Bone Stippling */}
            {[
              [104, 72], [122, 46], [156, 34], [228, 36], [262, 54],
              [90, 124], [102, 174], [134, 206], [188, 214], [244, 202], [278, 178],
            ].map(([bx, by], idx) => (
              <circle key={idx} cx={bx} cy={by} r={idx % 2 === 0 ? 3.2 : 2.1} fill="#e7d6be" fillOpacity="0.24" />
            ))}

            {/* 1. Upper Canal: Scala Vestibuli */}
            <path
              d="M 192 40 C 138 40, 102 68, 96 106 L 268 106 C 266 68, 234 40, 192 40 Z"
              fill="url(#crossUpperGrad)"
              stroke="#38bdf8"
              strokeOpacity="0.48"
              strokeWidth="1.2"
            />
            <text x="186" y="72" textAnchor="middle" fill="#bae6fd" fontSize="9.2" fontWeight="700">
              {lang === 'zh' ? '前庭階（上管 · 外淋巴）' : 'Upper Canal (Scala Vestibuli)'}
            </text>

            {/* 2. Middle Canal: Cochlear Duct / Scala Media */}
            <path
              d="M 96 108 L 268 106 L 268 134 L 94 134 C 93 125, 94 116, 96 108 Z"
              fill="url(#crossMidGrad)"
            />
            {/* Reissner's Membrane */}
            <line x1="96" y1="108" x2="268" y2="106" stroke="#c4b5fd" strokeWidth="1.8" />

            {/* 3. Lower Canal: Scala Tympani */}
            <path
              d="M 94 140 L 268 140 C 266 180, 234 206, 192 206 C 138 206, 100 178, 94 140 Z"
              fill="url(#crossLowGrad)"
              stroke="#2dd4bf"
              strokeOpacity="0.48"
              strokeWidth="1.2"
            />
            <text x="186" y="182" textAnchor="middle" fill="#99f6e4" fontSize="9.2" fontWeight="700">
              {lang === 'zh' ? '鼓階（下管 · 外淋巴）' : 'Lower Canal (Scala Tympani)'}
            </text>

            {/* Basilar Membrane spanning spiral lamina + flexing with wave */}
            <path
              d={`M 102 ${136 + magOsc * 2.2} Q 186 ${136 + magOsc * 4.0} 268 136`}
              fill="none"
              stroke="#2dd4bf"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            {/* Mini Organ of Corti Hair Cells + Tectorial Membrane inside Scala Media */}
            {[154, 166, 178, 212].map((hx, idx) => (
              <g key={hx}>
                <rect
                  x={hx - 2.4}
                  y={122 + magOsc * 2.5}
                  width="4.8"
                  height="11"
                  rx="2"
                  fill={idx === 3 ? '#fb923c' : '#38bdf8'}
                  stroke="#f8fafc"
                  strokeWidth="0.6"
                />
                <line
                  x1={hx}
                  y1={122 + magOsc * 2.5}
                  x2={hx + magOsc * 2.2}
                  y2={116 + magOsc * 1.5}
                  stroke="#fde047"
                  strokeWidth="1.1"
                />
              </g>
            ))}
            <path
              d={`M 142 ${114 + magOsc * 1.4} Q 190 ${110 + magOsc * 1.2} 264 118`}
              fill="rgba(251, 146, 160, 0.36)"
              stroke="#fda4af"
              strokeWidth="1.5"
              strokeLinecap="round"
            />

            {/* Cochlear Nerve Trunk exiting rightward through Modiolus */}
            <path
              d="M 154 137 Q 225 142 292 124 L 414 124 M 178 137 Q 235 140 292 127 L 414 127 M 212 136 Q 248 138 292 121 L 414 121"
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2.1"
              opacity="0.92"
            />
            {motionEnabled && !magDamaged && [0, 0.33, 0.66].map((offset, idx) => {
              const t = (animT * 0.6 + offset) % 1;
              return <circle key={idx} cx={230 + t * 180} cy={124} r="2.7" fill="#fef08a" />;
            })}

            {/* Crisp Non-Overlapping Medical Callouts */}
            <line x1="126" y1="36" x2="72" y2="20" stroke="#cbd5e1" strokeWidth="1" />
            <text x="68" y="19" textAnchor="end" fill="#e2e8f0" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '骨迷路壁' : 'Bony Capsule'}
            </text>

            <line x1="112" y1="108" x2="54" y2="96" stroke="#c4b5fd" strokeWidth="1" />
            <text x="50" y="99" textAnchor="end" fill="#ddd6fe" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '前庭膜' : "Reissner's"}
            </text>

            <line x1="100" y1="122" x2="54" y2="128" stroke="#fde68a" strokeWidth="1" />
            <text x="50" y="131" textAnchor="end" fill="#fde68a" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '蝸管(內淋巴)' : 'Middle Canal'}
            </text>

            <line x1="118" y1="138" x2="54" y2="165" stroke="#5eead4" strokeWidth="1" />
            <text x="50" y="168" textAnchor="end" fill="#5eead4" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '基底膜' : 'Basilar Mem.'}
            </text>

            <line x1="184" y1="114" x2="314" y2="34" stroke="#fda4af" strokeWidth="1" />
            <text x="318" y="36" fill="#fecdd3" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '蓋膜 (Tectorial)' : 'Tectorial Membrane'}
            </text>

            <line x1="192" y1="128" x2="314" y2="62" stroke="#7dd3fc" strokeWidth="1" />
            <text x="318" y="65" fill="#bae6fd" fontSize="8.3" fontWeight="600">
              {lang === 'zh' ? '柯蒂氏器 (毛細胞)' : 'Organ of Corti'}
            </text>

            <text x="352" y="112" textAnchor="middle" fill="#fde68a" fontSize="8.5" fontWeight="700">
              {lang === 'zh' ? '耳蝸聽神經' : 'Cochlear Nerve'}
            </text>
          </svg>
        )}
      </div>

      {/* Organ of Corti Microscopic Cross-Section Magnifier (3 OHC + 1 IHC + Tunnel of Corti + Tectorial Membrane) */}
      <div
        style={{
          borderRadius: '8px',
          background: '#070d18',
          border: `1px solid ${magDamaged ? 'rgba(248, 113, 113, 0.45)' : 'rgba(56, 189, 248, 0.28)'}`,
          padding: '7px 9px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '4px',
            gap: '8px',
            flexWrap: 'nowrap',
            minHeight: '20px',
          }}
        >
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '10.8px',
              fontWeight: 700,
              color: magDamaged ? '#fca5a5' : '#7dd3fc',
              minWidth: 0,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <Microscope size={13} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {lang === 'zh' ? '顯微放大：柯蒂氏器橫切面' : 'Micro-View: Organ of Corti'}
            </span>
          </span>
          <span
            className="mono"
            data-testid="corti-2d-status"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              flexShrink: 0,
              whiteSpace: 'nowrap',
              padding: '2px 7px',
              borderRadius: '999px',
              fontSize: '10px',
              background: magDamaged
                ? 'rgba(127, 29, 29, 0.35)'
                : !motionEnabled
                ? 'rgba(30, 41, 59, 0.7)'
                : 'rgba(15, 23, 42, 0.78)',
              border: `1px solid ${
                magDamaged
                  ? 'rgba(248, 113, 113, 0.45)'
                  : magSparkOn
                  ? 'rgba(253, 224, 71, 0.55)'
                  : 'rgba(148, 163, 184, 0.25)'
              }`,
              color: magDamaged ? '#fca5a5' : !motionEnabled ? '#94a3b8' : '#fef08a',
              transition: 'border-color 180ms ease',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                flexShrink: 0,
                backgroundColor: magDamaged ? '#f87171' : magSparkOn ? '#fde047' : '#64748b',
                boxShadow: !magDamaged && magSparkOn ? '0 0 6px rgba(253, 224, 71, 0.85)' : 'none',
                transition: 'background-color 180ms ease, box-shadow 180ms ease',
              }}
            />
            {magDamaged
              ? lang === 'zh'
                ? '纖毛受損 · 無訊號'
                : 'Damaged · No Signal'
              : !motionEnabled
              ? lang === 'zh'
                ? '已暫停'
                : 'Paused'
              : lang === 'zh'
              ? '剪力彎曲 → 脈衝'
              : 'Shearing → Firing'}
          </span>
        </div>

        <svg viewBox="0 0 460 176" style={{ width: '100%', height: 'auto', display: 'block' }}>
          <defs>
            <linearGradient id="tectorialGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fb7185" stopOpacity="0.46" />
              <stop offset="55%" stopColor="#f472b6" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.34" />
            </linearGradient>
            <linearGradient id="ohcGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={magDamaged ? '#991b1b' : magSparkOn ? '#38bdf8' : '#334155'} />
              <stop offset="100%" stopColor={magDamaged ? '#450a0a' : magSparkOn ? '#0369a1' : '#1e293b'} />
            </linearGradient>
            <linearGradient id="ihcGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={magDamaged ? '#b91c1c' : magSparkOn ? '#fb923c' : '#475569'} />
              <stop offset="100%" stopColor={magDamaged ? '#7f1d1d' : magSparkOn ? '#c2410c' : '#1e293b'} />
            </linearGradient>
            <linearGradient id="bmFibrousGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#5eead4" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#0f766e" stopOpacity="0.32" />
            </linearGradient>
          </defs>

          {/* Basilar Membrane below (fibrous layered band flexing with wave) */}
          <path
            d={`M 26 ${128 + magOsc * 3.2} Q 195 ${126 + magOsc * 4.2} 434 ${128 + magOsc * 1.4} L 434 ${144 + magOsc * 1.4} Q 195 ${142 + magOsc * 4.2} 26 ${144 + magOsc * 3.2} Z`}
            fill="url(#bmFibrousGrad)"
            stroke="#2dd4bf"
            strokeWidth="1.2"
          />
          <path
            d={`M 32 ${136 + magOsc * 3.2} Q 195 ${134 + magOsc * 4.2} 428 ${136 + magOsc * 1.4}`}
            fill="none"
            stroke="#99f6e4"
            strokeOpacity="0.45"
            strokeDasharray="6 4"
            strokeWidth="0.9"
          />

          {/* Deiters' Supporting Cells + Triangular Tunnel of Corti */}
          <path
            d={`M 74 ${128 + magOsc * 3.2} C 88 ${110 + magOsc * 3.2}, 94 ${78 + magOsc * 3.2}, 102 ${68 + magOsc * 3.2} L 204 ${68 + magOsc * 3.2} C 216 ${86 + magOsc * 3.0}, 224 ${114 + magOsc * 3.0}, 240 ${114 + magOsc * 2.6} C 250 ${114 + magOsc * 2.6}, 258 ${86 + magOsc * 2.6}, 266 ${66 + magOsc * 2.3} L 298 ${66 + magOsc * 2.3} C 308 ${92 + magOsc * 2.0}, 324 ${114 + magOsc * 1.8}, 344 ${128 + magOsc * 1.6} Z`}
            fill="rgba(56, 189, 248, 0.13)"
            stroke="rgba(125, 211, 252, 0.42)"
            strokeWidth="1.1"
          />
          {/* Inner triangular Tunnel of Corti */}
          <polygon
            points={`218,${124 + magOsc * 3.0} 238,${74 + magOsc * 2.8} 258,${124 + magOsc * 2.6}`}
            fill="#070d18"
            stroke="rgba(125, 211, 252, 0.55)"
            strokeWidth="1.2"
          />
          <text x="238" y={102 + magOsc * 2.5} textAnchor="middle" fill="#cbd5e1" fontSize="7.4" fontWeight="600">
            {lang === 'zh' ? '隧道' : 'Tunnel'}
          </text>

          {/* 3 Sculpted Outer Hair Cells (OHC x3) */}
          {outerHairCellsX.map((hx, idx) => {
            const cy = 58 + magOsc * 3.0;
            const bendTip = magDamaged ? 11 : magOsc * 9.0;
            const dotT = (animT * 0.65 + idx * 0.28) % 1;
            const axX0 = hx;
            const axY0 = cy + 36;
            const axX1 = 236;
            const axY1 = 123 + magOsc * 2.8;
            const axX2 = 428;
            const axY2 = 132;
            const px = (1 - dotT) * (1 - dotT) * axX0 + 2 * (1 - dotT) * dotT * axX1 + dotT * dotT * axX2;
            const py = (1 - dotT) * (1 - dotT) * axY0 + 2 * (1 - dotT) * dotT * axY1 + dotT * dotT * axY2;

            return (
              <g key={hx}>
                {/* Afferent nerve fiber routed neatly along basilar roof */}
                <path
                  d={`M ${axX0} ${axY0} Q ${axX1} ${axY1} ${axX2} ${axY2}`}
                  fill="none"
                  stroke={magDamaged ? '#475569' : '#f59e0b'}
                  strokeWidth="1.4"
                  opacity={magDamaged ? 0.45 : 0.9}
                />
                {magSparkOn && <circle cx={px} cy={py} r="2.3" fill="#fef08a" />}

                {/* Flask-shaped OHC body */}
                <rect
                  x={hx - 9}
                  y={cy}
                  width="18"
                  height="36"
                  rx="8.5"
                  fill="url(#ohcGrad)"
                  stroke={magDamaged ? '#f87171' : '#5eead4'}
                  strokeWidth="1.25"
                />
                <ellipse cx={hx} cy={cy + 25} rx="4.2" ry="5" fill="rgba(15, 23, 42, 0.55)" stroke="rgba(186, 230, 253, 0.45)" strokeWidth="0.7" />

                {/* 4 Graduated Stereocilia touching Tectorial Membrane */}
                {[-5, -1.7, 1.7, 5].map((ox, ci) => {
                  const baseTop = cy;
                  const tipY = magDamaged ? baseTop - 5 + ci : 37 + magOsc * 1.4 - ci * 1.1;
                  const tipX = hx + ox + (magDamaged ? (ci % 2 === 0 ? 7 : -5) : bendTip * (0.75 + ci * 0.1));
                  return (
                    <path
                      key={ci}
                      d={`M ${hx + ox} ${baseTop} Q ${hx + ox + bendTip * 0.25} ${(baseTop + tipY) * 0.5} ${tipX} ${tipY}`}
                      fill="none"
                      stroke={magDamaged ? '#f87171' : magSparkOn ? '#fde047' : '#7dd3fc'}
                      strokeWidth="1.7"
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          })}

          {/* 1 Pear-Shaped Inner Hair Cell (IHC x1) */}
          {(() => {
            const cy = 56 + magOsc * 2.4;
            const bendTip = magDamaged ? 8 : magOsc * 8.6;
            const dotT = (animT * 0.72) % 1;
            const px = (1 - dotT) * (1 - dotT) * innerHairCellX + 2 * (1 - dotT) * dotT * 326 + dotT * dotT * 428;
            const py = (1 - dotT) * (1 - dotT) * (cy + 38) + 2 * (1 - dotT) * dotT * 124 + dotT * dotT * 130;
            return (
              <g>
                <path
                  d={`M ${innerHairCellX} ${cy + 38} Q 326 124 428 130`}
                  fill="none"
                  stroke={magDamaged ? '#64748b' : '#fbbf24'}
                  strokeWidth="2.0"
                />
                {magSparkOn && <circle cx={px} cy={py} r="2.7" fill="#fef08a" />}

                {/* Pear-shaped Inner Hair Cell */}
                <path
                  d={`M ${innerHairCellX - 8} ${cy} C ${innerHairCellX - 11} ${cy + 13}, ${innerHairCellX - 13} ${cy + 34}, ${innerHairCellX} ${cy + 39} C ${innerHairCellX + 13} ${cy + 34}, ${innerHairCellX + 11} ${cy + 13}, ${innerHairCellX + 8} ${cy} Z`}
                  fill="url(#ihcGrad)"
                  stroke={magDamaged ? '#f87171' : '#fdba74'}
                  strokeWidth="1.35"
                />
                <ellipse cx={innerHairCellX} cy={cy + 25} rx="4.8" ry="5.5" fill="rgba(15, 23, 42, 0.55)" stroke="rgba(254, 215, 170, 0.5)" strokeWidth="0.8" />

                {[-4.5, -1.5, 1.5, 4.5].map((ox, ci) => {
                  const tipY = 37 + magOsc * 1.4 - ci * 1.1;
                  return (
                    <path
                      key={ci}
                      d={`M ${innerHairCellX + ox} ${cy} Q ${innerHairCellX + ox + bendTip * 0.25} ${(cy + tipY) * 0.5} ${innerHairCellX + ox + bendTip} ${tipY}`}
                      fill="none"
                      stroke={magDamaged ? '#fca5a5' : magSparkOn ? '#fde047' : '#fed7aa'}
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  );
                })}
              </g>
            );
          })()}

          {/* Sculpted Curved Gelatinous Tectorial Membrane above */}
          <path
            d={`M 76 ${35 + magOsc * 1.5} C 70 ${19 + magOsc * 1.4}, 135 ${9 + magOsc * 1.3}, 250 ${13 + magOsc * 1.1} C 332 ${16 + magOsc * 0.8}, 392 ${21 + magOsc * 0.4}, 436 ${11} L 436 ${35} C 392 ${38 + magOsc * 0.6}, 338 ${43 + magOsc * 1.0}, 288 ${40 + magOsc * 1.3} C 228 ${36 + magOsc * 1.4}, 148 ${40 + magOsc * 1.5}, 76 ${35 + magOsc * 1.5} Z`}
            fill="url(#tectorialGrad)"
            stroke="#fda4af"
            strokeWidth="1.3"
          />

          {/* Clear Non-Overlapping Callout Labels & Leaders */}
          <text x="200" y="27.5" textAnchor="middle" fill="#ffe4e6" fontSize="9" fontWeight="700">
            {lang === 'zh' ? '蓋膜（Tectorial Membrane）' : 'Tectorial Membrane'}
          </text>

          <text x="64" y="48" textAnchor="end" fill="#fde047" fontSize="8" fontWeight="600">
            {lang === 'zh' ? '靜纖毛' : 'Stereocilia'}
          </text>
          <line x1="68" y1="45" x2="108" y2="48" stroke="#fde047" strokeWidth="0.9" strokeOpacity="0.65" />

          <text x="72" y="84" textAnchor="end" fill="#bae6fd" fontSize="8.3" fontWeight="600">
            {lang === 'zh' ? '外毛細胞 ×3' : 'OHCs ×3'}
          </text>
          <line x1="75" y1="81" x2="105" y2="79" stroke="#7dd3fc" strokeWidth="0.9" strokeOpacity="0.65" />

          <text x="348" y="80" textAnchor="start" fill="#fed7aa" fontSize="8.3" fontWeight="600">
            {lang === 'zh' ? '內毛細胞 ×1' : 'Inner Hair Cell'}
          </text>
          <line x1="291" y1="78" x2="344" y2="78" stroke="#fdba74" strokeWidth="0.9" strokeOpacity="0.65" />

          <text x="115" y="164" textAnchor="middle" fill="#5eead4" fontSize="8.5" fontWeight="600">
            {lang === 'zh' ? '基底膜（隨行波振動）' : 'Basilar Membrane'}
          </text>
          <line x1="395" y1="133" x2="395" y2="152" stroke="#fde68a" strokeWidth="0.9" strokeOpacity="0.7" />
          <text x="434" y="164" textAnchor="end" fill="#fde68a" fontSize="8.5" fontWeight="700">
            {lang === 'zh' ? '耳蝸聽神經纖維 →' : 'Cochlear Nerve →'}
          </text>
        </svg>
      </div>

      {/* Primary Frequency f1 Slider + Everyday Sounds Mapped onto Basilar Membrane */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '11.5px', color: '#e2e8f0' }}>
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
            aria-label={lang === 'zh' ? '主頻率 f1 滑桿' : 'Primary Frequency f1 Slider'}
            aria-valuetext={`${frequencyHz} Hz`}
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
              aria-label={lang === 'zh' ? '第二頻率 f2 滑桿' : 'Second Frequency f2 Slider'}
              aria-valuetext={`${secondFrequencyHz} Hz`}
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
