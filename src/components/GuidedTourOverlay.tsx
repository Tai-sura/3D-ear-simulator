import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  GripHorizontal,
  Languages,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Language } from '../data/earAnatomy';
import type { EustachianPressureMode } from '../data/phase2Data';
import { GUIDED_TOUR_STAGES, type TourStage } from '../data/guidedTourData';

interface GuidedTourOverlayProps {
  lang: Language;
  stageIndex: number;
  playing: boolean;
  stageProgress: number;
  voiceEnabled: boolean;
  eustachianMode?: EustachianPressureMode;
  compact?: boolean;
  onTogglePlay: () => void;
  onPrevStage: () => void;
  onNextStage: () => void;
  onSelectStage: (idx: number) => void;
  onToggleVoice: () => void;
  onChangeEustachianMode?: (mode: EustachianPressureMode) => void;
  onClose: () => void;
}

function renderHighlightedText(text: string, keywords: string[], variant: 'primary' | 'secondary' = 'primary') {
  if (keywords.length === 0) return text;
  const escaped = keywords
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(re);
  const hlColor = variant === 'primary' ? '#fde68a' : '#bae6fd';
  const hlBg = variant === 'primary' ? 'rgba(251, 191, 36, 0.14)' : 'rgba(56, 189, 248, 0.14)';
  return parts.map((chunk, i) => {
    const isHit = keywords.some((k) => k.toLowerCase() === chunk.toLowerCase());
    if (!isHit) return <React.Fragment key={i}>{chunk}</React.Fragment>;
    return (
      <span
        key={i}
        style={{
          color: hlColor,
          fontWeight: variant === 'primary' ? 700 : 600,
          background: hlBg,
          padding: '0 3px',
          borderRadius: '3px',
        }}
      >
        {chunk}
      </span>
    );
  });
}

export const GuidedTourOverlay: React.FC<GuidedTourOverlayProps> = ({
  lang,
  stageIndex,
  playing,
  stageProgress,
  voiceEnabled,
  eustachianMode = 'ascentOutward',
  compact = false,
  onTogglePlay,
  onPrevStage,
  onNextStage,
  onSelectStage,
  onToggleVoice,
  onChangeEustachianMode,
  onClose,
}) => {
  const stage: TourStage = GUIDED_TOUR_STAGES[Math.min(stageIndex, GUIDED_TOUR_STAGES.length - 1)];
  const totalPct = ((stageIndex + Math.max(0, Math.min(1, stageProgress))) / GUIDED_TOUR_STAGES.length) * 100;

  const panelRef = useRef<HTMLDivElement | null>(null);
  const [bilingualSub, setBilingualSub] = useState(true);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  const getClampBounds = useCallback((currentOffset: { x: number; y: number }) => {
    const el = panelRef.current;
    if (!el) {
      return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    }
    const parent = el.offsetParent as HTMLElement | null;
    const elRect = el.getBoundingClientRect();
    const parentRect = parent
      ? parent.getBoundingClientRect()
      : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };

    const baseLeft = elRect.left - currentOffset.x;
    const baseTop = elRect.top - currentOffset.y;
    const margin = 8;

    const rawMinX = parentRect.left + margin - baseLeft;
    const rawMaxX = parentRect.right - margin - (baseLeft + elRect.width);
    const rawMinY = parentRect.top + margin - baseTop;
    const rawMaxY = parentRect.bottom - margin - (baseTop + elRect.height);

    const minX = rawMinX > rawMaxX ? (rawMinX + rawMaxX) / 2 : rawMinX;
    const maxX = rawMinX > rawMaxX ? (rawMinX + rawMaxX) / 2 : rawMaxX;
    const minY = rawMinY > rawMaxY ? (rawMinY + rawMaxY) / 2 : rawMinY;
    const maxY = rawMinY > rawMaxY ? (rawMinY + rawMaxY) / 2 : rawMaxY;

    return { minX, maxX, minY, maxY };
  }, []);

  useEffect(() => {
    const clampToViewport = () => {
      setOffset((prev) => {
        if (prev.x === 0 && prev.y === 0) return prev;
        const b = getClampBounds(prev);
        const nx = Math.min(b.maxX, Math.max(b.minX, prev.x));
        const ny = Math.min(b.maxY, Math.max(b.minY, prev.y));
        if (Math.abs(nx - prev.x) < 0.5 && Math.abs(ny - prev.y) < 0.5) return prev;
        return { x: nx, y: ny };
      });
    };
    clampToViewport();
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, [compact, bilingualSub, stageIndex, getClampBounds]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;

    e.preventDefault();
    const bounds = getClampBounds(offset);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
      ...bounds,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable in synthetic events
    }
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const nx = Math.min(d.maxX, Math.max(d.minX, d.origX + (e.clientX - d.startX)));
    const ny = Math.min(d.maxY, Math.max(d.minY, d.origY + (e.clientY - d.startY)));
    setOffset({ x: nx, y: ny });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    dragRef.current = null;
    setDragging(false);
  };

  const isMoved = Math.abs(offset.x) > 1 || Math.abs(offset.y) > 1;

  return (
    <div
      ref={panelRef}
      data-tour-overlay="true"
      className="glass-panel"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left: '50%',
        transform: `translate(calc(-50% + ${offset.x}px), ${offset.y}px)`,
        ...(compact ? { top: '10px' } : { bottom: '82px' }),
        width: compact ? 'calc(100% - 20px)' : 'min(740px, calc(100% - 350px))',
        zIndex: 28,
        borderRadius: '10px',
        padding: compact ? '9px 11px' : '11px 14px',
        background: 'rgba(6, 12, 24, 0.88)',
        border: dragging ? '1px solid rgba(56, 189, 248, 0.78)' : '1px solid rgba(56, 189, 248, 0.42)',
        boxShadow: dragging ? '0 14px 36px rgba(0, 0, 0, 0.68)' : '0 10px 30px rgba(0, 0, 0, 0.55)',
        cursor: dragging ? 'grabbing' : 'grab',
        touchAction: 'none',
        userSelect: dragging ? 'none' : 'auto',
      }}
    >
      {/* Top Progress Bar */}
      <div
        style={{
          height: '3px',
          borderRadius: '999px',
          background: 'rgba(148, 163, 184, 0.18)',
          overflow: 'hidden',
          marginBottom: '8px',
        }}
      >
        <div
          style={{
            width: `${totalPct}%`,
            height: '100%',
            background: 'linear-gradient(90deg, #38bdf8, #2dd4bf, #fbbf24)',
            transition: 'width 120ms linear',
          }}
        />
      </div>

      {/* Header Row: Stage Badge + Transport Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <span
            data-tour-drag-handle="true"
            title={lang === 'zh' ? '按住拖拉移動位置（雙擊重設）' : 'Drag to move (double-click to reset)'}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setOffset({ x: 0, y: 0 });
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '2px 4px',
              borderRadius: '4px',
              color: dragging ? '#38bdf8' : '#64748b',
              background: dragging ? 'rgba(56, 189, 248, 0.16)' : 'rgba(15, 23, 42, 0.55)',
              border: `1px solid ${dragging ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 163, 184, 0.2)'}`,
              cursor: dragging ? 'grabbing' : 'grab',
            }}
          >
            <GripHorizontal size={14} />
          </span>
          <span
            className="mono"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '10.5px',
              fontWeight: 700,
              color: '#38bdf8',
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              borderRadius: '5px',
              padding: '2px 7px',
            }}
          >
            <Sparkles size={11} />
            {stage.badge[lang]}
          </span>
          <span style={{ fontSize: compact ? '12.5px' : '13.5px', fontWeight: 700, color: '#f8fafc' }}>
            {stage.title[lang]}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button
            onClick={onPrevStage}
            title={lang === 'zh' ? '上一段' : 'Previous Stage'}
            style={{
              padding: '4px 6px',
              borderRadius: '5px',
              cursor: 'pointer',
              background: 'rgba(15, 23, 42, 0.75)',
              border: '1px solid rgba(148, 163, 184, 0.24)',
              color: '#cbd5e1',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <ChevronLeft size={13} />
          </button>

          <button
            onClick={onTogglePlay}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              borderRadius: '5px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              color: playing ? '#ecfeff' : '#fde68a',
              background: playing ? 'rgba(13, 148, 136, 0.48)' : 'rgba(217, 119, 6, 0.30)',
              border: `1px solid ${playing ? 'rgba(45, 212, 191, 0.65)' : 'rgba(251, 191, 36, 0.5)'}`,
            }}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            <span>{playing ? (lang === 'zh' ? '暫停' : 'Pause') : lang === 'zh' ? '繼續' : 'Play'}</span>
          </button>

          <button
            onClick={onNextStage}
            title={lang === 'zh' ? '下一段' : 'Next Stage'}
            style={{
              padding: '4px 6px',
              borderRadius: '5px',
              cursor: 'pointer',
              background: 'rgba(15, 23, 42, 0.75)',
              border: '1px solid rgba(148, 163, 184, 0.24)',
              color: '#cbd5e1',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <ChevronRight size={13} />
          </button>

          <button
            onClick={onToggleVoice}
            title={lang === 'zh' ? '廣東話真人旁白開關' : 'Studio English Voiceover'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 7px',
              borderRadius: '5px',
              fontSize: '10.5px',
              cursor: 'pointer',
              color: voiceEnabled ? '#5eead4' : '#94a3b8',
              background: voiceEnabled ? 'rgba(13, 148, 136, 0.28)' : 'rgba(15, 23, 42, 0.7)',
              border: `1px solid ${voiceEnabled ? 'rgba(45, 212, 191, 0.45)' : 'rgba(148, 163, 184, 0.2)'}`,
            }}
          >
            {voiceEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
            <span>{lang === 'zh' ? '粵語旁白' : 'EN Voice'}</span>
          </button>

          <button
            data-tour-bilingual-toggle="true"
            onClick={() => setBilingualSub((v) => !v)}
            title={lang === 'zh' ? '切換顯示中／英雙語對照字幕' : 'Toggle Bilingual ZH/EN Subtitles'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 7px',
              borderRadius: '5px',
              fontSize: '10.5px',
              cursor: 'pointer',
              color: bilingualSub ? '#7dd3fc' : '#94a3b8',
              background: bilingualSub ? 'rgba(14, 116, 144, 0.28)' : 'rgba(15, 23, 42, 0.7)',
              border: `1px solid ${bilingualSub ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 163, 184, 0.2)'}`,
            }}
          >
            <Languages size={12} />
            <span>{lang === 'zh' ? '雙語字幕' : 'ZH/EN'}</span>
          </button>

          {isMoved && (
            <button
              data-tour-reset-pos="true"
              onClick={() => setOffset({ x: 0, y: 0 })}
              title={lang === 'zh' ? '重設導覽視窗位置' : 'Reset tour panel position'}
              style={{
                padding: '4px 6px',
                borderRadius: '5px',
                cursor: 'pointer',
                background: 'rgba(15, 23, 42, 0.75)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#38bdf8',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <RotateCcw size={12} />
            </button>
          )}

          <button
            onClick={onClose}
            title={lang === 'zh' ? '退出導覽（拖曳畫面亦可自由檢視）' : 'Exit Tour'}
            style={{
              padding: '4px 6px',
              borderRadius: '5px',
              cursor: 'pointer',
              background: 'rgba(15, 23, 42, 0.75)',
              border: '1px solid rgba(148, 163, 184, 0.24)',
              color: '#cbd5e1',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Subtitles with DSE Keywords Highlighted (Primary + Corresponding ZH/EN Bilingual Track) */}
      <p
        style={{
          fontSize: compact ? '11.5px' : '12.5px',
          lineHeight: 1.5,
          color: '#e2e8f0',
          marginBottom: bilingualSub ? '4px' : '7px',
        }}
      >
        {renderHighlightedText(stage.subtitle[lang], stage.keywords[lang], 'primary')}
      </p>
      {bilingualSub && (
        <p
          data-tour-secondary-subtitle="true"
          style={{
            fontSize: compact ? '10.5px' : '11.5px',
            lineHeight: 1.45,
            color: '#94a3b8',
            paddingTop: '4px',
            marginBottom: '7px',
            borderTop: '1px solid rgba(148, 163, 184, 0.14)',
          }}
        >
          {renderHighlightedText(
            stage.subtitle[lang === 'zh' ? 'en' : 'zh'],
            stage.keywords[lang === 'zh' ? 'en' : 'zh'],
            'secondary'
          )}
        </p>
      )}

      {/* Stage 4 Interactive Eardrum Pressure State Switcher */}
      {stage.id === 'eustachian' && onChangeEustachianMode && (
        <div
          data-tour-eustachian-bar="true"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            flexWrap: 'wrap',
            marginBottom: '7px',
            padding: '5px 8px',
            borderRadius: '6px',
            background: 'rgba(15, 23, 42, 0.72)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
            {(
              [
                {
                  id: 'ascentOutward' as const,
                  zh: '外凸（中耳正壓）',
                  en: 'Bulge Out (+P)',
                  accent: '#fb923c',
                },
                {
                  id: 'fluDescentInward' as const,
                  zh: '內陷（中耳負壓）',
                  en: 'Retract In (-P)',
                  accent: '#60a5fa',
                },
                {
                  id: 'equalized' as const,
                  zh: '吞嚥平衡',
                  en: 'Swallow & Equalize',
                  accent: '#2dd4bf',
                },
              ] as const
            ).map((opt) => {
              const sel = eustachianMode === opt.id;
              return (
                <button
                  key={opt.id}
                  data-eustachian-btn={opt.id}
                  onClick={() => onChangeEustachianMode(opt.id)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    fontSize: '10.5px',
                    fontWeight: sel ? 700 : 500,
                    cursor: 'pointer',
                    color: sel ? '#060a12' : '#e2e8f0',
                    background: sel ? opt.accent : 'rgba(15, 23, 42, 0.85)',
                    border: `1px solid ${sel ? opt.accent : `${opt.accent}66`}`,
                  }}
                >
                  {opt[lang]}
                </button>
              );
            })}
          </div>
          <span
            className="mono"
            style={{
              fontSize: '10px',
              color:
                eustachianMode === 'ascentOutward'
                  ? '#fdba74'
                  : eustachianMode === 'fluDescentInward'
                  ? '#93c5fd'
                  : '#5eead4',
            }}
          >
            {lang === 'zh'
              ? eustachianMode === 'ascentOutward'
                ? 'P中耳 > P大氣 · 鼓膜外凸繃緊'
                : eustachianMode === 'fluDescentInward'
                ? 'P大氣 > P中耳 · 鼓膜內陷繃緊'
                : 'P中耳 = P大氣 · 恢復自由振動'
              : eustachianMode === 'ascentOutward'
              ? 'P_mid > P_atm · Bulging'
              : eustachianMode === 'fluDescentInward'
              ? 'P_atm > P_mid · Retracted'
              : 'P_mid = P_atm · Balanced'}
          </span>
        </div>
      )}

      {/* Clickable Stage Step Pills */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
        {GUIDED_TOUR_STAGES.map((st, idx) => {
          const active = idx === stageIndex;
          return (
            <button
              key={st.id}
              onClick={() => onSelectStage(idx)}
              style={{
                flex: compact ? '0 0 auto' : '1 1 0',
                padding: '2.5px 6px',
                borderRadius: '4px',
                fontSize: '10px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: active ? '#060a12' : '#94a3b8',
                fontWeight: active ? 700 : 500,
                background: active ? '#38bdf8' : 'rgba(15, 23, 42, 0.68)',
                border: `1px solid ${active ? '#38bdf8' : 'rgba(148, 163, 184, 0.16)'}`,
              }}
            >
              {idx + 1}. {st.title[lang].split('（')[0].split(' (')[0]}
            </button>
          );
        })}
      </div>
    </div>
  );
};
