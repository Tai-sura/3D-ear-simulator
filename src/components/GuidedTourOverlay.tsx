import React from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import type { Language } from '../data/earAnatomy';
import { GUIDED_TOUR_STAGES, type TourStage } from '../data/guidedTourData';

interface GuidedTourOverlayProps {
  lang: Language;
  stageIndex: number;
  playing: boolean;
  stageProgress: number;
  voiceEnabled: boolean;
  compact?: boolean;
  onTogglePlay: () => void;
  onPrevStage: () => void;
  onNextStage: () => void;
  onSelectStage: (idx: number) => void;
  onToggleVoice: () => void;
  onClose: () => void;
}

function renderHighlightedText(text: string, keywords: string[]) {
  if (keywords.length === 0) return text;
  const escaped = keywords
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(re);
  return parts.map((chunk, i) => {
    const isHit = keywords.some((k) => k.toLowerCase() === chunk.toLowerCase());
    if (!isHit) return <React.Fragment key={i}>{chunk}</React.Fragment>;
    return (
      <span
        key={i}
        style={{
          color: '#fde68a',
          fontWeight: 700,
          background: 'rgba(251, 191, 36, 0.14)',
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
  compact = false,
  onTogglePlay,
  onPrevStage,
  onNextStage,
  onSelectStage,
  onToggleVoice,
  onClose,
}) => {
  const stage: TourStage = GUIDED_TOUR_STAGES[Math.min(stageIndex, GUIDED_TOUR_STAGES.length - 1)];
  const totalPct = ((stageIndex + Math.max(0, Math.min(1, stageProgress))) / GUIDED_TOUR_STAGES.length) * 100;

  return (
    <div
      className="glass-panel"
      style={{
        position: 'absolute',
        left: '50%',
        transform: 'translateX(-50%)',
        ...(compact ? { top: '10px' } : { bottom: '82px' }),
        width: compact ? 'calc(100% - 20px)' : 'min(740px, calc(100% - 350px))',
        zIndex: 28,
        borderRadius: '10px',
        padding: compact ? '9px 11px' : '11px 14px',
        background: 'rgba(6, 12, 24, 0.88)',
        border: '1px solid rgba(56, 189, 248, 0.42)',
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.55)',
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
            <span>{lang === 'zh' ? '粵語旁白' : 'Voice'}</span>
          </button>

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

      {/* Subtitles with DSE Keywords Highlighted */}
      <p
        style={{
          fontSize: compact ? '11.5px' : '12.5px',
          lineHeight: 1.55,
          color: '#e2e8f0',
          marginBottom: '7px',
        }}
      >
        {renderHighlightedText(stage.subtitle[lang], stage.keywords[lang])}
      </p>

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
