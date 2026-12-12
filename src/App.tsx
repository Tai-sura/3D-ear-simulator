import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Compass,
  Eye,
  Film,
  Gauge,
  Languages,
  Microscope,
  Pause,
  Play,
  Presentation,
  RotateCcw,
  Tag,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CAMERA_PRESETS,
  CameraPresetId,
  EAR_PARTS,
  EarPartId,
  EarRegion,
  Language,
  PART_ORDER,
  QualityTier,
  ViewMode,
} from './data/earAnatomy';
import {
  AppTabId,
  EustachianPressureMode,
  PathologyId,
  calcPressureGain,
} from './data/phase2Data';
import {
  BALANCE_AXES,
  GUIDED_TOUR_STAGES,
  type BalanceAxis,
} from './data/guidedTourData';
import { EarAudioEngine } from './audio/EarAudioEngine';
import {
  CortiCameraPreset,
  CortiLabelId,
  CortiPhaseMode,
  EarSceneManager,
  SceneStats,
  SinglePulseState,
} from './three/EarSceneManager';
import { EarViewport } from './components/EarViewport';
import { GuidedTourOverlay } from './components/GuidedTourOverlay';
import { InspectorPanel } from './components/InspectorPanel';
import { CortiInspectorPanel } from './components/CortiInspectorPanel';
import { TransductionPanel } from './components/phase2/TransductionPanel';
import { PressureAndDbPanel } from './components/phase2/PressureAndDbPanel';
import { CochleaPitchPanel } from './components/phase2/CochleaPitchPanel';
import { PathologyQuizPanel } from './components/phase2/PathologyQuizPanel';

const SPEEDS = [0.1, 0.25, 0.5, 1.0];

const APP_TABS: { id: AppTabId; zh: string; en: string }[] = [
  { id: 'anatomy', zh: '3D 解剖', en: '3D Anatomy' },
  { id: 'transduction', zh: '① 訊號轉換', en: '1. Transduction' },
  { id: 'pressure', zh: '② 壓強與分貝', en: '2. Pressure & dB' },
  { id: 'cochlea', zh: '③ 頻率分辨', en: '3. Frequency Map' },
  { id: 'pathology', zh: '病理與自測', en: 'Pathology & Quiz' },
];

function readUrlStartupParams() {
  if (typeof window === 'undefined') {
    return {
      lang: 'zh' as Language,
      tab: 'anatomy' as AppTabId,
      tabLocked: false,
      teachMode: false,
      viewMode: 'cutaway' as ViewMode,
      boneVisible: true,
      activePreset: 'coronalCutaway' as CameraPresetId,
      explode: 0,
      labelsVisible: true,
      initialQuality: undefined as QualityTier | undefined,
      initialMotion: undefined as boolean | undefined,
    };
  }
  const q = new URLSearchParams(window.location.search);
  const langParam = q.get('lang');
  const tabParam = q.get('tab');
  const lockParam = q.get('lock');
  const teachParam = q.get('teach');
  const modeParam = q.get('mode');
  const viewParam = q.get('view');
  const qualParam = q.get('quality');
  const boneParam = q.get('bone');
  const labelsParam = q.get('labels');
  const explodeParam = q.get('explode');
  const motionParam = q.get('motion');

  const validPresets = new Set(CAMERA_PRESETS.map((p) => p.id));
  const validTabs = new Set<AppTabId>(['anatomy', 'transduction', 'pressure', 'cochlea', 'pathology']);
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  let storedLang: string | null = null;
  try {
    storedLang = window.localStorage.getItem('ear_sim_lang');
  } catch {
    storedLang = null;
  }
  const initialLang: Language =
    langParam === 'en' ? 'en' : langParam === 'zh' ? 'zh' : storedLang === 'en' ? 'en' : 'zh';

  return {
    lang: initialLang,
    tab: (tabParam && validTabs.has(tabParam as AppTabId) ? tabParam : 'anatomy') as AppTabId,
    tabLocked: lockParam === '1' || lockParam === 'true',
    teachMode: teachParam === '1' || teachParam === 'true',
    viewMode: (modeParam === 'exterior' || modeParam === 'xray' ? modeParam : 'cutaway') as ViewMode,
    boneVisible: boneParam === '0' || boneParam === 'false' ? false : true,
    activePreset: (viewParam && validPresets.has(viewParam as CameraPresetId)
      ? viewParam
      : 'coronalCutaway') as CameraPresetId,
    explode: explodeParam ? Math.max(0, Math.min(1, parseFloat(explodeParam) || 0)) : 0,
    labelsVisible: labelsParam === '0' || labelsParam === 'false' ? false : true,
    initialQuality:
      qualParam === 'high' || qualParam === 'balanced' || qualParam === 'fast'
        ? (qualParam as QualityTier)
        : undefined,
    initialMotion:
      motionParam === '0' || motionParam === 'false'
        ? false
        : motionParam === '1' || motionParam === 'true'
        ? true
        : !reducedMotion,
  };
}

export function App() {
  const sceneRef = useRef<EarSceneManager | null>(null);
  const audioRef = useRef<EarAudioEngine | null>(null);
  const tourAudioRef = useRef<HTMLAudioElement | null>(null);
  const eustachianManualLockRef = useRef<boolean>(false);
  const startup = useRef(readUrlStartupParams()).current;

  const [lang, setLang] = useState<Language>(startup.lang);
  const [activeTab, setActiveTab] = useState<AppTabId>(startup.tab);
  const [teachMode, setTeachMode] = useState<boolean>(startup.teachMode);
  const [compactMobile3D, setCompactMobile3D] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>(startup.viewMode);
  const [boneVisible, setBoneVisible] = useState<boolean>(startup.boneVisible);
  const [activePreset, setActivePreset] = useState<CameraPresetId>(startup.activePreset);
  const [explode, setExplode] = useState<number>(startup.explode);
  const [motionEnabled, setMotionEnabled] = useState<boolean>(startup.initialMotion ?? true);
  const [motionSpeed, setMotionSpeed] = useState<number>(0.25);

  const [frequencyHz, setFrequencyHz] = useState<number>(1000);
  const [secondFrequencyHz, setSecondFrequencyHz] = useState<number | null>(null);
  const [soundDb, setSoundDb] = useState<number>(65);
  const [areaRatio, setAreaRatio] = useState<number>(20);
  const [leverRatio, setLeverRatio] = useState<number>(1.3);
  const [pathology, setPathology] = useState<PathologyId>('normal');
  const [eustachianMode, setEustachianMode] = useState<EustachianPressureMode>('ascentOutward');
  const [highlightedParts, setHighlightedParts] = useState<EarPartId[]>([]);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
  const [showPhysicsOverlay, setShowPhysicsOverlay] = useState<boolean>(true);
  const [crystalCochlea, setCrystalCochlea] = useState<boolean>(true);
  const [exaggeratedMotion, setExaggeratedMotion] = useState<boolean>(true);
  const [microView, setMicroView] = useState<'ear' | 'corti'>('ear');
  const [cortiPhaseMode, setCortiPhaseMode] = useState<CortiPhaseMode>('auto');
  const [cortiCameraPreset, setCortiCameraPreset] = useState<CortiCameraPreset>('crossSection');
  const [selectedCortiPart, setSelectedCortiPart] = useState<CortiLabelId | null>('ihc');
  const [balanceAxis, setBalanceAxis] = useState<BalanceAxis>('none');
  const [tourActive, setTourActive] = useState<boolean>(false);
  const [tourPlaying, setTourPlaying] = useState<boolean>(false);
  const [tourStageIdx, setTourStageIdx] = useState<number>(0);
  const [tourStageProgress, setTourStageProgress] = useState<number>(0);
  const [tourVoice, setTourVoice] = useState<boolean>(true);
  const [tourRegionGlow, setTourRegionGlow] = useState<'outer' | 'middle' | 'inner' | null>(null);
  const [tourBrainForced, setTourBrainForced] = useState<boolean>(false);
  const [pulseState, setPulseState] = useState<SinglePulseState>({
    active: false,
    progress: 0,
    stage: null,
  });

  const [labelsVisible, setLabelsVisible] = useState<boolean>(startup.labelsVisible);
  const [selectedId, setSelectedId] = useState<EarPartId | null>(null);
  const [hoveredId, setHoveredId] = useState<EarPartId | null>(null);
  const [hiddenParts, setHiddenParts] = useState<Set<EarPartId>>(() => new Set());
  const [isolatedPart, setIsolatedPart] = useState<EarPartId | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 860
  );
  const [isCompactScreen, setIsCompactScreen] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 900
  );
  const [stats, setStats] = useState<SceneStats>({
    meshes: 0,
    triangles: 0,
    loaded: false,
    qualityTier: startup.initialQuality ?? 'high',
  });
  const [qualityTier, setQualityTier] = useState<QualityTier>(startup.initialQuality ?? 'high');
  const [loadProgress, setLoadProgress] = useState<number>(0);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
    }
    try {
      window.localStorage.setItem('ear_sim_lang', lang);
    } catch {
      // ignore restricted storage contexts
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('lang', lang);
      url.searchParams.set('tab', activeTab);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [lang, activeTab]);

  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      setIsCompactScreen(w < 900);
      setInspectorCollapsed(w < 860);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    return () => {
      audioRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    audioRef.current?.update({
      frequencyHz,
      secondFrequencyHz,
      soundDb,
      pathology:
        pathology === 'blockedEustachian' && eustachianMode === 'equalized' ? 'normal' : pathology,
    });
  }, [frequencyHz, secondFrequencyHz, soundDb, pathology, eustachianMode]);

  const pressureResult = calcPressureGain(areaRatio, leverRatio);
  const pressureGainFactor = Math.max(0.05, Math.min(1.6, pressureResult.pressureGain / 26));
  const eardrumBulgeOverride =
    pathology === 'blockedEustachian'
      ? eustachianMode === 'ascentOutward'
        ? -0.115
        : eustachianMode === 'fluDescentInward'
        ? 0.105
        : 0.0
      : null;

  const handleToggleAudio = async () => {
    if (!audioRef.current) {
      audioRef.current = new EarAudioEngine();
    }
    const next = !audioEnabled;
    audioRef.current.update({ frequencyHz, secondFrequencyHz, soundDb, pathology });
    await audioRef.current.setEnabled(next);
    setAudioEnabled(next);
  };

  const stopTourVoice = useCallback(() => {
    if (tourAudioRef.current) {
      tourAudioRef.current.pause();
      tourAudioRef.current.currentTime = 0;
      tourAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const handleTabChange = (nextTab: AppTabId) => {
    if (startup.tabLocked) return;
    if (tourActive) {
      stopTourVoice();
      setTourActive(false);
      setTourPlaying(false);
      setTourRegionGlow(null);
      setTourBrainForced(false);
    }
    if (nextTab !== 'anatomy' && nextTab !== 'transduction') {
      setBalanceAxis('none');
    }
    setActiveTab(nextTab);
    if (nextTab === 'anatomy') {
      setHighlightedParts([]);
      setSecondFrequencyHz(null);
    } else {
      if (nextTab === 'pressure') {
        setViewMode('cutaway');
        setActivePreset('ossiclesMacro');
        sceneRef.current?.setPreset('ossiclesMacro');
      } else if (nextTab === 'cochlea') {
        setViewMode('cutaway');
        setActivePreset('cochleaMacro');
        sceneRef.current?.setPreset('cochleaMacro');
      } else if (nextTab === 'pathology') {
        setViewMode('cutaway');
        setActivePreset('coronalCutaway');
        sceneRef.current?.setPreset('coronalCutaway');
      }
      if (nextTab !== 'transduction') {
        setHighlightedParts([]);
      }
    }
  };

  const handleHighlightParts = useCallback((ids: EarPartId[], preset?: CameraPresetId) => {
    setHighlightedParts(ids);
    if (preset) {
      setActivePreset(preset);
      sceneRef.current?.setPreset(preset);
    }
  }, []);

  const handlePreset = (id: CameraPresetId) => {
    setActivePreset(id);
    sceneRef.current?.setPreset(id);
  };

  const handleSelectPart = (id: EarPartId | null, focus = false) => {
    setSelectedId(id);
    sceneRef.current?.selectPart(id, focus);
  };

  const handleToggleHidePart = (id: EarPartId) => {
    if (isolatedPart !== null) setIsolatedPart(null);
    setHiddenParts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleRegion = (region: EarRegion) => {
    setIsolatedPart(null);
    const regIds = PART_ORDER.filter((id) => EAR_PARTS[id].region === region);
    setHiddenParts((prev) => {
      const next = new Set(prev);
      const allHidden = regIds.every((id) => next.has(id));
      for (const id of regIds) {
        if (allHidden) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const handleToggleIsolate = (id: EarPartId) => {
    setIsolatedPart((prev) => (prev === id ? null : id));
    setSelectedId(id);
  };

  const handleShowAllParts = () => {
    setHiddenParts(new Set());
    setIsolatedPart(null);
  };

  const handleReset = () => {
    setExplode(0);
    setViewMode('cutaway');
    setBoneVisible(true);
    setHiddenParts(new Set());
    setIsolatedPart(null);
    setHighlightedParts([]);
    setPathology('normal');
    setEustachianMode('ascentOutward');
    setAreaRatio(20);
    setLeverRatio(1.3);
    setSoundDb(65);
    setFrequencyHz(1000);
    setSecondFrequencyHz(null);
    setShowPhysicsOverlay(true);
    setCrystalCochlea(true);
    setExaggeratedMotion(true);
    setSelectedId(null);
    setActivePreset('coronalCutaway');
    sceneRef.current?.selectPart(null, false);
    sceneRef.current?.setHiddenParts(new Set());
    sceneRef.current?.setIsolatedPart(null);
    sceneRef.current?.setHighlightedParts([]);
    sceneRef.current?.setPathology('normal');
    sceneRef.current?.setEardrumBulgeOverride(null);
    sceneRef.current?.setViewMode('cutaway');
    sceneRef.current?.setBoneVisible(true);
    sceneRef.current?.setExplode(0);
    sceneRef.current?.setPreset('coronalCutaway');
    setMicroView('ear');
    setCortiPhaseMode('auto');
    setCortiCameraPreset('crossSection');
    setSelectedCortiPart('ihc');
    setBalanceAxis('none');
    stopTourVoice();
    void audioRef.current?.setEnabled(false);
    setAudioEnabled(false);
    if (!startup.tabLocked) {
      setActiveTab('anatomy');
    }
    setTourActive(false);
    setTourPlaying(false);
    setTourStageIdx(0);
    setTourStageProgress(0);
    setTourRegionGlow(null);
    setTourBrainForced(false);
  };

  const playStageVoice = useCallback(
    (stage: (typeof GUIDED_TOUR_STAGES)[number], targetLang: Language) => {
      stopTourVoice();
      const audioPath = targetLang === 'zh' ? stage.audioZh : stage.audioEn;
      if (audioPath && typeof Audio !== 'undefined') {
        const audio = new Audio(`${import.meta.env.BASE_URL}${audioPath}`);
        tourAudioRef.current = audio;
        void audio.play().catch(() => {});
        return;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utt = new SpeechSynthesisUtterance(stage.subtitle[targetLang]);
        utt.lang = targetLang === 'zh' ? 'zh-HK' : 'en-US';
        utt.rate = targetLang === 'zh' ? 1.02 : 0.96;
        window.speechSynthesis.speak(utt);
      }
    },
    [stopTourVoice]
  );

  const applyTourStage = useCallback(
    (idx: number) => {
      const stage = GUIDED_TOUR_STAGES[Math.min(idx, GUIDED_TOUR_STAGES.length - 1)];
      setTourStageIdx(idx);
      setTourStageProgress(0);
      setActiveTab('anatomy');
      setSelectedId(null);
      setHiddenParts(new Set());
      setIsolatedPart(null);
      setExplode(0);
      setBoneVisible(true);
      setViewMode(stage.viewMode);
      setMotionEnabled(true);
      setTourRegionGlow(stage.regionGlow ?? null);
      setTourBrainForced(stage.id === 'brainCortex');
      setMicroView(stage.microView);
      eustachianManualLockRef.current = false;

      if (stage.id === 'eustachian') {
        setPathology('blockedEustachian');
        setEustachianMode('ascentOutward');
      } else {
        setPathology('normal');
        setEustachianMode('ascentOutward');
      }

      if (stage.id === 'balance') {
        setBalanceAxis('pitch');
      } else {
        setBalanceAxis('none');
      }

      if (stage.id === 'cochleaCorti') {
        setCrystalCochlea(true);
      }

      const stageDuration = lang === 'en' && stage.durationSecEn ? stage.durationSecEn : stage.durationSec;
      if (stage.splineWaypoints && stage.splineTargets) {
        sceneRef.current?.flyAlongSpline(stage.splineWaypoints, stage.splineTargets, stageDuration - 0.6);
      } else {
        sceneRef.current?.flyAlongSpline(
          [
            [sceneRef.current.camera.position.x, sceneRef.current.camera.position.y, sceneRef.current.camera.position.z],
            stage.cameraPos,
          ],
          [
            [sceneRef.current.controls.target.x, sceneRef.current.controls.target.y, sceneRef.current.controls.target.z],
            stage.cameraTarget,
          ],
          0.9
        );
      }

      if (tourVoice) {
        playStageVoice(stage, lang);
      } else {
        stopTourVoice();
      }
    },
    [lang, tourVoice, playStageVoice, stopTourVoice]
  );

  const handleToggleTour = () => {
    eustachianManualLockRef.current = false;
    if (tourActive) {
      setTourActive(false);
      setTourPlaying(false);
      setTourRegionGlow(null);
      setTourBrainForced(false);
      setMicroView('ear');
      setBalanceAxis('none');
      setPathology('normal');
      stopTourVoice();
    } else {
      setTourActive(true);
      setTourPlaying(true);
      applyTourStage(0);
    }
  };

  const handleToggleMicroView = useCallback(
    (target?: 'ear' | 'corti') => {
      const next: 'ear' | 'corti' = target ?? (microView === 'ear' ? 'corti' : 'ear');
      if (next === 'corti') {
        const currentStage = GUIDED_TOUR_STAGES[Math.min(tourStageIdx, GUIDED_TOUR_STAGES.length - 1)];
        if (tourActive && currentStage.id !== 'cochleaCorti') {
          stopTourVoice();
          setTourPlaying(false);
          setTourActive(false);
          setTourRegionGlow(null);
          setTourBrainForced(false);
        }
        setCortiCameraPreset('crossSection');
      } else {
        setCortiPhaseMode('auto');
        setCortiCameraPreset('crossSection');
      }
      setMicroView(next);
    },
    [microView, tourActive, tourStageIdx, stopTourVoice]
  );

  useEffect(() => {
    if (!tourActive || !tourPlaying) return;
    const stage = GUIDED_TOUR_STAGES[Math.min(tourStageIdx, GUIDED_TOUR_STAGES.length - 1)];
    const stageDuration = lang === 'en' && stage.durationSecEn ? stage.durationSecEn : stage.durationSec;
    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const step = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;
      elapsed += dt;
      const frac = Math.min(1, elapsed / stageDuration);
      setTourStageProgress(frac);

      if (stage.id === 'overview') {
        const reg = frac < 0.34 ? 'outer' : frac < 0.67 ? 'middle' : 'inner';
        setTourRegionGlow(reg);
      } else if (stage.id === 'eustachian') {
        if (!eustachianManualLockRef.current) {
          const targetMode: EustachianPressureMode =
            frac < 0.34 ? 'ascentOutward' : frac < 0.64 ? 'fluDescentInward' : 'equalized';
          setEustachianMode((prev) => (prev === targetMode ? prev : targetMode));
        }
      } else if (stage.id === 'cochleaCorti') {
        if (frac > 0.42) setMicroView('corti');
      } else if (stage.id === 'balance') {
        const ax: BalanceAxis = frac < 0.34 ? 'pitch' : frac < 0.67 ? 'yaw' : 'roll';
        setBalanceAxis(ax);
      }

      if (elapsed >= stageDuration) {
        if (tourStageIdx + 1 < GUIDED_TOUR_STAGES.length) {
          applyTourStage(tourStageIdx + 1);
        } else {
          setTourPlaying(false);
          setTourRegionGlow(null);
        }
        return;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [tourActive, tourPlaying, tourStageIdx, lang, applyTourStage]);

  useEffect(() => {
    if (!tourVoice) {
      stopTourVoice();
    }
  }, [tourVoice, stopTourVoice]);

  useEffect(() => () => stopTourVoice(), [stopTourVoice]);

  const freqNorm = (Math.log10(frequencyHz) - Math.log10(100)) / (Math.log10(8000) - Math.log10(100));
  const onFreqSlider = (e: React.ChangeEvent<HTMLInputElement>) => {
    const t = parseFloat(e.target.value);
    const hz = Math.round(Math.pow(10, Math.log10(100) + t * (Math.log10(8000) - Math.log10(100))));
    setFrequencyHz(hz);
  };

  const isSplitMode = activeTab !== 'anatomy';
  const effectiveLabelsVisible = (activeTab === 'anatomy' || microView === 'corti') && labelsVisible && !teachMode;
  const visibleTabs = startup.tabLocked ? APP_TABS.filter((t) => t.id === activeTab) : APP_TABS;

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-obsidian)',
      }}
    >
      {/* Top Medical Instrument Header + 5-Tab Switcher */}
      <header
        className="glass-panel"
        style={{
          position: 'relative',
          zIndex: 25,
          margin: isCompactScreen ? '8px 10px 6px' : '10px 14px 8px',
          borderRadius: '9px',
          padding: isCompactScreen ? '6px 10px' : '6px 14px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Activity size={17} color="#38bdf8" />
          <span style={{ fontSize: isCompactScreen ? '12.5px' : '14px', fontWeight: 700, letterSpacing: '0.02em' }}>
            {lang === 'zh'
              ? isCompactScreen
                ? '3D 人耳模擬器'
                : '3D 人耳與聽覺力學模擬器'
              : isCompactScreen
              ? '3D Ear Lab'
              : 'HKDSE 3D Human Ear & Auditory Mechanics'}
          </span>

          <nav style={{ display: 'flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' }}>
            {visibleTabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => handleTabChange(t.id)}
                  style={{
                    padding: isCompactScreen ? '3px 7px' : '4px 9px',
                    borderRadius: '5px',
                    fontSize: isCompactScreen ? '10.5px' : '11.5px',
                    fontWeight: active ? 700 : 500,
                    cursor: startup.tabLocked ? 'default' : 'pointer',
                    color: active ? '#060a12' : '#cbd5e1',
                    background: active ? '#38bdf8' : 'rgba(15, 23, 42, 0.65)',
                    border: `1px solid ${active ? '#38bdf8' : 'rgba(148, 163, 184, 0.2)'}`,
                  }}
                >
                  {t[lang]}
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {/* Guided 3D Cinema Tour Button */}
          {!startup.tabLocked && (
            <button
              onClick={handleToggleTour}
              title={lang === 'zh' ? '一鍵 3D 電影級導覽（含耳道穿梭＋毛細胞微觀＋大腦聽覺中樞）' : 'Guided 3D Cinema Tour (Fly-through, Micro Corti & Brain)'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 9px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: tourActive ? 700 : 500,
                cursor: 'pointer',
                color: tourActive ? '#060a12' : '#7dd3fc',
                background: tourActive ? '#38bdf8' : 'rgba(14, 116, 144, 0.28)',
                border: `1px solid ${tourActive ? '#38bdf8' : 'rgba(56, 189, 248, 0.45)'}`,
              }}
            >
              <Film size={13} />
              <span>{lang === 'zh' ? (tourActive ? '導覽中' : '導覽講解') : tourActive ? 'Tour On' : 'Guided Tour'}</span>
            </button>
          )}

          {/* Classroom Projection / Teach Mode (Hides answers/labels until revealed) */}
          <button
            onClick={() => setTeachMode((v) => !v)}
            title={lang === 'zh' ? '課堂投影模式：隱藏解釋與答案供提問後揭曉' : 'Classroom Projection Mode: Hide Answers Until Revealed'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: teachMode ? '#060a12' : '#cbd5e1',
              fontWeight: teachMode ? 700 : 500,
              background: teachMode ? '#fbbf24' : 'rgba(15, 23, 42, 0.65)',
              border: `1px solid ${teachMode ? '#fbbf24' : 'rgba(148, 163, 184, 0.2)'}`,
            }}
          >
            <Presentation size={13} />
            <span>{teachMode ? (lang === 'zh' ? '提問中' : 'Quiz Mode') : lang === 'zh' ? '課堂提問' : 'Classroom'}</span>
          </button>

          <button
            onClick={handleToggleAudio}
            title={lang === 'zh' ? '安全純音示範（預設靜音）' : 'Safe Pure-Tone Audio (Mute by Default)'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: audioEnabled ? '#ecfeff' : '#94a3b8',
              background: audioEnabled ? 'rgba(13, 148, 136, 0.5)' : 'rgba(15, 23, 42, 0.65)',
              border: `1px solid ${audioEnabled ? 'rgba(45, 212, 191, 0.65)' : 'rgba(148, 163, 184, 0.2)'}`,
            }}
          >
            {audioEnabled ? <Volume2 size={13} color="#5eead4" /> : <VolumeX size={13} />}
            <span>{audioEnabled ? (lang === 'zh' ? '純音：開' : 'Tone: On') : lang === 'zh' ? '純音：關' : 'Tone: Off'}</span>
          </button>

          {!isCompactScreen && (activeTab === 'anatomy' || microView === 'corti') && (
            <button
              onClick={() => setLabelsVisible((v) => !v)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 9px',
                borderRadius: '6px',
                fontSize: '11px',
                cursor: 'pointer',
                color: labelsVisible && !teachMode ? '#e0f2fe' : '#94a3b8',
                background: labelsVisible && !teachMode ? 'rgba(14, 116, 144, 0.45)' : 'rgba(15, 23, 42, 0.6)',
                border: `1px solid ${
                  labelsVisible && !teachMode ? 'rgba(56, 189, 248, 0.5)' : 'rgba(148, 163, 184, 0.2)'
                }`,
              }}
            >
              <Tag size={13} />
              <span>{lang === 'zh' ? '標註' : 'Labels'}</span>
            </button>
          )}

          <button
            onClick={() => {
              const nextLang = lang === 'zh' ? 'en' : 'zh';
              setLang(nextLang);
              if (tourActive && tourPlaying && tourVoice) {
                playStageVoice(GUIDED_TOUR_STAGES[Math.min(tourStageIdx, GUIDED_TOUR_STAGES.length - 1)], nextLang);
              } else if (tourActive) {
                stopTourVoice();
              }
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: '#e2e8f0',
              background: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
            }}
          >
            <Languages size={13} color="#38bdf8" />
            <span>{lang === 'zh' ? 'EN' : '繁中'}</span>
          </button>

          <button
            onClick={() => {
              const order: QualityTier[] = ['high', 'balanced', 'fast'];
              const nextTier = order[(order.indexOf(qualityTier) + 1) % order.length];
              setQualityTier(nextTier);
              sceneRef.current?.setQualityTier(nextTier);
            }}
            title={
              lang === 'zh'
                ? '切換 3D 渲染畫質（高 / 平衡 / 流暢）'
                : 'Cycle 3D Render Quality (High / Balanced / Fast)'
            }
            aria-label={lang === 'zh' ? '切換 3D 畫質等級' : 'Cycle 3D Quality Tier'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: '#cbd5e1',
              background: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
            }}
          >
            <span className="mono" style={{ color: '#38bdf8', fontSize: '10.5px' }}>
              {qualityTier === 'high'
                ? lang === 'zh'
                  ? '畫質:高'
                  : 'Q:High'
                : qualityTier === 'balanced'
                ? lang === 'zh'
                  ? '畫質:中'
                  : 'Q:Bal'
                : lang === 'zh'
                ? '畫質:速'
                : 'Q:Fast'}
            </span>
          </button>

          <button
            onClick={handleReset}
            title={lang === 'zh' ? '重設全部' : 'Reset'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              color: '#cbd5e1',
              background: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.25)',
            }}
          >
            <RotateCcw size={13} />
            <span>{lang === 'zh' ? '重設' : 'Reset'}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Container */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: isSplitMode && isCompactScreen ? 'column' : 'row',
          padding: isSplitMode ? (isCompactScreen ? '0 10px 10px' : '0 14px 12px') : 0,
          gap: isSplitMode ? '10px' : 0,
        }}
      >
        {/* Live 3D Ear Canvas Viewport */}
        <div
          style={{
            position: 'relative',
            flex: isSplitMode && isCompactScreen ? (compactMobile3D ? '0 0 28%' : '0 0 42%') : '1 1 0%',
            minWidth: 0,
            minHeight: 0,
            borderRadius: isSplitMode ? '10px' : 0,
            overflow: 'hidden',
            border: isSplitMode ? '1px solid var(--border-hairline)' : 'none',
          }}
        >
          <EarViewport
            lang={lang}
            activeTab={activeTab}
            viewMode={viewMode}
            boneVisible={boneVisible}
            explode={explode}
            motionEnabled={motionEnabled}
            motionSpeed={motionSpeed}
            frequencyHz={frequencyHz}
            secondFrequencyHz={secondFrequencyHz}
            soundDb={soundDb}
            areaRatio={areaRatio}
            leverRatio={leverRatio}
            pressureGainFactor={pressureGainFactor}
            pathology={pathology}
            eardrumBulgeOverride={eardrumBulgeOverride}
            highlightedParts={highlightedParts}
            neuralVisible={true}
            showPhysicsOverlay={showPhysicsOverlay}
            crystalCochlea={crystalCochlea}
            exaggeratedMotion={exaggeratedMotion}
            microView={microView}
            cortiPhaseMode={cortiPhaseMode}
            cortiCameraPreset={cortiCameraPreset}
            selectedCortiPart={selectedCortiPart}
            balanceAxis={balanceAxis}
            eustachianMode={eustachianMode}
            spotlightParts={tourActive ? GUIDED_TOUR_STAGES[tourStageIdx].spotlightParts : null}
            regionGlow={tourActive ? tourRegionGlow : null}
            brainOverlayForced={tourBrainForced}
            labelsVisible={effectiveLabelsVisible}
            hiddenParts={hiddenParts}
            isolatedPart={isolatedPart}
            selectedId={selectedId}
            activePreset={activePreset}
            initialQuality={startup.initialQuality}
            initialMotion={startup.initialMotion}
            inspectorCollapsed={inspectorCollapsed}
            onSelectPart={(id) => setSelectedId(id)}
            onSelectCortiPart={(id) => setSelectedCortiPart(id)}
            onHoverPart={(id) => setHoveredId(id)}
            onStats={(s) => {
              setStats(s);
              setQualityTier(s.qualityTier);
            }}
            onLoadProgress={setLoadProgress}
            onViewModeChange={setViewMode}
            onBoneVisibleChange={setBoneVisible}
            onPulseUpdate={setPulseState}
            onBackToFullEar={() => handleToggleMicroView('ear')}
            onUserCameraInterrupt={() => setTourPlaying(false)}
            sceneRef={sceneRef}
          />

          {/* Explicit Right Ear Orientation Badge + Z-Anatomy Credit */}
          {microView === 'ear' && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              left: '12px',
              ...(isSplitMode
                ? { top: '10px', fontSize: '9.5px' }
                : isCompactScreen
                ? { top: '8px', maxWidth: '72vw', fontSize: '9.5px' }
                : { bottom: '78px', fontSize: '10px' }),
              zIndex: 15,
              color: 'rgba(226, 232, 240, 0.80)',
              background: 'rgba(6, 10, 18, 0.62)',
              padding: '2.5px 8px',
              borderRadius: '4px',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {lang === 'zh' ? '右耳解剖模型 · ' : 'Right Ear Model · '}
            {isCompactScreen
              ? 'Z-Anatomy (CC BY-SA 4.0)'
              : '3D Anatomy: Z-Anatomy / BodyParts3D (CC BY-SA 4.0)'}
          </div>
          )}

          {/* Compact Split-Mode Floating Viewport Controls */}
          {isSplitMode && (
            <div
              className="glass-panel"
              style={{
                position: 'absolute',
                left: '10px',
                right: '10px',
                bottom: '10px',
                zIndex: 18,
                borderRadius: '8px',
                padding: '6px 10px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                {(['coronalCutaway', 'ossiclesMacro', 'cochleaMacro'] as CameraPresetId[]).map((pid) => {
                  const preset = CAMERA_PRESETS.find((p) => p.id === pid)!;
                  const active = activePreset === pid;
                  return (
                    <button
                      key={pid}
                      onClick={() => handlePreset(pid)}
                      style={{
                        padding: '3px 8px',
                        borderRadius: '4px',
                        fontSize: '10.5px',
                        cursor: 'pointer',
                        color: active ? '#f0f9ff' : '#cbd5e1',
                        background: active ? 'rgba(14, 116, 144, 0.6)' : 'rgba(15, 23, 42, 0.65)',
                        border: `1px solid ${active ? 'rgba(56, 189, 248, 0.7)' : 'rgba(148, 163, 184, 0.18)'}`,
                      }}
                    >
                      {preset.label[lang]}
                    </button>
                  );
                })}
                {isCompactScreen && (
                  <button
                    onClick={() => setCompactMobile3D((v) => !v)}
                    style={{
                      padding: '3px 7px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      cursor: 'pointer',
                      color: '#fde68a',
                      background: 'rgba(15, 23, 42, 0.78)',
                      border: '1px solid rgba(251, 191, 36, 0.35)',
                    }}
                  >
                    {compactMobile3D
                      ? lang === 'zh'
                        ? '放大 3D'
                        : 'Expand 3D'
                      : lang === 'zh'
                      ? '精簡 3D'
                      : 'Compact 3D'}
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  onClick={() => setMotionEnabled((v) => !v)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    fontSize: '10.5px',
                    cursor: 'pointer',
                    color: motionEnabled ? '#ecfeff' : '#94a3b8',
                    background: motionEnabled ? 'rgba(13, 148, 136, 0.48)' : 'rgba(15, 23, 42, 0.7)',
                    border: `1px solid ${motionEnabled ? 'rgba(45, 212, 191, 0.65)' : 'rgba(148, 163, 184, 0.2)'}`,
                  }}
                >
                  {motionEnabled ? <Pause size={11} /> : <Play size={11} />}
                  <span>{motionEnabled ? (lang === 'zh' ? '運行中' : 'Running') : lang === 'zh' ? '已暫停' : 'Paused'}</span>
                </button>
                <span className="mono" style={{ fontSize: '10.5px', color: '#5eead4' }}>
                  {frequencyHz} Hz · {soundDb} dB (SIL)
                </span>
              </div>
            </div>
          )}

          {/* Phase 1 Anatomy Inspector or Dedicated Corti Micro Panel + Bottom Dock (only in 'anatomy' tab) */}
          {!isSplitMode && (
            <>
              {microView === 'corti' ? (
                <CortiInspectorPanel
                  lang={lang}
                  frequencyHz={frequencyHz}
                  soundDb={soundDb}
                  cortiPhaseMode={cortiPhaseMode}
                  cortiCameraPreset={cortiCameraPreset}
                  selectedCortiPart={selectedCortiPart}
                  collapsed={inspectorCollapsed}
                  onToggleCollapse={setInspectorCollapsed}
                  onChangePhaseMode={setCortiPhaseMode}
                  onChangeCameraPreset={setCortiCameraPreset}
                  onSelectCortiPart={(id) => setSelectedCortiPart(id)}
                  onChangeFrequency={setFrequencyHz}
                  onBackToFullEar={() => handleToggleMicroView('ear')}
                />
              ) : (
                <InspectorPanel
                  lang={lang}
                  selectedId={selectedId}
                  hoveredId={hoveredId}
                  hiddenParts={hiddenParts}
                  isolatedPart={isolatedPart}
                  collapsed={inspectorCollapsed}
                  onToggleCollapse={setInspectorCollapsed}
                  onSelectPart={handleSelectPart}
                  onToggleHidePart={handleToggleHidePart}
                  onToggleRegion={handleToggleRegion}
                  onToggleIsolate={handleToggleIsolate}
                  onShowAllParts={handleShowAllParts}
                />
              )}

              <div
                className="glass-panel"
                style={{
                  position: 'absolute',
                  left: '14px',
                  right: '14px',
                  bottom: '12px',
                  minHeight: isCompactScreen ? 'auto' : '60px',
                  zIndex: 25,
                  borderRadius: '10px',
                  padding: isCompactScreen ? '8px 10px' : '8px 14px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: isCompactScreen ? '8px' : '12px',
                  maxWidth: 'calc(100vw - 28px)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <Camera size={14} color="#38bdf8" />
                  {CAMERA_PRESETS.map((p) => {
                    const isActive = p.id === activePreset;
                    return (
                      <button
                        key={p.id}
                        onClick={() => handlePreset(p.id)}
                        style={{
                          padding: '4px 9px',
                          borderRadius: '5px',
                          fontSize: '11.5px',
                          cursor: 'pointer',
                          color: isActive ? '#f0f9ff' : '#cbd5e1',
                          background: isActive ? 'rgba(14, 116, 144, 0.55)' : 'rgba(15, 23, 42, 0.55)',
                          border: `1px solid ${
                            isActive ? 'rgba(56, 189, 248, 0.7)' : 'rgba(148, 163, 184, 0.18)'
                          }`,
                        }}
                      >
                        {p.label[lang]}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '2px',
                      background: 'rgba(15, 23, 42, 0.75)',
                      padding: '2px',
                      borderRadius: '6px',
                      border: '1px solid rgba(148, 163, 184, 0.18)',
                    }}
                  >
                    <Eye size={13} color="#94a3b8" style={{ margin: '0 6px' }} />
                    {(['cutaway', 'exterior', 'xray'] as ViewMode[]).map((m) => {
                      const active = viewMode === m;
                      const label =
                        m === 'cutaway'
                          ? lang === 'zh'
                            ? '剖視'
                            : 'Cutaway'
                          : m === 'exterior'
                          ? lang === 'zh'
                            ? '外觀'
                            : 'Exterior'
                          : 'X-Ray';
                      return (
                        <button
                          key={m}
                          onClick={() => setViewMode(m)}
                          style={{
                            padding: '3px 9px',
                            borderRadius: '4px',
                            fontSize: '11.5px',
                            cursor: 'pointer',
                            border: 'none',
                            color: active ? '#060a12' : '#cbd5e1',
                            fontWeight: active ? 600 : 400,
                            background: active ? '#38bdf8' : 'transparent',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => setBoneVisible((v) => !v)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '5px',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                      color: boneVisible ? '#fde68a' : '#94a3b8',
                      background: boneVisible ? 'rgba(217, 119, 6, 0.25)' : 'rgba(15, 23, 42, 0.6)',
                      border: `1px solid ${
                        boneVisible ? 'rgba(251, 191, 36, 0.5)' : 'rgba(148, 163, 184, 0.18)'
                      }`,
                    }}
                  >
                    {lang === 'zh' ? '顱骨與組織' : 'Bone & Tissue'}
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                      {lang === 'zh' ? '拆解' : 'Explode'}
                    </span>
                    <input
                      type="range"
                      className="med-slider"
                      aria-label={lang === 'zh' ? '3D 模型拆解程度' : '3D Explode Separation'}
                      aria-valuetext={`${Math.round(explode * 100)}%`}
                      min={0}
                      max={1}
                      step={0.01}
                      value={explode}
                      onChange={(e) => setExplode(parseFloat(e.target.value))}
                      style={{ width: '84px' }}
                    />
                    <span className="mono" style={{ fontSize: '11px', color: '#7dd3fc', width: '34px' }}>
                      {Math.round(explode * 100)}%
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => setMotionEnabled((v) => !v)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '5px',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                      color: motionEnabled ? '#ecfeff' : '#94a3b8',
                      background: motionEnabled ? 'rgba(13, 148, 136, 0.45)' : 'rgba(15, 23, 42, 0.65)',
                      border: `1px solid ${
                        motionEnabled ? 'rgba(45, 212, 191, 0.65)' : 'rgba(148, 163, 184, 0.2)'
                      }`,
                    }}
                  >
                    {motionEnabled ? <Pause size={12} /> : <Play size={12} />}
                    <span>{lang === 'zh' ? '振動動畫' : 'Vibration'}</span>
                  </button>

                  <div style={{ display: 'flex', gap: '3px' }}>
                    {SPEEDS.map((sp) => (
                      <button
                        key={sp}
                        onClick={() => setMotionSpeed(sp)}
                        className="mono"
                        style={{
                          padding: '3px 6px',
                          borderRadius: '4px',
                          fontSize: '10.5px',
                          cursor: 'pointer',
                          color: motionSpeed === sp ? '#38bdf8' : '#94a3b8',
                          background:
                            motionSpeed === sp ? 'rgba(56, 189, 248, 0.16)' : 'rgba(15, 23, 42, 0.5)',
                          border: `1px solid ${
                            motionSpeed === sp ? 'rgba(56, 189, 248, 0.5)' : 'rgba(148, 163, 184, 0.14)'
                          }`,
                        }}
                      >
                        {sp}×
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>
                      {lang === 'zh' ? '測試頻率' : 'Frequency'}
                    </span>
                    <input
                      type="range"
                      className="med-slider"
                      aria-label={lang === 'zh' ? '測試聲音頻率' : 'Test Sound Frequency'}
                      aria-valuetext={`${frequencyHz} Hz`}
                      min={0}
                      max={1}
                      step={0.005}
                      value={freqNorm}
                      onChange={onFreqSlider}
                      style={{ width: '92px' }}
                    />
                    <span className="mono" style={{ fontSize: '11px', color: '#5eead4', width: '58px' }}>
                      {frequencyHz} Hz
                    </span>
                  </div>

                  <button
                    onClick={() => handleToggleMicroView()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      borderRadius: '5px',
                      fontSize: '11px',
                      fontWeight: microView === 'corti' ? 700 : 500,
                      cursor: 'pointer',
                      color: microView === 'corti' ? '#060a12' : '#5eead4',
                      background: microView === 'corti' ? '#2dd4bf' : 'rgba(15, 23, 42, 0.65)',
                      border: `1px solid ${microView === 'corti' ? '#2dd4bf' : 'rgba(45, 212, 191, 0.35)'}`,
                    }}
                  >
                    <Microscope size={12} />
                    <span>{lang === 'zh' ? '毛細胞微觀' : 'Hair Cells 3D'}</span>
                  </button>

                  <button
                    onClick={() => {
                      const order: BalanceAxis[] = ['none', 'pitch', 'yaw', 'roll'];
                      const next = order[(order.indexOf(balanceAxis) + 1) % order.length];
                      setBalanceAxis(next);
                      if (next !== 'none') handlePreset('cochleaMacro');
                    }}
                    title={lang === 'zh' ? '切換半規管三軸平衡示範（點頭／搖頭／側傾）' : 'Cycle 3-Axis Semicircular Canal Balance Demo'}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      borderRadius: '5px',
                      fontSize: '11px',
                      fontWeight: balanceAxis !== 'none' ? 700 : 500,
                      cursor: 'pointer',
                      color: balanceAxis !== 'none' ? '#060a12' : '#cbd5e1',
                      background:
                        balanceAxis !== 'none'
                          ? BALANCE_AXES.find((b) => b.id === balanceAxis)?.color ?? '#38bdf8'
                          : 'rgba(15, 23, 42, 0.65)',
                      border: `1px solid ${
                        balanceAxis !== 'none' ? 'rgba(56, 189, 248, 0.8)' : 'rgba(148, 163, 184, 0.22)'
                      }`,
                    }}
                  >
                    <Compass size={12} />
                    <span>
                      {balanceAxis === 'none'
                        ? lang === 'zh'
                          ? '平衡示範'
                          : 'Balance'
                        : lang === 'zh'
                        ? `平衡:${balanceAxis === 'pitch' ? '點頭' : balanceAxis === 'yaw' ? '搖頭' : '側傾'}`
                        : `Balance: ${balanceAxis === 'pitch' ? 'Nod' : balanceAxis === 'yaw' ? 'Shake' : 'Tilt'}`}
                    </span>
                  </button>

                  <button
                    data-eardrum-pressure-toggle="true"
                    onClick={() => {
                      if (pathology !== 'blockedEustachian') {
                        setPathology('blockedEustachian');
                        setEustachianMode('ascentOutward');
                        setViewMode('cutaway');
                        setMicroView('ear');
                        sceneRef.current?.flyAlongSpline(
                          [
                            [
                              sceneRef.current.camera.position.x,
                              sceneRef.current.camera.position.y,
                              sceneRef.current.camera.position.z,
                            ],
                            [0.14, 0.18, 1.56],
                          ],
                          [
                            [
                              sceneRef.current.controls.target.x,
                              sceneRef.current.controls.target.y,
                              sceneRef.current.controls.target.z,
                            ],
                            [0.24, -0.18, -0.14],
                          ],
                          0.75
                        );
                      } else if (eustachianMode === 'ascentOutward') {
                        setEustachianMode('fluDescentInward');
                      } else if (eustachianMode === 'fluDescentInward') {
                        setEustachianMode('equalized');
                      } else {
                        setPathology('normal');
                        setEustachianMode('ascentOutward');
                      }
                    }}
                    title={lang === 'zh' ? '切換 3D 鼓膜外凸／內陷／氣壓平衡示範' : 'Cycle 3D Eardrum Bulge / Retract / Equalize Demo'}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      borderRadius: '5px',
                      fontSize: '11px',
                      fontWeight: pathology === 'blockedEustachian' ? 700 : 500,
                      cursor: 'pointer',
                      color: pathology === 'blockedEustachian' ? '#060a12' : '#cbd5e1',
                      background:
                        pathology === 'blockedEustachian'
                          ? eustachianMode === 'ascentOutward'
                            ? '#fb923c'
                            : eustachianMode === 'fluDescentInward'
                            ? '#60a5fa'
                            : '#2dd4bf'
                          : 'rgba(15, 23, 42, 0.65)',
                      border: `1px solid ${
                        pathology === 'blockedEustachian' ? 'rgba(251, 146, 60, 0.85)' : 'rgba(148, 163, 184, 0.22)'
                      }`,
                    }}
                  >
                    <Gauge size={12} />
                    <span>
                      {pathology !== 'blockedEustachian'
                        ? lang === 'zh'
                          ? '鼓膜氣壓'
                          : 'Eardrum Pressure'
                        : lang === 'zh'
                        ? `氣壓:${eustachianMode === 'ascentOutward' ? '外凸' : eustachianMode === 'fluDescentInward' ? '內陷' : '平衡'}`
                        : `Drum:${eustachianMode === 'ascentOutward' ? 'Bulge' : eustachianMode === 'fluDescentInward' ? 'Retract' : 'Equal'}`}
                    </span>
                  </button>
                </div>
              </div>

              {!tourActive && pathology === 'blockedEustachian' && (
                <div
                  data-eardrum-quick-bar="true"
                  className="glass-panel"
                  style={{
                    position: 'absolute',
                    top: isCompactScreen ? '42px' : '12px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 25,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    flexWrap: 'wrap',
                    padding: '5px 8px',
                    borderRadius: '8px',
                    background: 'rgba(6, 12, 24, 0.86)',
                    border: '1px solid rgba(56, 189, 248, 0.35)',
                  }}
                >
                  {(
                    [
                      { id: 'ascentOutward' as const, zh: '外凸', en: 'Bulge Out', color: '#fb923c' },
                      { id: 'fluDescentInward' as const, zh: '內陷', en: 'Retract In', color: '#60a5fa' },
                      { id: 'equalized' as const, zh: '吞嚥平衡', en: 'Equalize', color: '#2dd4bf' },
                    ] as const
                  ).map((opt) => {
                    const sel = eustachianMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => setEustachianMode(opt.id)}
                        style={{
                          padding: '3px 8px',
                          borderRadius: '4px',
                          fontSize: '10.5px',
                          fontWeight: sel ? 700 : 500,
                          cursor: 'pointer',
                          color: sel ? '#060a12' : '#e2e8f0',
                          background: sel ? opt.color : 'rgba(15, 23, 42, 0.78)',
                          border: `1px solid ${sel ? opt.color : `${opt.color}66`}`,
                        }}
                      >
                        {opt[lang]}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => {
                      setPathology('normal');
                      setEustachianMode('ascentOutward');
                    }}
                    style={{
                      padding: '3px 7px',
                      borderRadius: '4px',
                      fontSize: '10.5px',
                      cursor: 'pointer',
                      color: '#94a3b8',
                      background: 'rgba(15, 23, 42, 0.75)',
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                    }}
                  >
                    {lang === 'zh' ? '退出' : 'Exit'}
                  </button>
                </div>
              )}

              {tourActive && (
                <GuidedTourOverlay
                  lang={lang}
                  stageIndex={tourStageIdx}
                  playing={tourPlaying}
                  stageProgress={tourStageProgress}
                  voiceEnabled={tourVoice}
                  eustachianMode={eustachianMode}
                  compact={isCompactScreen}
                  onChangeEustachianMode={(m) => {
                    eustachianManualLockRef.current = true;
                    setEustachianMode(m);
                  }}
                  onTogglePlay={() => {
                    const nextPlaying = !tourPlaying;
                    setTourPlaying(nextPlaying);
                    if (!nextPlaying) {
                      tourAudioRef.current?.pause();
                      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                        window.speechSynthesis.cancel();
                      }
                    } else if (tourVoice) {
                      if (tourAudioRef.current && tourAudioRef.current.paused && !tourAudioRef.current.ended) {
                        void tourAudioRef.current.play().catch(() => {});
                      } else {
                        playStageVoice(GUIDED_TOUR_STAGES[Math.min(tourStageIdx, GUIDED_TOUR_STAGES.length - 1)], lang);
                      }
                    }
                  }}
                  onPrevStage={() => applyTourStage((tourStageIdx - 1 + GUIDED_TOUR_STAGES.length) % GUIDED_TOUR_STAGES.length)}
                  onNextStage={() => applyTourStage((tourStageIdx + 1) % GUIDED_TOUR_STAGES.length)}
                  onSelectStage={(idx) => applyTourStage(idx)}
                  onToggleVoice={() => {
                    const nextVoice = !tourVoice;
                    setTourVoice(nextVoice);
                    if (!nextVoice) {
                      stopTourVoice();
                    } else if (tourActive && tourPlaying) {
                      playStageVoice(GUIDED_TOUR_STAGES[Math.min(tourStageIdx, GUIDED_TOUR_STAGES.length - 1)], lang);
                    }
                  }}
                  onClose={handleToggleTour}
                />
              )}
            </>
          )}

          {!stats.loaded && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 30,
              }}
            >
              <div
                className="glass-panel mono"
                role="progressbar"
                aria-label={lang === 'zh' ? '3D 人耳模型載入進度' : '3D Human Ear Model Loading Progress'}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={loadProgress}
                style={{
                  padding: '14px 20px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#7dd3fc',
                  minWidth: '240px',
                  textAlign: 'center',
                }}
              >
                <div style={{ marginBottom: '8px' }}>
                  {lang === 'zh'
                    ? `載入 3D 人耳解剖模型中... ${loadProgress}%`
                    : `Loading 3D Human Ear GLB... ${loadProgress}%`}
                </div>
                <div
                  style={{
                    width: '100%',
                    height: '6px',
                    borderRadius: '999px',
                    background: 'rgba(148, 163, 184, 0.2)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${Math.max(4, Math.min(100, loadProgress))}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: 'linear-gradient(90deg, #38bdf8, #2dd4bf)',
                      transition: 'width 120ms ease-out',
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Phase 2 Interactive Lab Panel */}
        {isSplitMode && (
          <section
            className="glass-panel med-scroll"
            style={{
              width: isCompactScreen ? '100%' : 'min(460px, 44vw)',
              flex: isCompactScreen ? '1 1 0%' : '0 0 auto',
              minHeight: 0,
              borderRadius: '10px',
              padding: isCompactScreen ? '10px 12px' : '14px 16px',
              overflowY: 'auto',
            }}
          >
            {activeTab === 'transduction' && (
              <TransductionPanel
                lang={lang}
                frequencyHz={frequencyHz}
                soundDb={soundDb}
                pressureGain={pressureResult.pressureGain}
                pathology={pathology}
                motionEnabled={motionEnabled}
                teachMode={teachMode}
                pulseState={pulseState}
                exaggeratedMotion={exaggeratedMotion}
                balanceAxis={balanceAxis}
                onToggleExaggeratedMotion={() => setExaggeratedMotion((v) => !v)}
                onTriggerSinglePulse={() => sceneRef.current?.triggerSinglePulse()}
                onChangeBalanceAxis={(ax) => {
                  setBalanceAxis(ax);
                  if (ax !== 'none') handlePreset('cochleaMacro');
                }}
                onHighlightParts={handleHighlightParts}
              />
            )}

            {activeTab === 'pressure' && (
              <PressureAndDbPanel
                lang={lang}
                areaRatio={areaRatio}
                leverRatio={leverRatio}
                soundDb={soundDb}
                frequencyHz={frequencyHz}
                motionEnabled={motionEnabled}
                showPhysicsOverlay={showPhysicsOverlay}
                onTogglePhysicsOverlay={() => setShowPhysicsOverlay((v) => !v)}
                onChangeAreaRatio={setAreaRatio}
                onChangeLeverRatio={setLeverRatio}
                onChangeSoundDb={setSoundDb}
                onChangeFrequency={setFrequencyHz}
              />
            )}

            {activeTab === 'cochlea' && (
              <CochleaPitchPanel
                lang={lang}
                frequencyHz={frequencyHz}
                secondFrequencyHz={secondFrequencyHz}
                pathology={pathology}
                motionEnabled={motionEnabled}
                audioEnabled={audioEnabled}
                crystalCochlea={crystalCochlea}
                microView={microView}
                onToggleCrystalCochlea={() => setCrystalCochlea((v) => !v)}
                onToggleMicroView={() => handleToggleMicroView()}
                onChangeFrequency={setFrequencyHz}
                onChangeSecondFrequency={setSecondFrequencyHz}
                onToggleAudio={handleToggleAudio}
              />
            )}

            {activeTab === 'pathology' && (
              <PathologyQuizPanel
                lang={lang}
                pathology={pathology}
                eustachianMode={eustachianMode}
                teachMode={teachMode}
                onChangePathology={setPathology}
                onChangeEustachianMode={setEustachianMode}
              />
            )}
          </section>
        )}
      </div>
    </div>
  );
}

export default App;
