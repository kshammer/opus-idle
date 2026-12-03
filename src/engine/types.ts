export type VoiceId = 'metronome' | 'cello' | 'violin' | 'flute' | 'horn' | 'harp';

export type ModeId = 'c_major' | 'd_dorian' | 'a_minor' | 'f_lydian';

export type FormId = 'strophic' | 'canon' | 'passacaglia' | 'minimalist_phase';

export type HallId = 'cedar_salon' | 'vienna_hall' | 'stone_vault';

export type ArticulationId = 'arco' | 'pizzicato' | 'con_sordino';

export type ChairId = 'contrabass' | 'clarinet' | 'celesta';

export type EtudeId =
  | 'chamber_balance'
  | 'brass_discipline'
  | 'allegro_precision'
  | 'symphonic_architecture';

export type MotifId =
  | 'hemiola_spark'
  | 'stopped_horn_echo'
  | 'baroque_trill'
  | 'contrapuntal_inversion';

export type PieceId =
  | 'morning_prelude'
  | 'nocturne_velvet'
  | 'gymnopedie_drift'
  | 'brandenburg_dialogue'
  | 'valse_triste'
  | 'glassworks_pulse'
  | 'pastoral_horizon'
  | 'midnight_fantasia';

export type UpgradeId =
  | 'precision'
  | 'acoustics'
  | 'counterpoint'
  | 'dynamics'
  | 'offstage'
  | 'baton';

export type ThemeMode = 'ivory' | 'concert';

export type SoundPalette = 'acoustic' | 'synth';

export interface FirstStepsProgress {
  hiredCello: boolean;
  tunedTempo: boolean;
  exploredMusic: boolean;
}

export interface VoiceDef {
  id: VoiceId;
  name: string;
  shortName: string;
  section: 'Pulse' | 'Strings' | 'Woodwinds' | 'Brass' | 'Percussion';
  role: string;
  baseOutput: number;
  baseCost: number;
  costGrowth: number;
  groundingWeight: number;
  brassWeight: number;
  initialLevel: number;
  steps: readonly number[];
}

export interface ModeDef {
  id: ModeId;
  name: string;
  tag: string;
  summary: string;
  tonicMidi: number;
  scaleSemitones: readonly number[];
  clarityMult: number;
  polyrhythmMult: number;
  masteryMult: number;
  harmonyMult: number;
  harmonyCap: number;
  tempoThresholdOffset: number;
}

export interface FormDef {
  id: FormId;
  name: string;
  shortName: string;
  tag: string;
  summary: string;
  unlockCost: number;
  harmonyMult: number;
  harmonyCapBonus: number;
  polyrhythmMult: number;
  masteryMult: number;
  tempoThresholdOffset: number;
  celloGroundingMult: number;
}

export interface HallDef {
  id: HallId;
  name: string;
  shortName: string;
  tag: string;
  summary: string;
  unlockCost: number;
  harmonyMult: number;
  harmonyCapBonus: number;
  tempoThresholdOffset: number;
  brassWeightMult: number;
  masteryMult: number;
  reverbWet: number;
  reverbFeedback: number;
  reverbDampingHz: number;
  tapDelaysSec: readonly [number, number, number, number];
  stereoWidth: number;
}

export interface ArticulationDef {
  id: ArticulationId;
  name: string;
  shortName: string;
  tag: string;
  summary: string;
  unlockCost: number;
  harmonyMult: number;
  harmonyCapBonus: number;
  polyrhythmCanonMult: number;
  celloGroundingMult: number;
  brassWeightMult: number;
  masteryMult: number;
  tempoThresholdOffset: number;
}

export interface ChairDef {
  id: ChairId;
  voiceId: VoiceId;
  name: string;
  shortName: string;
  tag: string;
  summary: string;
  unlockCost: number;
  voiceOutputMult: number;
  celloGroundingMult: number;
  polyrhythmCanonMult: number;
  harmonyCapBonus: number;
  masteryMult: number;
  tempoThresholdOffset: number;
}

export interface EtudeDef {
  id: EtudeId;
  roman: string;
  name: string;
  goal: string;
  motifId: MotifId;
}

export interface MotifDef {
  id: MotifId;
  name: string;
  shortName: string;
  tag: string;
  summary: string;
  harmonyMult: number;
  harmonyCapBonus: number;
  polyrhythmCanonMult: number;
  brassWeightMult: number;
  celloGroundingMult: number;
  masteryMult: number;
  tempoThresholdOffset: number;
}

export interface PieceDef {
  id: PieceId;
  title: string;
  subtitle: string;
  style: string;
  mood: string;
  meter?: string;
  barsPerCycle: number;
  stepsPerBar: number;
  unlockCost: number;
  suggestedBpm: number;
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  category: 'Technique' | 'Hall';
  description: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
}

export interface EraDef {
  index: number;
  roman: string;
  name: string;
  baseMult: number;
  harmonyBonus: number;
  tempoThresholdBonus: number;
  polyrhythmBonus: number;
  premiereResonanceGoal: number;
  chordProgression: readonly number[];
  ruleText: string;
}

export interface GameState {
  schemaVersion: 1;
  lastSavedAt: number;
  theme: ThemeMode;
  soundEnabled: boolean;
  soundPalette: SoundPalette;
  notificationsEnabled: boolean;
  hapticsEnabled: boolean;
  patronUnlocked: boolean;
  adBoostRemainingSec: number;
  introCompleted: boolean;
  firstStepsDismissed: boolean;
  firstStepsProgress: FirstStepsProgress;
  mastery: number;
  resonance: number;
  runResonance: number;
  totalResonance: number;
  acclaim: number;
  eraIndex: number;
  premieres: number;
  bpm: number;
  mode: ModeId;
  form: FormId;
  unlockedForms: FormId[];
  articulation: ArticulationId;
  unlockedArticulations: ArticulationId[];
  hall: HallId;
  unlockedHalls: HallId[];
  unlockedChairs: ChairId[];
  activeChairs: ChairId[];
  completedEtudes: EtudeId[];
  activeMotif: MotifId | null;
  piece: PieceId;
  unlockedPieces: PieceId[];
  autoSuite: boolean;
  metronomeClickMuted: boolean;
  voices: Record<VoiceId, number>;
  upgrades: Record<UpgradeId, number>;
}

export interface Metrics {
  bpm: number;
  optimalBpm: number;
  modeId: ModeId;
  formId: FormId;
  articulationId: ArticulationId;
  hallId: HallId;
  pieceId: PieceId;
  repertoireMult: number;
  activeChairs: ChairId[];
  completedEtudes: EtudeId[];
  claimableEtudes: EtudeId[];
  activeMotif: MotifId | null;
  era: EraDef;
  isEncore: boolean;
  baseRate: number;
  harmonyMult: number;
  tempoMult: number;
  clarity: number;
  eraMult: number;
  acclaimMult: number;
  boostMult: number;
  resPerSec: number;
  masteryPerSec: number;
  secondsToFullMastery: number;
  canPremiere: boolean;
  acclaimPreview: number;
  offlineCapSec: number;
  polyrhythmActive: boolean;
  canonActive: boolean;
  activeVoiceCount: number;
  brassWeight: number;
  groundingWeight: number;
  brassMud: number;
  tempoFatigue: number;
  clarityHint: string | null;
}

export interface OfflineSummary {
  requestedSeconds: number;
  appliedSeconds: number;
  capped: boolean;
  resonanceGained: number;
  masteryBefore: number;
  masteryAfter: number;
  hitFullMastery: boolean;
  boostUsedSeconds: number;
}

export interface PremiereResult {
  acclaimGained: number;
  totalAcclaim: number;
  previousEraIndex: number;
  newEraIndex: number;
  newEra: EraDef;
  premieres: number;
  isEncore: boolean;
}
