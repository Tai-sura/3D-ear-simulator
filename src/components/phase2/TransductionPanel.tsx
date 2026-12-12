import React, { useEffect, useRef, useState } from 'react';
import { Eye, Pause, Play, Sparkles, Zap } from 'lucide-react';
import { CameraPresetId, EarPartId, Language } from '../../data/earAnatomy';
import {
  BIOLOGY_TRANSDUCTION_STEPS,
  PHYSICS_TRANSDUCTION_STEPS,
  PathologyId,
  TransductionStageType,
} from '../../data/phase2Data';
import type { SinglePulseState } from '../../three/EarSceneManager';
import { BALANCE_AXES, type BalanceAxis } from '../../data/guidedTourData';

interface TransductionPanelProps {
  lang: Language;
  frequencyHz: number;
  soundDb: number;
  pressureGain: number;
  pathology: PathologyId;
  motionEnabled: boolean;
  teachMode?: boolean;
  pulseState?: SinglePulseState;
  exaggeratedMotion?: boolean;
  balanceAxis?: BalanceAxis;
  onToggleExaggeratedMotion?: () => void;
  onTriggerSinglePulse?: () => void;
  onChangeBalanceAxis?: (axis: BalanceAxis) => void;
  onHighlightParts: (ids: EarPartId[], preset?: CameraPresetId) => void;
}

const STAGE_BADGE: Record<
  TransductionStageType,
  { zh: string; en: string; bg: string; color: string; border: string }
> = {
  acoustic: {
    zh: '聲波 Acoustic',
    en: 'Acoustic Wave',
    bg: 'rgba(56, 189, 248, 0.16)',
    color: '#7dd3fc',
    border: 'rgba(56, 189, 248, 0.4)',
  },
  mechanical: {
    zh: '機械振動 Mechanical',
    en: 'Mechanical',
    bg: 'rgba(251, 191, 36, 0.16)',
    color: '#fde68a',
    border: 'rgba(251, 191, 36, 0.45)',
  },
  fluid: {
    zh: '液體波動 Fluid',
    en: 'Fluid Wave',
    bg: 'rgba(45, 212, 191, 0.16)',
    color: '#5eead4',
    border: 'rgba(45, 212, 191, 0.4)',
  },
  electrical: {
    zh: '電訊號 Electrical',
    en: 'Electrical Impulse',
    bg: 'rgba(167, 139, 250, 0.2)',
    color: '#ddd6fe',
    border: 'rgba(167, 139, 250, 0.48)',
  },
};

export const TransductionPanel: React.FC<TransductionPanelProps> = ({
  lang,
  frequencyHz,
  soundDb,
  pressureGain,
  pathology,
  motionEnabled,
  teachMode = false,
  pulseState,
  exaggeratedMotion = true,
  balanceAxis = 'none',
  onToggleExaggeratedMotion,
  onTriggerSinglePulse,
  onChangeBalanceAxis,
  onHighlightParts,
}) => {
  const [syllabusTrack, setSyllabusTrack] = useState<'physics' | 'biology'>('physics');
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const [revealedInTeach, setRevealedInTeach] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const steps = syllabusTrack === 'physics' ? PHYSICS_TRANSDUCTION_STEPS : BIOLOGY_TRANSDUCTION_STEPS;
  const activeStep = steps[Math.min(stepIdx, steps.length - 1)];
  const focusStage: TransductionStageType =
    pulseState?.active && pulseState.stage ? pulseState.stage : activeStep.stageType;

  useEffect(() => {
    onHighlightParts(activeStep.highlightParts, activeStep.cameraPreset);
    setRevealedInTeach(false);
  }, [activeStep, onHighlightParts]);

  useEffect(() => {
    if (!autoPlay) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % steps.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [autoPlay, steps.length]);

  useEffect(() => {
    setStepIdx(0);
  }, [syllabusTrack]);

  // Live 3-channel oscilloscope: Sound Pressure -> Mechanical Vibration -> Electrical Nerve Impulses
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      if (motionEnabled) {
        phase += dt * 3.8;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 440;
      const cssH = canvas.clientHeight || 190;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#070c16';
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      for (let g = 1; g <= 5; g++) {
        const gx = (cssW * g) / 6;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, cssH);
        ctx.stroke();
      }
      const rowH = cssH / 3;
      for (let r = 1; r < 3; r++) {
        ctx.beginPath();
        ctx.moveTo(0, rowH * r);
        ctx.lineTo(cssW, rowH * r);
        ctx.stroke();
      }

      const dbNorm = Math.max(0.25, Math.min(1.0, (soundDb - 20) / 80));
      const cycles = 2.0 + 4.5 * ((Math.log10(frequencyHz) - 2.0) / 1.9);
      const mechGain =
        pathology === 'conductiveLoss'
          ? 0.18
          : pathology === 'blockedEustachian'
          ? 0.28
          : pathology === 'boneConduction'
          ? 0.12
          : Math.min(1.15, (pressureGain / 26) * 0.96);
      const nihlAtten = pathology === 'nihl' && frequencyHz > 2500 ? 0.16 : 1.0;
      const elecStrength =
        (pathology === 'conductiveLoss'
          ? 0.22
          : pathology === 'blockedEustachian'
          ? 0.34
          : pathology === 'boneConduction'
          ? 0.92
          : 1.0) *
        nihlAtten *
        dbNorm;

      const labels: { stage: TransductionStageType; yMid: number; color: string; title: string }[] = [
        {
          stage: 'acoustic',
          yMid: rowH * 0.5,
          color: '#38bdf8',
          title: lang === 'zh' ? '① 聲波氣壓 ΔP(t)' : '1. Acoustic ΔP(t)',
        },
        {
          stage: 'mechanical',
          yMid: rowH * 1.5,
          color: '#fbbf24',
          title: lang === 'zh' ? `② 聽小骨機械振動 (${pressureGain.toFixed(1)}×)` : `2. Mechanical (${pressureGain.toFixed(1)}×)`,
        },
        {
          stage: 'electrical',
          yMid: rowH * 2.5,
          color: '#34d399',
          title: lang === 'zh' ? '③ 聽神經電訊號脈衝' : '3. Electrical Nerve Impulses',
        },
      ];

      const activeRowIdx =
        focusStage === 'acoustic' ? 0 : focusStage === 'mechanical' || focusStage === 'fluid' ? 1 : 2;
      ctx.fillStyle =
        activeRowIdx === 0
          ? 'rgba(56, 189, 248, 0.08)'
          : activeRowIdx === 1
          ? 'rgba(251, 191, 36, 0.08)'
          : 'rgba(52, 211, 153, 0.08)';
      ctx.fillRect(0, activeRowIdx * rowH, cssW, rowH);

      ctx.save();
      ctx.globalAlpha = activeRowIdx === 0 ? 1.0 : 0.48;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = activeRowIdx === 0 ? 2.4 : 1.5;
      ctx.beginPath();
      for (let x = 0; x <= cssW; x += 2) {
        const u = x / cssW;
        const y = labels[0].yMid - Math.sin(u * Math.PI * 2 * cycles - phase) * (rowH * 0.31 * dbNorm);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = activeRowIdx === 1 ? 1.0 : 0.48;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = activeRowIdx === 1 ? 2.5 : 1.6;
      ctx.beginPath();
      for (let x = 0; x <= cssW; x += 2) {
        const u = x / cssW;
        const amp = rowH * 0.34 * dbNorm * mechGain;
        const y = labels[1].yMid - Math.sin(u * Math.PI * 2 * cycles - phase + 0.35) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = activeRowIdx === 2 ? 1.0 : 0.48;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = activeRowIdx === 2 ? 2.3 : 1.5;
      ctx.beginPath();
      const spikeCount = Math.max(2, Math.round(3 + elecStrength * 8));
      for (let x = 0; x <= cssW; x += 1.5) {
        const u = (x / cssW + (motionEnabled ? phase * 0.04 : 0)) % 1.0;
        const pos = u * spikeCount;
        const frac = pos - Math.floor(pos);
        let spike = 0;
        if (frac < 0.14) {
          spike = Math.sin((frac / 0.14) * Math.PI);
        } else if (frac < 0.24) {
          spike = -0.26 * Math.sin(((frac - 0.14) / 0.1) * Math.PI);
        }
        const y = labels[2].yMid + rowH * 0.20 - spike * (rowH * 0.50 * Math.max(0.15, elecStrength));
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Traveling sync scanline showing phase handoff across channels
      const scanX = ((phase * 28) % cssW + cssW) % cssW;
      ctx.strokeStyle = pulseState?.active ? 'rgba(253, 224, 71, 0.55)' : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = pulseState?.active ? 1.6 : 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(scanX, 0);
      ctx.lineTo(scanX, cssH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '600 10.5px Inter, sans-serif';
      for (let idx = 0; idx < labels.length; idx++) {
        const lb = labels[idx];
        ctx.globalAlpha = idx === activeRowIdx ? 1.0 : 0.65;
        ctx.fillStyle = lb.color;
        ctx.fillText(lb.title, 8, lb.yMid - rowH * 0.26);
      }
      ctx.globalAlpha = 1.0;
      ctx.restore();

      if (motionEnabled) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [frequencyHz, soundDb, pressureGain, pathology, motionEnabled, lang, focusStage, pulseState?.active]);

  const showDetails = !teachMode || revealedInTeach;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Zap size={16} color="#38bdf8" />
          <h2 style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc' }}>
            {lang === 'zh' ? '① 聽覺訊號三態轉換示範' : '1. Sound → Mechanical → Electrical Transduction'}
          </h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div
            style={{
              display: 'flex',
              background: 'rgba(15, 23, 42, 0.85)',
              borderRadius: '6px',
              padding: '2px',
              border: '1px solid rgba(148, 163, 184, 0.2)',
            }}
          >
            {(['physics', 'biology'] as const).map((track) => (
              <button
                key={track}
                onClick={() => {
                  setAutoPlay(false);
                  setSyllabusTrack(track);
                }}
                style={{
                  padding: '3px 9px',
                  borderRadius: '4px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  border: 'none',
                  fontWeight: syllabusTrack === track ? 600 : 400,
                  color: syllabusTrack === track ? '#060a12' : '#cbd5e1',
                  background: syllabusTrack === track ? '#38bdf8' : 'transparent',
                }}
              >
                {track === 'physics'
                  ? lang === 'zh'
                    ? '物理 6 步'
                    : 'Physics (6)'
                  : lang === 'zh'
                  ? '生物 9 步'
                  : 'Biology (9)'}
              </button>
            ))}
          </div>

          <button
            onClick={() => setAutoPlay((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: autoPlay ? '#fef3c7' : '#e2e8f0',
              background: autoPlay ? 'rgba(217, 119, 6, 0.35)' : 'rgba(15, 23, 42, 0.75)',
              border: `1px solid ${autoPlay ? 'rgba(251, 191, 36, 0.55)' : 'rgba(148, 163, 184, 0.25)'}`,
            }}
          >
            {autoPlay ? <Pause size={12} /> : <Play size={12} />}
            <span>{autoPlay ? (lang === 'zh' ? '暫停步驟' : 'Pause') : lang === 'zh' ? '自動播步驟' : 'Auto-Step'}</span>
          </button>
        </div>
      </div>

      {/* Single-Pulse 4-Color Relay + Exaggerated Teaching Amplitude Strip */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
        <button
          onClick={() => onTriggerSinglePulse?.()}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            padding: '5px 10px',
            borderRadius: '6px',
            fontSize: '11px',
            fontWeight: 700,
            cursor: 'pointer',
            color: pulseState?.active ? '#060a12' : '#fef08a',
            background: pulseState?.active
              ? 'linear-gradient(90deg, #38bdf8, #fbbf24, #2dd4bf, #fde047)'
              : 'rgba(217, 119, 6, 0.26)',
            border: '1px solid rgba(251, 191, 36, 0.55)',
          }}
        >
          <Zap size={12} />
          <span>
            {pulseState?.active
              ? lang === 'zh'
                ? '能量脈衝追蹤中…'
                : 'Tracing Pulse...'
              : lang === 'zh'
              ? '發射單發脈衝（四色追蹤）'
              : 'Fire Single Pulse Trace'}
          </span>
        </button>

        {onToggleExaggeratedMotion && (
          <button
            onClick={onToggleExaggeratedMotion}
            style={{
              padding: '4px 8px',
              borderRadius: '5px',
              fontSize: '10.5px',
              cursor: 'pointer',
              color: exaggeratedMotion ? '#5eead4' : '#94a3b8',
              background: exaggeratedMotion ? 'rgba(13, 148, 136, 0.28)' : 'rgba(15, 23, 42, 0.65)',
              border: `1px solid ${exaggeratedMotion ? 'rgba(45, 212, 191, 0.5)' : 'rgba(148, 163, 184, 0.2)'}`,
            }}
          >
            {lang === 'zh'
              ? exaggeratedMotion
                ? '放大振動幅度：開'
                : '放大振動幅度：關'
              : exaggeratedMotion
              ? 'Exaggerate Vibration: On'
              : 'Exaggerate Vibration: Off'}
          </button>
        )}
      </div>

      {/* 4-Stage Live Energy Relay Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '4px' }}>
        {(['acoustic', 'mechanical', 'fluid', 'electrical'] as TransductionStageType[]).map((st, idx) => {
          const b = STAGE_BADGE[st];
          const isLit = focusStage === st;
          const shortTxt =
            st === 'acoustic'
              ? lang === 'zh'
                ? '① 聲波'
                : '1. Sound'
              : st === 'mechanical'
              ? lang === 'zh'
                ? '② 機械'
                : '2. Mech'
              : st === 'fluid'
              ? lang === 'zh'
                ? '③ 液體'
                : '3. Fluid'
              : lang === 'zh'
              ? '④ 電→腦'
              : '4. Brain';
          return (
            <div
              key={idx}
              className="mono"
              style={{
                textAlign: 'center',
                padding: '4px 3px',
                borderRadius: '5px',
                fontSize: '10px',
                fontWeight: isLit ? 700 : 500,
                color: isLit ? b.color : '#64748b',
                background: isLit ? b.bg : 'rgba(15, 23, 42, 0.55)',
                border: `1px solid ${isLit ? b.border : 'rgba(148, 163, 184, 0.14)'}`,
                transition: 'all 150ms ease',
              }}
            >
              {shortTxt}
            </div>
          );
        })}
      </div>

      {/* Live 3-Channel Signal Oscilloscope */}
      <div
        style={{
          borderRadius: '8px',
          overflow: 'hidden',
          border: '1px solid rgba(56, 189, 248, 0.24)',
          background: '#070c16',
        }}
      >
        <canvas
          ref={canvasRef}
          aria-label={lang === 'zh' ? '聲波轉機械振動與電訊號三通道示波器' : '3-channel acoustic, mechanical and electrical oscilloscope'}
          style={{ width: '100%', height: '188px', display: 'block' }}
        />
      </div>

      {/* Active Step Spotlight (with Teach-Mode Ask-First Hide/Reveal) */}
      <div
        style={{
          padding: '11px 12px',
          borderRadius: '8px',
          background: 'rgba(14, 116, 144, 0.16)',
          border: '1px solid rgba(56, 189, 248, 0.35)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px', gap: '6px' }}>
          <span
            className="mono"
            style={{
              fontSize: '10px',
              padding: '2px 7px',
              borderRadius: '4px',
              background: STAGE_BADGE[activeStep.stageType].bg,
              color: STAGE_BADGE[activeStep.stageType].color,
              border: `1px solid ${STAGE_BADGE[activeStep.stageType].border}`,
            }}
          >
            {activeStep.energyTag[lang]}
          </span>
          <span className="mono" style={{ fontSize: '10.5px', color: '#94a3b8' }}>
            STEP {activeStep.index} / {steps.length}
          </span>
        </div>

        <h3 style={{ fontSize: '13.5px', fontWeight: 700, color: '#f8fafc', marginBottom: '4px' }}>
          {showDetails
            ? activeStep.title[lang]
            : lang === 'zh'
            ? `步驟 ${activeStep.index}（投影提問中：觀察左側高亮構造…）`
            : `Step ${activeStep.index} (Ask class about highlighted 3D structure...)`}
        </h3>

        {showDetails ? (
          <p style={{ fontSize: '12px', lineHeight: 1.55, color: '#cbd5e1' }}>
            {activeStep.detail[lang]}
          </p>
        ) : (
          <button
            onClick={() => setRevealedInTeach(true)}
            style={{
              marginTop: '4px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '5px',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
              color: '#060a12',
              background: '#fbbf24',
              border: 'none',
            }}
          >
            <Eye size={12} />
            <span>{lang === 'zh' ? '揭示此步名稱與機制' : 'Reveal Step & Mechanism'}</span>
          </button>
        )}
      </div>

      {/* Interactive Step Timeline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        {steps.map((st, idx) => {
          const isCur = idx === stepIdx;
          const badge = STAGE_BADGE[st.stageType];
          const masked = teachMode && idx > stepIdx && !revealedInTeach;
          return (
            <button
              key={st.id}
              onClick={() => {
                setAutoPlay(false);
                setStepIdx(idx);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                textAlign: 'left',
                padding: '7px 10px',
                borderRadius: '7px',
                cursor: 'pointer',
                background: isCur ? 'rgba(14, 116, 144, 0.35)' : 'rgba(15, 23, 42, 0.48)',
                border: `1px solid ${isCur ? 'rgba(56, 189, 248, 0.65)' : 'rgba(148, 163, 184, 0.14)'}`,
                color: isCur ? '#f8fafc' : '#cbd5e1',
              }}
            >
              <span style={{ fontSize: '12px', fontWeight: isCur ? 600 : 400 }}>
                {masked ? `${st.index}. ???` : st.title[lang]}
              </span>
              <span
                className="mono"
                style={{
                  fontSize: '9.5px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  whiteSpace: 'nowrap',
                  background: badge.bg,
                  color: badge.color,
                  border: `1px solid ${badge.border}`,
                }}
              >
                {badge[lang]}
              </span>
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          fontSize: '11px',
          color: '#94a3b8',
          padding: '6px 8px',
          borderRadius: '6px',
          background: 'rgba(15, 23, 42, 0.45)',
        }}
      >
        <Sparkles size={13} color="#fde047" />
        <span>
          {lang === 'zh'
            ? '觀察左側 3D 聽神經：藍色聲波與黃色電脈衝球會隨步驟、大腦顳葉亮光與病理即時連動。'
            : 'Watch the 3D auditory nerve & temporal lobe: glowing action potentials spark into the auditory cortex.'}
        </span>
      </div>

      {/* Interactive 3-Axis Semicircular Canal Balance System Contrast */}
      {onChangeBalanceAxis && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
            <span style={{ fontSize: '11.2px', fontWeight: 700, color: '#7dd3fc' }}>
              {lang === 'zh' ? '平衡系統對照：三軸轉頭 × 半規管（非聽覺）' : 'Balance Contrast: 3-Axis Semicircular Canals'}
            </span>
            {balanceAxis !== 'none' && (
              <button
                onClick={() => onChangeBalanceAxis('none')}
                style={{
                  fontSize: '10px',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  background: 'rgba(30, 41, 59, 0.9)',
                  color: '#cbd5e1',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                }}
              >
                {lang === 'zh' ? '關閉' : 'Off'}
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {BALANCE_AXES.map((ax) => {
              const active = balanceAxis === ax.id;
              return (
                <button
                  key={ax.id}
                  onClick={() => onChangeBalanceAxis(active ? 'none' : ax.id)}
                  style={{
                    flex: '1 1 0',
                    minWidth: '90px',
                    padding: '4px 6px',
                    borderRadius: '5px',
                    fontSize: '10.5px',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    color: active ? '#060a12' : '#cbd5e1',
                    background: active ? ax.color : 'rgba(15, 23, 42, 0.8)',
                    border: `1px solid ${active ? ax.color : 'rgba(148, 163, 184, 0.22)'}`,
                  }}
                >
                  {ax.title[lang].split('（')[0].split(' (')[0]}
                </button>
              );
            })}
          </div>
          {balanceAxis !== 'none' && (
            <div style={{ fontSize: '10.6px', lineHeight: 1.45, color: '#bae6fd' }}>
              {BALANCE_AXES.find((a) => a.id === balanceAxis)?.detail[lang]}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
