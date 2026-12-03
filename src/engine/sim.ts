import {
  ARTICULATIONS,
  ARTICULATION_ORDER,
  BASE_MASTERY_PER_SEC,
  BASE_OFFLINE_CAP_SEC,
  CHAIRS,
  CHAIR_ORDER,
  DEFAULT_BPM,
  ERAS,
  ETUDES,
  ETUDE_ORDER,
  ETUDE_PASSIVE_CAP_BONUS,
  ETUDE_PASSIVE_MASTERY_BONUS,
  FORMS,
  FORM_ORDER,
  HALLS,
  HALL_ORDER,
  MAX_AD_BOOST_SEC,
  MAX_BPM,
  MIN_BPM,
  MODES,
  MODE_ORDER,
  MOTIFS,
  OFFSTAGE_CAP_BONUS_SEC,
  PIECES,
  PIECE_ORDER,
  REPERTOIRE_BONUS_PER_EXTRA_PIECE,
  REWARDED_BOOST_CHUNK_SEC,
  STARTER_PIECES,
  UPGRADES,
  UPGRADE_ORDER,
  VOICES,
  VOICE_ORDER,
} from './data';
import type {
  ArticulationId,
  ChairId,
  EraDef,
  EtudeId,
  FirstStepsProgress,
  FormId,
  GameState,
  HallId,
  Metrics,
  ModeId,
  MotifId,
  OfflineSummary,
  PieceId,
  PremiereResult,
  SoundPalette,
  ThemeMode,
  UpgradeId,
  VoiceId,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteNonNegative(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function toRoman(num: number): string {
  const numerals: ReadonlyArray<readonly [number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let n = Math.max(1, Math.floor(num));
  if (n > 3999) {
    return `${n}`;
  }
  let out = '';
  for (const [val, sym] of numerals) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function createInitialVoices(): Record<VoiceId, number> {
  return {
    metronome: VOICES.metronome.initialLevel,
    cello: VOICES.cello.initialLevel,
    violin: VOICES.violin.initialLevel,
    flute: VOICES.flute.initialLevel,
    horn: VOICES.horn.initialLevel,
    harp: VOICES.harp.initialLevel,
  };
}

function createInitialUpgrades(): Record<UpgradeId, number> {
  return {
    precision: 0,
    acoustics: 0,
    counterpoint: 0,
    dynamics: 0,
    offstage: 0,
    baton: 0,
  };
}

function createInitialFirstStepsProgress(): FirstStepsProgress {
  return {
    hiredCello: false,
    tunedTempo: false,
    exploredMusic: false,
  };
}

function ensureFirstStepsProgress(state: GameState): FirstStepsProgress {
  if (!state.firstStepsProgress || typeof state.firstStepsProgress !== 'object') {
    state.firstStepsProgress = createInitialFirstStepsProgress();
  }
  return state.firstStepsProgress;
}

function normalizeVoices(raw: unknown): Record<VoiceId, number> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const voices = createInitialVoices();
  for (const id of VOICE_ORDER) {
    const rawVal = source ? source[id] : undefined;
    const minVal = id === 'metronome' ? 1 : 0;
    if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
      voices[id] = Math.max(minVal, Math.floor(rawVal));
    }
  }
  return voices;
}

function normalizeUpgrades(raw: unknown): Record<UpgradeId, number> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const upgrades = createInitialUpgrades();
  for (const id of UPGRADE_ORDER) {
    const rawVal = source ? source[id] : undefined;
    if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
      upgrades[id] = clamp(Math.floor(rawVal), 0, UPGRADES[id].maxLevel);
    }
  }
  return upgrades;
}

export function normalizeSoundPalette(raw: unknown): SoundPalette {
  return raw === 'synth' ? 'synth' : 'acoustic';
}

export function normalizeUnlockedHalls(raw: unknown): HallId[] {
  const unlocked = new Set<HallId>(['cedar_salon']);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && HALL_ORDER.includes(item as HallId)) {
        unlocked.add(item as HallId);
      }
    }
  }
  return HALL_ORDER.filter((id) => unlocked.has(id));
}

export function normalizeUnlockedForms(raw: unknown): FormId[] {
  const unlocked = new Set<FormId>(['strophic']);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && FORM_ORDER.includes(item as FormId)) {
        unlocked.add(item as FormId);
      }
    }
  }
  return FORM_ORDER.filter((id) => unlocked.has(id));
}

export function normalizeUnlockedArticulations(raw: unknown): ArticulationId[] {
  const unlocked = new Set<ArticulationId>(['arco']);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && ARTICULATION_ORDER.includes(item as ArticulationId)) {
        unlocked.add(item as ArticulationId);
      }
    }
  }
  return ARTICULATION_ORDER.filter((id) => unlocked.has(id));
}

export function normalizeUnlockedChairs(raw: unknown): ChairId[] {
  const unlocked = new Set<ChairId>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && CHAIR_ORDER.includes(item as ChairId)) {
        unlocked.add(item as ChairId);
      }
    }
  }
  return CHAIR_ORDER.filter((id) => unlocked.has(id));
}

export function normalizeActiveChairs(raw: unknown, unlocked: readonly ChairId[]): ChairId[] {
  const unlockedSet = new Set<ChairId>(unlocked);
  const active = new Set<ChairId>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        typeof item === 'string' &&
        CHAIR_ORDER.includes(item as ChairId) &&
        unlockedSet.has(item as ChairId)
      ) {
        active.add(item as ChairId);
      }
    }
  }
  return CHAIR_ORDER.filter((id) => active.has(id));
}

export function normalizeCompletedEtudes(raw: unknown): EtudeId[] {
  const completed = new Set<EtudeId>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && ETUDE_ORDER.includes(item as EtudeId)) {
        completed.add(item as EtudeId);
      }
    }
  }
  return ETUDE_ORDER.filter((id) => completed.has(id));
}

export function normalizeUnlockedPieces(raw: unknown): PieceId[] {
  const unlocked = new Set<PieceId>(STARTER_PIECES);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && PIECE_ORDER.includes(item as PieceId)) {
        unlocked.add(item as PieceId);
      }
    }
  }
  return PIECE_ORDER.filter((id) => unlocked.has(id));
}

export function normalizeActiveMotif(
  raw: unknown,
  completedEtudes: readonly EtudeId[]
): MotifId | null {
  if (typeof raw !== 'string' || !MOTIFS[raw as MotifId]) {
    return null;
  }
  const motifId = raw as MotifId;
  for (const etudeId of completedEtudes) {
    if (ETUDES[etudeId]?.motifId === motifId) {
      return motifId;
    }
  }
  return null;
}

export function getEraDef(eraIndex: number): { era: EraDef; isEncore: boolean } {
  const safeIndex = Number.isFinite(eraIndex) ? Math.max(0, Math.floor(eraIndex)) : 0;
  if (safeIndex < ERAS.length) {
    return { era: ERAS[safeIndex], isEncore: false };
  }

  const encoreNumber = safeIndex - ERAS.length + 1;
  const baseMult = Number((3.5 * Math.pow(1.4, encoreNumber)).toFixed(2));
  const harmonyBonus = Number((0.2 + encoreNumber * 0.05).toFixed(2));
  const tempoThresholdBonus = 10 + Math.min(16, encoreNumber * 2);
  const polyrhythmBonus = Number((0.25 + encoreNumber * 0.05).toFixed(2));
  const premiereResonanceGoal = Math.round(3_000_000 * Math.pow(3, encoreNumber));
  const chordProgression = ERAS[safeIndex % ERAS.length].chordProgression;
  const roman = toRoman(encoreNumber);

  return {
    isEncore: true,
    era: {
      index: safeIndex,
      roman: `E-${roman}`,
      name: `Encore ${roman}. Grand Reprise`,
      baseMult,
      harmonyBonus,
      tempoThresholdBonus,
      polyrhythmBonus,
      premiereResonanceGoal,
      chordProgression,
      ruleText: `${baseMult.toFixed(2)}× Era output, +${Math.round(polyrhythmBonus * 100)}% Polyrhythm, +${tempoThresholdBonus} BPM Precision.`,
    },
  };
}

export function createInitialState(nowMs = Date.now()): GameState {
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  return {
    schemaVersion: 1,
    lastSavedAt: safeNow,
    theme: 'ivory',
    soundEnabled: false,
    soundPalette: 'acoustic',
    notificationsEnabled: false,
    hapticsEnabled: true,
    patronUnlocked: false,
    adBoostRemainingSec: 0,
    introCompleted: false,
    firstStepsDismissed: false,
    firstStepsProgress: createInitialFirstStepsProgress(),
    mastery: 0,
    resonance: 0,
    runResonance: 0,
    totalResonance: 0,
    acclaim: 0,
    eraIndex: 0,
    premieres: 0,
    bpm: DEFAULT_BPM,
    mode: 'c_major',
    form: 'strophic',
    unlockedForms: ['strophic'],
    articulation: 'arco',
    unlockedArticulations: ['arco'],
    hall: 'cedar_salon',
    unlockedHalls: ['cedar_salon'],
    unlockedChairs: [],
    activeChairs: [],
    completedEtudes: [],
    activeMotif: null,
    piece: 'morning_prelude',
    unlockedPieces: [...STARTER_PIECES],
    autoSuite: true,
    metronomeClickMuted: false,
    voices: createInitialVoices(),
    upgrades: createInitialUpgrades(),
  };
}

export function getVoiceCost(state: GameState, voiceId: VoiceId): number {
  const def = VOICES[voiceId];
  if (!def) return Infinity;
  const level = Math.max(0, Math.floor(finiteNonNegative(state.voices?.[voiceId], 0)));
  return Math.round(def.baseCost * Math.pow(def.costGrowth, level));
}

export function buyVoice(state: GameState, voiceId: VoiceId): boolean {
  const def = VOICES[voiceId];
  if (!def) return false;
  const cost = getVoiceCost(state, voiceId);
  if (!Number.isFinite(cost) || !Number.isFinite(state.resonance) || state.resonance < cost) {
    return false;
  }
  state.resonance -= cost;
  state.voices[voiceId] = Math.max(0, Math.floor(state.voices[voiceId] || 0)) + 1;
  if (voiceId !== 'metronome') {
    ensureFirstStepsProgress(state).hiredCello = true;
  }
  return true;
}

export function getUpgradeCost(state: GameState, upgradeId: UpgradeId): number {
  const def = UPGRADES[upgradeId];
  if (!def) return Infinity;
  const level = Math.max(0, Math.floor(finiteNonNegative(state.upgrades?.[upgradeId], 0)));
  if (level >= def.maxLevel) return Infinity;
  return Math.round(def.baseCost * Math.pow(def.costGrowth, level));
}

export function buyUpgrade(state: GameState, upgradeId: UpgradeId): boolean {
  const def = UPGRADES[upgradeId];
  if (!def) return false;
  const currentLevel = Math.max(0, Math.floor(finiteNonNegative(state.upgrades?.[upgradeId], 0)));
  if (currentLevel >= def.maxLevel) return false;

  const cost = getUpgradeCost(state, upgradeId);
  if (!Number.isFinite(cost) || !Number.isFinite(state.resonance) || state.resonance < cost) {
    return false;
  }

  state.resonance -= cost;
  state.upgrades[upgradeId] = currentLevel + 1;
  return true;
}

export function setTempo(state: GameState, bpm: number): void {
  if (!Number.isFinite(bpm)) return;
  const clamped = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
  state.bpm = clamped;
  if (clamped !== DEFAULT_BPM) {
    ensureFirstStepsProgress(state).tunedTempo = true;
  }
}

export function setMode(state: GameState, modeId: ModeId): void {
  if (!MODES[modeId]) return;
  state.mode = modeId;
  ensureFirstStepsProgress(state).exploredMusic = true;
}

export function unlockHall(state: GameState, hallId: HallId): boolean {
  const def = HALLS[hallId];
  if (!def) return false;
  const unlocked = normalizeUnlockedHalls(state.unlockedHalls);
  state.unlockedHalls = unlocked;
  if (unlocked.includes(hallId)) return false;

  if (!Number.isFinite(state.resonance) || state.resonance < def.unlockCost) {
    return false;
  }

  state.resonance -= def.unlockCost;
  state.unlockedHalls = normalizeUnlockedHalls([...unlocked, hallId]);
  state.hall = hallId;
  return true;
}

export function setHall(state: GameState, hallId: HallId): boolean {
  if (!HALLS[hallId]) return false;
  const unlocked = normalizeUnlockedHalls(state.unlockedHalls);
  state.unlockedHalls = unlocked;
  if (!unlocked.includes(hallId)) return false;
  state.hall = hallId;
  return true;
}

export function unlockForm(state: GameState, formId: FormId): boolean {
  const def = FORMS[formId];
  if (!def) return false;
  const unlocked = normalizeUnlockedForms(state.unlockedForms);
  state.unlockedForms = unlocked;
  if (unlocked.includes(formId)) return false;

  if (!Number.isFinite(state.resonance) || state.resonance < def.unlockCost) {
    return false;
  }

  state.resonance -= def.unlockCost;
  state.unlockedForms = normalizeUnlockedForms([...unlocked, formId]);
  state.form = formId;
  return true;
}

export function setForm(state: GameState, formId: FormId): boolean {
  if (!FORMS[formId]) return false;
  const unlocked = normalizeUnlockedForms(state.unlockedForms);
  state.unlockedForms = unlocked;
  if (!unlocked.includes(formId)) return false;
  state.form = formId;
  return true;
}

export function unlockArticulation(state: GameState, articulationId: ArticulationId): boolean {
  const def = ARTICULATIONS[articulationId];
  if (!def) return false;
  const unlocked = normalizeUnlockedArticulations(state.unlockedArticulations);
  state.unlockedArticulations = unlocked;
  if (unlocked.includes(articulationId)) return false;

  if (!Number.isFinite(state.resonance) || state.resonance < def.unlockCost) {
    return false;
  }

  state.resonance -= def.unlockCost;
  state.unlockedArticulations = normalizeUnlockedArticulations([...unlocked, articulationId]);
  state.articulation = articulationId;
  return true;
}

export function setArticulation(state: GameState, articulationId: ArticulationId): boolean {
  if (!ARTICULATIONS[articulationId]) return false;
  const unlocked = normalizeUnlockedArticulations(state.unlockedArticulations);
  state.unlockedArticulations = unlocked;
  if (!unlocked.includes(articulationId)) return false;
  state.articulation = articulationId;
  return true;
}

export function unlockChair(state: GameState, chairId: ChairId): boolean {
  const def = CHAIRS[chairId];
  if (!def) return false;
  const unlocked = normalizeUnlockedChairs(state.unlockedChairs);
  state.unlockedChairs = unlocked;
  if (unlocked.includes(chairId)) return false;

  const parentLevel = Math.floor(finiteNonNegative(state.voices?.[def.voiceId], 0));
  if (parentLevel < 1) return false;

  if (!Number.isFinite(state.resonance) || state.resonance < def.unlockCost) {
    return false;
  }

  state.resonance -= def.unlockCost;
  const nextUnlocked = normalizeUnlockedChairs([...unlocked, chairId]);
  state.unlockedChairs = nextUnlocked;
  const active = normalizeActiveChairs(state.activeChairs, nextUnlocked);
  state.activeChairs = normalizeActiveChairs([...active, chairId], nextUnlocked);
  return true;
}

export function toggleChair(state: GameState, chairId: ChairId): boolean {
  if (!CHAIRS[chairId]) return false;
  const unlocked = normalizeUnlockedChairs(state.unlockedChairs);
  state.unlockedChairs = unlocked;
  if (!unlocked.includes(chairId)) return false;

  const active = normalizeActiveChairs(state.activeChairs, unlocked);
  const next = active.includes(chairId)
    ? active.filter((id) => id !== chairId)
    : [...active, chairId];
  state.activeChairs = normalizeActiveChairs(next, unlocked);
  return true;
}

export function canClaimEtude(state: GameState, etudeId: EtudeId): boolean {
  if (!ETUDES[etudeId]) return false;
  const completed = normalizeCompletedEtudes(state.completedEtudes);
  if (completed.includes(etudeId)) return false;
  return computeMetrics(state).claimableEtudes.includes(etudeId);
}

export function claimEtude(state: GameState, etudeId: EtudeId): boolean {
  const def = ETUDES[etudeId];
  if (!def) return false;
  const completed = normalizeCompletedEtudes(state.completedEtudes);
  state.completedEtudes = completed;
  if (completed.includes(etudeId)) return false;
  if (!computeMetrics(state).claimableEtudes.includes(etudeId)) return false;

  state.completedEtudes = normalizeCompletedEtudes([...completed, etudeId]);
  state.activeMotif = def.motifId;
  return true;
}

export function setActiveMotif(state: GameState, motifId: MotifId | null): boolean {
  const completed = normalizeCompletedEtudes(state.completedEtudes);
  state.completedEtudes = completed;
  if (motifId === null) {
    state.activeMotif = null;
    return true;
  }
  const normalized = normalizeActiveMotif(motifId, completed);
  if (normalized === null) return false;
  state.activeMotif = normalized;
  return true;
}

export function unlockPiece(state: GameState, pieceId: PieceId): boolean {
  const def = PIECES[pieceId];
  if (!def) return false;
  const unlocked = normalizeUnlockedPieces(state.unlockedPieces);
  state.unlockedPieces = unlocked;
  if (unlocked.includes(pieceId)) return false;

  if (!Number.isFinite(state.resonance) || state.resonance < def.unlockCost) {
    return false;
  }

  state.resonance -= def.unlockCost;
  state.unlockedPieces = normalizeUnlockedPieces([...unlocked, pieceId]);
  state.piece = pieceId;
  ensureFirstStepsProgress(state).exploredMusic = true;
  return true;
}

export function setPiece(state: GameState, pieceId: PieceId): boolean {
  if (!PIECES[pieceId]) return false;
  const unlocked = normalizeUnlockedPieces(state.unlockedPieces);
  state.unlockedPieces = unlocked;
  if (!unlocked.includes(pieceId)) return false;
  state.piece = pieceId;
  ensureFirstStepsProgress(state).exploredMusic = true;
  return true;
}

export function cyclePiece(state: GameState, direction: 1 | -1, markExplored = true): PieceId {
  const unlocked = normalizeUnlockedPieces(state.unlockedPieces);
  state.unlockedPieces = unlocked;
  const currentIdx = unlocked.indexOf(state.piece);
  const safeIdx = currentIdx >= 0 ? currentIdx : 0;
  const step = direction === -1 ? -1 : 1;
  const nextIdx = ((safeIdx + step) % unlocked.length + unlocked.length) % unlocked.length;
  const nextPiece = unlocked[nextIdx] ?? 'morning_prelude';
  state.piece = nextPiece;
  if (markExplored) {
    ensureFirstStepsProgress(state).exploredMusic = true;
  }
  return nextPiece;
}

export function completeIntro(state: GameState): void {
  state.introCompleted = true;
}

export function reopenIntro(state: GameState): void {
  state.introCompleted = false;
}

export function dismissFirstSteps(state: GameState): void {
  state.firstStepsDismissed = true;
}

export function areFirstStepsComplete(state: GameState): boolean {
  const progress = state.firstStepsProgress;
  if (!progress || typeof progress !== 'object') return false;
  return Boolean(progress.hiredCello && progress.tunedTempo && progress.exploredMusic);
}

export function setAutoSuite(state: GameState, on: boolean): void {
  state.autoSuite = Boolean(on);
}

export function setMetronomeClickMuted(state: GameState, muted: boolean): void {
  state.metronomeClickMuted = Boolean(muted);
}

export function setSoundPalette(state: GameState, palette: SoundPalette): void {
  if (palette !== 'acoustic' && palette !== 'synth') return;
  state.soundPalette = palette;
}

export function grantRewardedBoost(
  state: GameState,
  durationSec = REWARDED_BOOST_CHUNK_SEC
): number {
  const current = clamp(finiteNonNegative(state.adBoostRemainingSec, 0), 0, MAX_AD_BOOST_SEC);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    state.adBoostRemainingSec = current;
    return current;
  }
  const next = clamp(current + durationSec, 0, MAX_AD_BOOST_SEC);
  state.adBoostRemainingSec = next;
  return next;
}

export function unlockPatronPass(state: GameState): void {
  state.patronUnlocked = true;
}

function computePremiereReward(
  mastery: number,
  runResonance: number,
  batonLevel: number
): number {
  const masteryPart = Math.floor(clamp(mastery, 0, 100) / 50); // +2 at 100%
  const resLog = Math.max(0, Math.floor(Math.log10(Math.max(10, runResonance)) - 1));
  const raw = Math.max(3, 1 + masteryPart + resLog);
  const batonMult = 1 + Math.max(0, batonLevel) * 0.15;
  return Math.max(3, Math.round(raw * batonMult));
}

export function computeMetrics(state: GameState): Metrics {
  const voices = normalizeVoices(state.voices);
  const upgrades = normalizeUpgrades(state.upgrades);
  const mode = MODES[state.mode] ?? MODES.c_major;
  const unlockedForms = normalizeUnlockedForms(state.unlockedForms);
  const formId: FormId =
    typeof state.form === 'string' && unlockedForms.includes(state.form) && FORMS[state.form]
      ? state.form
      : 'strophic';
  const form = FORMS[formId];
  const unlockedArticulations = normalizeUnlockedArticulations(state.unlockedArticulations);
  const articulationId: ArticulationId =
    typeof state.articulation === 'string' &&
    unlockedArticulations.includes(state.articulation) &&
    ARTICULATIONS[state.articulation]
      ? state.articulation
      : 'arco';
  const articulation = ARTICULATIONS[articulationId];
  const unlockedHalls = normalizeUnlockedHalls(state.unlockedHalls);
  const hallId: HallId =
    typeof state.hall === 'string' && unlockedHalls.includes(state.hall) && HALLS[state.hall]
      ? state.hall
      : 'cedar_salon';
  const hall = HALLS[hallId];
  const unlockedChairs = normalizeUnlockedChairs(state.unlockedChairs);
  const activeChairPrefs = normalizeActiveChairs(state.activeChairs, unlockedChairs);
  const activeChairs = activeChairPrefs.filter((id) => voices[CHAIRS[id].voiceId] >= 1);
  const completedEtudes = normalizeCompletedEtudes(state.completedEtudes);
  const activeMotif = normalizeActiveMotif(state.activeMotif, completedEtudes);
  const motif = activeMotif ? MOTIFS[activeMotif] : null;
  const unlockedPieces = normalizeUnlockedPieces(state.unlockedPieces);
  const pieceId: PieceId =
    typeof state.piece === 'string' && unlockedPieces.includes(state.piece) && PIECES[state.piece]
      ? state.piece
      : 'morning_prelude';
  const extraUnlockedPieces = Math.max(0, unlockedPieces.length - STARTER_PIECES.length);
  const repertoireMult = 1 + extraUnlockedPieces * REPERTOIRE_BONUS_PER_EXTRA_PIECE;

  const motifHarmonyMult = motif ? motif.harmonyMult : 1;
  const motifHarmonyCapBonus = motif ? motif.harmonyCapBonus : 0;
  const motifPolyrhythmCanonMult = motif ? motif.polyrhythmCanonMult : 1;
  const motifBrassWeightMult = motif ? motif.brassWeightMult : 1;
  const motifCelloGroundingMult = motif ? motif.celloGroundingMult : 1;
  const motifMasteryMult = motif ? motif.masteryMult : 1;
  const motifTempoThresholdOffset = motif ? motif.tempoThresholdOffset : 0;

  const etudePassiveCapBonus = completedEtudes.length * ETUDE_PASSIVE_CAP_BONUS;
  const etudePassiveMasteryMult = 1 + completedEtudes.length * ETUDE_PASSIVE_MASTERY_BONUS;

  const voiceOutputMultByVoice: Partial<Record<VoiceId, number>> = {};
  let chairCelloGroundingMult = 1;
  let chairPolyrhythmCanonMult = 1;
  let chairHarmonyCapBonus = 0;
  let chairTempoThresholdOffset = 0;
  let chairMasteryMult = 1;

  for (const chairId of activeChairs) {
    const chair = CHAIRS[chairId];
    voiceOutputMultByVoice[chair.voiceId] =
      (voiceOutputMultByVoice[chair.voiceId] ?? 1) * chair.voiceOutputMult;
    chairCelloGroundingMult *= chair.celloGroundingMult;
    chairPolyrhythmCanonMult *= chair.polyrhythmCanonMult;
    chairHarmonyCapBonus += chair.harmonyCapBonus;
    chairTempoThresholdOffset += chair.tempoThresholdOffset;
    chairMasteryMult *= chair.masteryMult;
  }

  const { era, isEncore } = getEraDef(state.eraIndex);
  const bpm = clamp(
    Number.isFinite(state.bpm) ? Math.round(state.bpm) : DEFAULT_BPM,
    MIN_BPM,
    MAX_BPM
  );
  const acclaim = finiteNonNegative(state.acclaim, 0);
  const mastery = clamp(finiteNonNegative(state.mastery, 0), 0, 100);
  const runResonance = finiteNonNegative(state.runResonance, 0);
  const adBoostRemainingSec = clamp(
    finiteNonNegative(state.adBoostRemainingSec, 0),
    0,
    MAX_AD_BOOST_SEC
  );

  // 1. Base output & acoustic grounding vs brass weight
  let baseRate = 0;
  let activeVoiceCount = 0;
  let groundingWeight = upgrades.acoustics * 3.5;
  let brassWeight = 0;

  for (const id of VOICE_ORDER) {
    const lvl = voices[id];
    const def = VOICES[id];
    const voiceOutputMult = voiceOutputMultByVoice[id] ?? 1;
    baseRate += lvl * def.baseOutput * voiceOutputMult;
    if (lvl >= 1) activeVoiceCount += 1;
    const voiceGrounding =
      id === 'cello'
        ? def.groundingWeight *
          form.celloGroundingMult *
          chairCelloGroundingMult *
          motifCelloGroundingMult *
          articulation.celloGroundingMult
        : def.groundingWeight;
    groundingWeight += lvl * voiceGrounding;
    brassWeight += lvl * def.brassWeight;
  }
  brassWeight *= hall.brassWeightMult * motifBrassWeightMult * articulation.brassWeightMult;

  // 2. Harmony multiplier
  const counterpointMult = 1 + upgrades.counterpoint * 0.15 + era.harmonyBonus;
  const nonMetronomeLevels: number[] = [];
  for (const id of VOICE_ORDER) {
    if (id !== 'metronome' && voices[id] >= 1) {
      nonMetronomeLevels.push(voices[id]);
    }
  }
  const diversityBonus = nonMetronomeLevels.length * 0.14;

  let stringsSynergy = 0;
  if (voices.cello >= 1 && voices.violin >= 1) {
    const ratio = Math.min(voices.cello, voices.violin) / Math.max(voices.cello, voices.violin);
    stringsSynergy = (0.18 + 0.22 * ratio) * counterpointMult;
  }

  let balanceBonus = 0;
  if (nonMetronomeLevels.length >= 2) {
    const minL = Math.min(...nonMetronomeLevels);
    const maxL = Math.max(...nonMetronomeLevels);
    balanceBonus = 0.25 * (minL / maxL) * counterpointMult;
  }

  const polyrhythmActive = voices.flute >= 1 && (voices.violin >= 1 || voices.cello >= 1);
  const polyrhythmBonus = polyrhythmActive
    ? 0.38 *
      counterpointMult *
      mode.polyrhythmMult *
      form.polyrhythmMult *
      (1 + era.polyrhythmBonus) *
      chairPolyrhythmCanonMult *
      motifPolyrhythmCanonMult *
      articulation.polyrhythmCanonMult
    : 0;

  const canonActive = formId === 'canon' && voices.violin >= 1 && voices.flute >= 1;
  const canonBonus = canonActive
    ? 0.22 *
      counterpointMult *
      chairPolyrhythmCanonMult *
      motifPolyrhythmCanonMult *
      articulation.polyrhythmCanonMult
    : 0;

  const rawHarmony =
    (1.0 + diversityBonus + stringsSynergy + balanceBonus + polyrhythmBonus + canonBonus) *
    mode.harmonyMult *
    hall.harmonyMult *
    form.harmonyMult *
    motifHarmonyMult *
    articulation.harmonyMult;
  const harmonyCap =
    mode.harmonyCap +
    hall.harmonyCapBonus +
    form.harmonyCapBonus +
    chairHarmonyCapBonus +
    etudePassiveCapBonus +
    motifHarmonyCapBonus +
    articulation.harmonyCapBonus;
  const harmonyMult = clamp(rawHarmony, 1.0, harmonyCap);

  // 3. Tempo threshold & multiplier
  const metronomeBonus = Math.min(8, Math.floor((voices.metronome - 1) / 2));
  const optimalBpm = clamp(
    92 +
      metronomeBonus +
      upgrades.precision * 8 +
      era.tempoThresholdBonus +
      mode.tempoThresholdOffset +
      hall.tempoThresholdOffset +
      form.tempoThresholdOffset +
      chairTempoThresholdOffset +
      motifTempoThresholdOffset +
      articulation.tempoThresholdOffset,
    MIN_BPM,
    MAX_BPM
  );
  const tempoMult = bpm / 80;

  // 4. Clarity (Brass Mud + Tempo Fatigue), clamped to [0.40, 1.00]
  let brassMud = 0;
  if (brassWeight > groundingWeight) {
    const excess = brassWeight - groundingWeight;
    brassMud = Math.min(0.48, (excess / Math.max(4, groundingWeight + 4)) * 0.58);
  }

  let tempoFatigue = 0;
  if (bpm > optimalBpm) {
    const over = bpm - optimalBpm;
    tempoFatigue = Math.min(0.55, over * 0.018);
  }

  const rawClarity = clamp(1.0 - (brassMud + tempoFatigue), 0.4, 1.0);
  const clarity = clamp(rawClarity * mode.clarityMult, 0.4, 1.0);

  let clarityHint: string | null = null;
  if (brassMud > 0 && brassMud >= tempoFatigue) {
    const mudCauses: string[] = [];
    if (hall.id === 'stone_vault') {
      mudCauses.push('Stone Vault amplifies Brass (+30%)');
    }
    if (form.id === 'minimalist_phase') {
      mudCauses.push('Minimalist Phase lowers Cello Grounding (−20%)');
    }
    if (articulation.id === 'pizzicato') {
      mudCauses.push('Pizzicato lowers Cello Grounding (−15%)');
    }
    if (mudCauses.length > 0) {
      clarityHint = `Brass Mud: ${mudCauses.join(' & ')} — add Chamber Cello or Hall Acoustics.`;
    } else if (hall.id === 'vienna_hall') {
      clarityHint =
        'Brass Mud: add Chamber Cello or Hall Acoustics to ground French Horns in Vienna Shoebox Hall.';
    } else {
      clarityHint = 'Brass Mud: add Chamber Cello or Cedar Hall Acoustics to ground French Horns.';
    }
  } else if (tempoFatigue > 0) {
    const modifiers: string[] = [];
    if (hall.tempoThresholdOffset < 0) {
      modifiers.push(`${hall.shortName} ${hall.tempoThresholdOffset} BPM`);
    }
    if (form.tempoThresholdOffset < 0) {
      modifiers.push(`${form.shortName} ${form.tempoThresholdOffset} BPM`);
    }
    if (articulation.tempoThresholdOffset < 0) {
      modifiers.push(`${articulation.shortName} ${articulation.tempoThresholdOffset} BPM`);
    }
    for (const chairId of activeChairs) {
      const chair = CHAIRS[chairId];
      if (chair.tempoThresholdOffset < 0) {
        modifiers.push(`${chair.shortName} ${chair.tempoThresholdOffset} BPM`);
      }
    }
    if (motif && motif.tempoThresholdOffset < 0) {
      modifiers.push(`${motif.shortName} ${motif.tempoThresholdOffset} BPM`);
    }
    clarityHint =
      modifiers.length > 0
        ? `Tempo Fatigue: above ${optimalBpm} BPM (${modifiers.join(', ')}) — lower Tempo or upgrade Precision.`
        : `Tempo Fatigue: above ${optimalBpm} BPM optimal threshold — lower Tempo or upgrade Precision.`;
  }

  // 5. Era, Acclaim, Repertoire, and Boost multipliers (Boost capped at 2x, never stacks)
  const acclaimMult = 1 + acclaim * 0.25;
  const eraMult = era.baseMult * acclaimMult * repertoireMult;
  const boostMult = state.patronUnlocked || adBoostRemainingSec > 0 ? 2.0 : 1.0;

  const resPerSec = baseRate * harmonyMult * tempoMult * clarity * eraMult * boostMult;

  // 6. Movement Mastery progression
  const harpBonus = 1 + voices.harp * 0.08;
  const voiceMasteryBonus = 1 + Math.max(0, activeVoiceCount - 1) * 0.08;
  const dynamicsMult = 1 + upgrades.dynamics * 0.2;
  const clarityFactor = 0.5 + 0.5 * clarity;
  const masteryPerSec =
    BASE_MASTERY_PER_SEC *
    mode.masteryMult *
    hall.masteryMult *
    form.masteryMult *
    chairMasteryMult *
    etudePassiveMasteryMult *
    motifMasteryMult *
    articulation.masteryMult *
    repertoireMult *
    harpBonus *
    voiceMasteryBonus *
    dynamicsMult *
    clarityFactor;

  const fullClarity = clarity >= 0.999;
  const completedSet = new Set<EtudeId>(completedEtudes);
  const claimableEtudes: EtudeId[] = [];
  if (fullClarity) {
    if (!completedSet.has('chamber_balance') && activeVoiceCount >= 4 && polyrhythmActive) {
      claimableEtudes.push('chamber_balance');
    }
    if (!completedSet.has('brass_discipline') && voices.horn >= 2 && brassMud === 0) {
      claimableEtudes.push('brass_discipline');
    }
    if (!completedSet.has('allegro_precision') && bpm >= 112 && tempoFatigue === 0) {
      claimableEtudes.push('allegro_precision');
    }
    if (
      !completedSet.has('symphonic_architecture') &&
      activeVoiceCount >= VOICE_ORDER.length &&
      (formId !== 'strophic' || hallId !== 'cedar_salon')
    ) {
      claimableEtudes.push('symphonic_architecture');
    }
  }

  const secondsToFullMastery =
    mastery >= 100 ? 0 : masteryPerSec <= 0 ? Infinity : (100 - mastery) / masteryPerSec;

  const offlineCapSec = BASE_OFFLINE_CAP_SEC + upgrades.offstage * OFFSTAGE_CAP_BONUS_SEC;
  const premiereReady = mastery >= 100 || runResonance >= era.premiereResonanceGoal;
  const acclaimPreview = premiereReady
    ? computePremiereReward(mastery, runResonance, upgrades.baton)
    : 0;

  return {
    bpm,
    optimalBpm,
    modeId: mode.id,
    formId,
    articulationId,
    hallId: hall.id,
    pieceId,
    repertoireMult,
    activeChairs,
    completedEtudes,
    claimableEtudes,
    activeMotif,
    era,
    isEncore,
    baseRate,
    harmonyMult,
    tempoMult,
    clarity,
    eraMult,
    acclaimMult,
    boostMult,
    resPerSec,
    masteryPerSec,
    secondsToFullMastery,
    canPremiere: premiereReady,
    acclaimPreview,
    offlineCapSec,
    polyrhythmActive,
    canonActive,
    activeVoiceCount,
    brassWeight,
    groundingWeight,
    brassMud,
    tempoFatigue,
    clarityHint,
  };
}

function advanceStateByDuration(state: GameState, seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;

  const applySlice = (sliceSec: number): void => {
    const metrics = computeMetrics(state);
    const resGain = metrics.resPerSec * sliceSec;
    state.resonance = finiteNonNegative(state.resonance, 0) + resGain;
    state.runResonance = finiteNonNegative(state.runResonance, 0) + resGain;
    state.totalResonance = finiteNonNegative(state.totalResonance, 0) + resGain;
    state.mastery = clamp(
      finiteNonNegative(state.mastery, 0) + metrics.masteryPerSec * sliceSec,
      0,
      100
    );
  };

  if (state.patronUnlocked || state.adBoostRemainingSec <= 0) {
    applySlice(seconds);
    return 0;
  }

  const boostUsed = Math.min(seconds, state.adBoostRemainingSec);
  const unboosted = seconds - boostUsed;

  applySlice(boostUsed);
  state.adBoostRemainingSec = Math.max(0, state.adBoostRemainingSec - boostUsed);

  if (unboosted > 0) {
    applySlice(unboosted);
  }

  return boostUsed;
}

export function tick(state: GameState, dtSeconds: number): void {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
  advanceStateByDuration(state, dtSeconds);
}

export function simulateOffline(state: GameState, elapsedSeconds: number): OfflineSummary {
  const masteryBefore = clamp(finiteNonNegative(state.mastery, 0), 0, 100);
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) {
    return {
      requestedSeconds: Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0,
      appliedSeconds: 0,
      capped: false,
      resonanceGained: 0,
      masteryBefore,
      masteryAfter: masteryBefore,
      hitFullMastery: false,
      boostUsedSeconds: 0,
    };
  }

  const metricsBefore = computeMetrics(state);
  const appliedSeconds = Math.min(elapsedSeconds, metricsBefore.offlineCapSec);
  const capped = elapsedSeconds > metricsBefore.offlineCapSec;
  const resonanceBefore = finiteNonNegative(state.resonance, 0);

  const boostUsedSeconds = advanceStateByDuration(state, appliedSeconds);

  const masteryAfter = clamp(finiteNonNegative(state.mastery, 0), 0, 100);
  const resonanceGained = Math.max(0, state.resonance - resonanceBefore);

  return {
    requestedSeconds: elapsedSeconds,
    appliedSeconds,
    capped,
    resonanceGained,
    masteryBefore,
    masteryAfter,
    hitFullMastery: masteryBefore < 100 && masteryAfter >= 100,
    boostUsedSeconds,
  };
}

export function canPremiere(state: GameState): boolean {
  const { era } = getEraDef(state.eraIndex);
  return (
    finiteNonNegative(state.mastery, 0) >= 100 ||
    finiteNonNegative(state.runResonance, 0) >= era.premiereResonanceGoal
  );
}

export function premiere(state: GameState): PremiereResult | null {
  if (!canPremiere(state)) return null;

  const metrics = computeMetrics(state);
  const acclaimGained = metrics.acclaimPreview;
  const previousEraIndex = Math.max(0, Math.floor(finiteNonNegative(state.eraIndex, 0)));
  const newEraIndex = previousEraIndex + 1;
  const { era: newEra, isEncore } = getEraDef(newEraIndex);

  state.resonance = 0;
  state.runResonance = 0;
  state.mastery = 0;
  state.acclaim = finiteNonNegative(state.acclaim, 0) + acclaimGained;
  state.eraIndex = newEraIndex;
  state.premieres = Math.max(0, Math.floor(finiteNonNegative(state.premieres, 0))) + 1;
  state.voices = createInitialVoices();
  state.upgrades = createInitialUpgrades();
  const unlockedForms = normalizeUnlockedForms(state.unlockedForms);
  state.unlockedForms = unlockedForms;
  state.form = unlockedForms.includes(state.form) ? state.form : 'strophic';
  const unlockedArticulations = normalizeUnlockedArticulations(state.unlockedArticulations);
  state.unlockedArticulations = unlockedArticulations;
  state.articulation = unlockedArticulations.includes(state.articulation)
    ? state.articulation
    : 'arco';
  const unlockedHalls = normalizeUnlockedHalls(state.unlockedHalls);
  state.unlockedHalls = unlockedHalls;
  state.hall = unlockedHalls.includes(state.hall) ? state.hall : 'cedar_salon';
  const unlockedChairs = normalizeUnlockedChairs(state.unlockedChairs);
  state.unlockedChairs = unlockedChairs;
  state.activeChairs = normalizeActiveChairs(state.activeChairs, unlockedChairs);
  const completedEtudes = normalizeCompletedEtudes(state.completedEtudes);
  state.completedEtudes = completedEtudes;
  state.activeMotif = normalizeActiveMotif(state.activeMotif, completedEtudes);
  const unlockedPieces = normalizeUnlockedPieces(state.unlockedPieces);
  state.unlockedPieces = unlockedPieces;
  state.piece = unlockedPieces.includes(state.piece) ? state.piece : 'morning_prelude';
  state.autoSuite = typeof state.autoSuite === 'boolean' ? state.autoSuite : true;
  state.metronomeClickMuted =
    typeof state.metronomeClickMuted === 'boolean' ? state.metronomeClickMuted : false;
  state.soundPalette = normalizeSoundPalette(state.soundPalette);
  state.introCompleted = true;
  state.firstStepsDismissed = true;
  const progress = ensureFirstStepsProgress(state);
  state.firstStepsProgress = {
    hiredCello: Boolean(progress.hiredCello),
    tunedTempo: Boolean(progress.tunedTempo),
    exploredMusic: Boolean(progress.exploredMusic),
  };

  return {
    acclaimGained,
    totalAcclaim: state.acclaim,
    previousEraIndex,
    newEraIndex,
    newEra,
    premieres: state.premieres,
    isEncore,
  };
}

export function serializeState(state: GameState, nowMs = Date.now()): string {
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  const unlockedForms = normalizeUnlockedForms(state.unlockedForms);
  const form: FormId =
    typeof state.form === 'string' && unlockedForms.includes(state.form)
      ? state.form
      : 'strophic';
  const unlockedArticulations = normalizeUnlockedArticulations(state.unlockedArticulations);
  const articulation: ArticulationId =
    typeof state.articulation === 'string' && unlockedArticulations.includes(state.articulation)
      ? state.articulation
      : 'arco';
  const unlockedHalls = normalizeUnlockedHalls(state.unlockedHalls);
  const hall: HallId =
    typeof state.hall === 'string' && unlockedHalls.includes(state.hall)
      ? state.hall
      : 'cedar_salon';
  const unlockedChairs = normalizeUnlockedChairs(state.unlockedChairs);
  const activeChairs = normalizeActiveChairs(state.activeChairs, unlockedChairs);
  const completedEtudes = normalizeCompletedEtudes(state.completedEtudes);
  const activeMotif = normalizeActiveMotif(state.activeMotif, completedEtudes);
  const unlockedPieces = normalizeUnlockedPieces(state.unlockedPieces);
  const piece: PieceId =
    typeof state.piece === 'string' && unlockedPieces.includes(state.piece)
      ? state.piece
      : 'morning_prelude';
  const autoSuite = typeof state.autoSuite === 'boolean' ? state.autoSuite : true;
  const metronomeClickMuted =
    typeof state.metronomeClickMuted === 'boolean' ? state.metronomeClickMuted : false;
  const soundPalette = normalizeSoundPalette(state.soundPalette);
  const rawProgress =
    state.firstStepsProgress && typeof state.firstStepsProgress === 'object'
      ? state.firstStepsProgress
      : null;
  const firstStepsProgress: FirstStepsProgress = {
    hiredCello: Boolean(rawProgress?.hiredCello),
    tunedTempo: Boolean(rawProgress?.tunedTempo),
    exploredMusic: Boolean(rawProgress?.exploredMusic),
  };
  const snapshot: GameState = {
    ...deserializeState(null, safeNow),
    ...state,
    schemaVersion: 1,
    lastSavedAt: safeNow,
    soundPalette,
    introCompleted: Boolean(state.introCompleted),
    firstStepsDismissed: Boolean(state.firstStepsDismissed),
    firstStepsProgress,
    form,
    unlockedForms,
    articulation,
    unlockedArticulations,
    hall,
    unlockedHalls,
    unlockedChairs,
    activeChairs,
    completedEtudes,
    activeMotif,
    piece,
    unlockedPieces,
    autoSuite,
    metronomeClickMuted,
    voices: normalizeVoices(state.voices),
    upgrades: normalizeUpgrades(state.upgrades),
  };
  return JSON.stringify(snapshot);
}

export function deserializeState(raw: string | null, nowMs = Date.now()): GameState {
  const defaults = createInitialState(nowMs);
  if (!raw || typeof raw !== 'string') {
    return defaults;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaults;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return defaults;
  }

  const obj = parsed as Record<string, unknown>;
  const theme: ThemeMode = obj.theme === 'concert' ? 'concert' : 'ivory';
  const soundPalette: SoundPalette = normalizeSoundPalette(obj.soundPalette);
  const mode: ModeId =
    typeof obj.mode === 'string' && MODE_ORDER.includes(obj.mode as ModeId)
      ? (obj.mode as ModeId)
      : defaults.mode;

  const unlockedForms = normalizeUnlockedForms(obj.unlockedForms);
  const form: FormId =
    typeof obj.form === 'string' && unlockedForms.includes(obj.form as FormId)
      ? (obj.form as FormId)
      : defaults.form;

  const unlockedArticulations = normalizeUnlockedArticulations(obj.unlockedArticulations);
  const articulation: ArticulationId =
    typeof obj.articulation === 'string' &&
    unlockedArticulations.includes(obj.articulation as ArticulationId)
      ? (obj.articulation as ArticulationId)
      : defaults.articulation;

  const unlockedHalls = normalizeUnlockedHalls(obj.unlockedHalls);
  const hall: HallId =
    typeof obj.hall === 'string' && unlockedHalls.includes(obj.hall as HallId)
      ? (obj.hall as HallId)
      : defaults.hall;

  const unlockedChairs = normalizeUnlockedChairs(obj.unlockedChairs);
  const activeChairs = normalizeActiveChairs(obj.activeChairs, unlockedChairs);
  const completedEtudes = normalizeCompletedEtudes(obj.completedEtudes);
  const activeMotif = normalizeActiveMotif(obj.activeMotif, completedEtudes);
  const unlockedPieces = normalizeUnlockedPieces(obj.unlockedPieces);
  const piece: PieceId =
    typeof obj.piece === 'string' && unlockedPieces.includes(obj.piece as PieceId)
      ? (obj.piece as PieceId)
      : defaults.piece;
  const autoSuite = typeof obj.autoSuite === 'boolean' ? obj.autoSuite : defaults.autoSuite;
  const metronomeClickMuted =
    typeof obj.metronomeClickMuted === 'boolean'
      ? obj.metronomeClickMuted
      : defaults.metronomeClickMuted;

  const bpm =
    typeof obj.bpm === 'number' && Number.isFinite(obj.bpm)
      ? clamp(Math.round(obj.bpm), MIN_BPM, MAX_BPM)
      : defaults.bpm;

  const eraIndex =
    typeof obj.eraIndex === 'number' && Number.isFinite(obj.eraIndex)
      ? clamp(Math.floor(obj.eraIndex), 0, 10_000)
      : defaults.eraIndex;

  const premieres =
    typeof obj.premieres === 'number' && Number.isFinite(obj.premieres)
      ? Math.max(0, Math.floor(obj.premieres))
      : defaults.premieres;

  const lastSavedAt =
    typeof obj.lastSavedAt === 'number' && Number.isFinite(obj.lastSavedAt) && obj.lastSavedAt > 0
      ? obj.lastSavedAt
      : defaults.lastSavedAt;

  const voices = normalizeVoices(obj.voices);
  const upgrades = normalizeUpgrades(obj.upgrades);
  const totalResonance = finiteNonNegative(obj.totalResonance, 0);
  const hasLegacyProgress =
    totalResonance > 0 || premieres > 0 || voices.cello > 0 || voices.violin > 0;
  const introCompleted =
    typeof obj.introCompleted === 'boolean' ? obj.introCompleted : hasLegacyProgress;
  const firstStepsDismissed =
    typeof obj.firstStepsDismissed === 'boolean'
      ? obj.firstStepsDismissed
      : hasLegacyProgress;
  const rawProgress =
    obj.firstStepsProgress &&
    typeof obj.firstStepsProgress === 'object' &&
    !Array.isArray(obj.firstStepsProgress)
      ? (obj.firstStepsProgress as Record<string, unknown>)
      : null;
  const firstStepsProgress: FirstStepsProgress = {
    hiredCello:
      typeof rawProgress?.hiredCello === 'boolean'
        ? rawProgress.hiredCello
        : voices.cello > 0,
    tunedTempo:
      typeof rawProgress?.tunedTempo === 'boolean'
        ? rawProgress.tunedTempo
        : bpm !== DEFAULT_BPM,
    exploredMusic:
      typeof rawProgress?.exploredMusic === 'boolean'
        ? rawProgress.exploredMusic
        : mode !== 'c_major' ||
          piece !== 'morning_prelude' ||
          unlockedPieces.length > STARTER_PIECES.length,
  };

  return {
    schemaVersion: 1,
    lastSavedAt,
    theme,
    soundEnabled: typeof obj.soundEnabled === 'boolean' ? obj.soundEnabled : defaults.soundEnabled,
    soundPalette,
    notificationsEnabled:
      typeof obj.notificationsEnabled === 'boolean'
        ? obj.notificationsEnabled
        : defaults.notificationsEnabled,
    hapticsEnabled:
      typeof obj.hapticsEnabled === 'boolean' ? obj.hapticsEnabled : defaults.hapticsEnabled,
    patronUnlocked:
      typeof obj.patronUnlocked === 'boolean' ? obj.patronUnlocked : defaults.patronUnlocked,
    adBoostRemainingSec: clamp(
      finiteNonNegative(obj.adBoostRemainingSec, 0),
      0,
      MAX_AD_BOOST_SEC
    ),
    introCompleted,
    firstStepsDismissed,
    firstStepsProgress,
    mastery: clamp(finiteNonNegative(obj.mastery, 0), 0, 100),
    resonance: finiteNonNegative(obj.resonance, 0),
    runResonance: finiteNonNegative(obj.runResonance, 0),
    totalResonance,
    acclaim: finiteNonNegative(obj.acclaim, 0),
    eraIndex,
    premieres,
    bpm,
    mode,
    form,
    unlockedForms,
    articulation,
    unlockedArticulations,
    hall,
    unlockedHalls,
    unlockedChairs,
    activeChairs,
    completedEtudes,
    activeMotif,
    piece,
    unlockedPieces,
    autoSuite,
    metronomeClickMuted,
    voices,
    upgrades,
  };
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs === 0) return '0';
  if (abs < 10) return `${sign}${abs.toFixed(2)}`;
  if (abs < 100) return `${sign}${abs.toFixed(1)}`;
  if (abs < 1000) return `${sign}${Math.floor(abs)}`;

  const suffixes = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
  const tier = Math.min(suffixes.length - 1, Math.floor(Math.log10(abs) / 3));
  const scaled = abs / Math.pow(1000, tier);
  const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${sign}${scaled.toFixed(decimals)}${suffixes[tier]}`;
}

export function formatDuration(seconds: number): string {
  if (seconds === Infinity) return '∞';
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';

  const total = Math.floor(seconds);
  if (total === 0) return '1s';

  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
  }
  return `${secs}s`;
}
