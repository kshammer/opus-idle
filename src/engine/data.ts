import type {
  ArticulationDef,
  ArticulationId,
  ChairDef,
  ChairId,
  EraDef,
  EtudeDef,
  EtudeId,
  FormDef,
  FormId,
  HallDef,
  HallId,
  ModeDef,
  ModeId,
  MotifDef,
  MotifId,
  PieceDef,
  PieceId,
  UpgradeDef,
  UpgradeId,
  VoiceDef,
  VoiceId,
} from './types';

export const MIN_BPM = 60;
export const MAX_BPM = 140;
export const DEFAULT_BPM = 84;

export const MAX_AD_BOOST_SEC = 43_200; // 12 hours
export const REWARDED_BOOST_CHUNK_SEC = 14_400; // 4 hours
export const BASE_OFFLINE_CAP_SEC = 43_200; // 12 hours
export const OFFSTAGE_CAP_BONUS_SEC = 7_200; // +2 hours per level, max 24h at level 6

export const BASE_MASTERY_PER_SEC = 100 / 9000; // ~2.5 hours at 1.0x baseline

export const VOICE_ORDER: readonly VoiceId[] = [
  'metronome',
  'cello',
  'violin',
  'flute',
  'horn',
  'harp',
];

export const VOICES: Record<VoiceId, VoiceDef> = {
  metronome: {
    id: 'metronome',
    name: 'Pulse Metronome',
    shortName: 'Pulse',
    section: 'Pulse',
    role: 'Tempo anchor & steady quarter-note beat',
    baseOutput: 1.0,
    baseCost: 10,
    costGrowth: 1.15,
    groundingWeight: 0.3,
    brassWeight: 0,
    initialLevel: 1,
    steps: [0, 4, 8, 12],
  },
  cello: {
    id: 'cello',
    name: 'Chamber Cello',
    shortName: 'Cello',
    section: 'Strings',
    role: 'Warm bass foundation; grounds Brass Mud',
    baseOutput: 4.5,
    baseCost: 15,
    costGrowth: 1.18,
    groundingWeight: 2.2,
    brassWeight: 0,
    initialLevel: 0,
    steps: [0, 8],
  },
  violin: {
    id: 'violin',
    name: 'Solo Violin',
    shortName: 'Violin',
    section: 'Strings',
    role: 'Melodic arpeggio; strong synergy with Cello',
    baseOutput: 14,
    baseCost: 90,
    costGrowth: 1.2,
    groundingWeight: 1.1,
    brassWeight: 0,
    initialLevel: 0,
    steps: [0, 2, 4, 6, 8, 10, 12, 14],
  },
  flute: {
    id: 'flute',
    name: 'Concert Flute',
    shortName: 'Flute',
    section: 'Woodwinds',
    role: 'Unlocks 3:2 Polyrhythm with Violin or Cello',
    baseOutput: 42,
    baseCost: 380,
    costGrowth: 1.22,
    groundingWeight: 0.9,
    brassWeight: 0,
    initialLevel: 0,
    steps: [0, 6, 12],
  },
  horn: {
    id: 'horn',
    name: 'French Horn',
    shortName: 'Horn',
    section: 'Brass',
    role: 'High power; creates Mud if Brass outweighs Strings & Acoustics',
    baseOutput: 150,
    baseCost: 1400,
    costGrowth: 1.24,
    groundingWeight: 0,
    brassWeight: 3.0,
    initialLevel: 0,
    steps: [0, 8],
  },
  harp: {
    id: 'harp',
    name: 'Harp & Timpani',
    shortName: 'Harp',
    section: 'Percussion',
    role: 'Boosts Resonance & Movement Mastery speed',
    baseOutput: 480,
    baseCost: 5500,
    costGrowth: 1.26,
    groundingWeight: 1.4,
    brassWeight: 0,
    initialLevel: 0,
    steps: [1, 5, 9, 13],
  },
};

export const UPGRADE_ORDER: readonly UpgradeId[] = [
  'precision',
  'acoustics',
  'counterpoint',
  'dynamics',
  'offstage',
  'baton',
];

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  precision: {
    id: 'precision',
    name: 'Ensemble Precision',
    category: 'Technique',
    description: 'Raises optimal Tempo threshold by +8 BPM per level.',
    baseCost: 45,
    costGrowth: 2.2,
    maxLevel: 7,
  },
  acoustics: {
    id: 'acoustics',
    name: 'Cedar Hall Acoustics',
    category: 'Hall',
    description: 'Adds +3.5 acoustic grounding per level to absorb Brass Mud.',
    baseCost: 120,
    costGrowth: 2.3,
    maxLevel: 8,
  },
  counterpoint: {
    id: 'counterpoint',
    name: 'Counterpoint Theory',
    category: 'Technique',
    description: 'Boosts voice-pair & polyrhythm Harmony bonus by +15% per level.',
    baseCost: 80,
    costGrowth: 2.1,
    maxLevel: 8,
  },
  dynamics: {
    id: 'dynamics',
    name: 'Expressive Dynamics',
    category: 'Technique',
    description: 'Speeds up Movement Mastery progression by +20% per level.',
    baseCost: 180,
    costGrowth: 2.3,
    maxLevel: 6,
  },
  offstage: {
    id: 'offstage',
    name: 'Offstage Rehearsal',
    category: 'Hall',
    description: 'Extends offline rehearsal cap by +2h per level (up to 24h).',
    baseCost: 90,
    costGrowth: 2.4,
    maxLevel: 6,
  },
  baton: {
    id: 'baton',
    name: "Conductor's Baton",
    category: 'Hall',
    description: 'Increases Acclaim earned on Premiere by +15% per level.',
    baseCost: 450,
    costGrowth: 2.6,
    maxLevel: 5,
  },
};

export const MODE_ORDER: readonly ModeId[] = ['c_major', 'd_dorian', 'a_minor', 'f_lydian'];

export const MODES: Record<ModeId, ModeDef> = {
  c_major: {
    id: 'c_major',
    name: 'C Major',
    tag: 'Balanced',
    summary: '+10% Clarity buffer',
    tonicMidi: 60, // C4
    scaleSemitones: [0, 2, 4, 5, 7, 9, 11, 12],
    clarityMult: 1.1,
    polyrhythmMult: 1.0,
    masteryMult: 1.0,
    harmonyMult: 1.0,
    harmonyCap: 3.5,
    tempoThresholdOffset: 0,
  },
  d_dorian: {
    id: 'd_dorian',
    name: 'D Dorian',
    tag: 'Polyrhythmic',
    summary: '+25% Polyrhythm bonus',
    tonicMidi: 62, // D4
    scaleSemitones: [0, 2, 3, 5, 7, 9, 10, 12],
    clarityMult: 1.0,
    polyrhythmMult: 1.25,
    masteryMult: 1.0,
    harmonyMult: 1.0,
    harmonyCap: 3.5,
    tempoThresholdOffset: 0,
  },
  a_minor: {
    id: 'a_minor',
    name: 'A Minor',
    tag: 'Reflective',
    summary: '+30% Mastery speed',
    tonicMidi: 57, // A3
    scaleSemitones: [0, 2, 3, 5, 7, 8, 10, 12],
    clarityMult: 1.0,
    polyrhythmMult: 1.0,
    masteryMult: 1.3,
    harmonyMult: 1.0,
    harmonyCap: 3.5,
    tempoThresholdOffset: 0,
  },
  f_lydian: {
    id: 'f_lydian',
    name: 'F Lydian',
    tag: 'Expansive',
    summary: '+20% Harmony, -8 BPM limit',
    tonicMidi: 65, // F4
    scaleSemitones: [0, 2, 4, 6, 7, 9, 11, 12],
    clarityMult: 1.0,
    polyrhythmMult: 1.0,
    masteryMult: 1.0,
    harmonyMult: 1.2,
    harmonyCap: 4.2,
    tempoThresholdOffset: -8,
  },
};

export const FORM_ORDER: readonly FormId[] = [
  'strophic',
  'canon',
  'passacaglia',
  'minimalist_phase',
];

export const FORMS: Record<FormId, FormDef> = {
  strophic: {
    id: 'strophic',
    name: 'Strophic',
    shortName: 'Strophic',
    tag: 'Balanced',
    summary: 'Classic stanzaic baseline · full Tempo & Grounding',
    unlockCost: 0,
    harmonyMult: 1.0,
    harmonyCapBonus: 0,
    polyrhythmMult: 1.0,
    masteryMult: 1.0,
    tempoThresholdOffset: 0,
    celloGroundingMult: 1.0,
  },
  canon: {
    id: 'canon',
    name: 'Imitative Canon',
    shortName: 'Canon',
    tag: 'Counterpoint',
    summary: '+14% Harmony · Violin+Flute Canon Echo · −4 BPM',
    unlockCost: 650,
    harmonyMult: 1.14,
    harmonyCapBonus: 0.35,
    polyrhythmMult: 1.0,
    masteryMult: 1.0,
    tempoThresholdOffset: -4,
    celloGroundingMult: 1.0,
  },
  passacaglia: {
    id: 'passacaglia',
    name: 'Passacaglia',
    shortName: 'Passacaglia',
    tag: 'Ground Bass',
    summary: '+35% Cello Grounding · +18% Mastery · +8% Harmony · −6 BPM',
    unlockCost: 4_800,
    harmonyMult: 1.08,
    harmonyCapBonus: 0.25,
    polyrhythmMult: 1.0,
    masteryMult: 1.18,
    tempoThresholdOffset: -6,
    celloGroundingMult: 1.35,
  },
  minimalist_phase: {
    id: 'minimalist_phase',
    name: 'Minimalist Phase',
    shortName: 'Phase',
    tag: 'Polyrhythmic',
    summary: '+10 BPM limit · +35% Polyrhythm · −20% Cello Grounding',
    unlockCost: 18_000,
    harmonyMult: 1.0,
    harmonyCapBonus: 0.3,
    polyrhythmMult: 1.35,
    masteryMult: 1.05,
    tempoThresholdOffset: 10,
    celloGroundingMult: 0.8,
  },
};

const CANON_STEPS: Record<VoiceId, readonly number[]> = {
  metronome: [0, 4, 8, 12],
  cello: [0, 8],
  violin: [0, 2, 4, 6, 8, 10, 12, 14],
  flute: [4, 6, 8, 10, 12, 14],
  horn: [0, 8],
  harp: [3, 7, 11, 15],
};

const PASSACAGLIA_VIOLIN_BARS: readonly (readonly number[])[] = [
  [0, 8],
  [0, 4, 8, 12],
  [0, 2, 4, 6, 8, 10, 12, 14],
  [0, 2, 3, 6, 8, 10, 11, 14],
];

const PASSACAGLIA_FIXED_STEPS: Partial<Record<VoiceId, readonly number[]>> = {
  metronome: [0, 4, 8, 12],
  cello: [0, 4, 8, 12],
  horn: [0],
  harp: [0, 6, 12],
};

const PHASE_FLUTE_BASE = [0, 3, 6, 10, 12] as const;
const PHASE_HARP_BASE = [1, 5, 9, 13] as const;

const PHASE_FIXED_STEPS: Partial<Record<VoiceId, readonly number[]>> = {
  metronome: [0, 4, 8, 12],
  cello: [0, 3, 6, 8, 11, 14],
  violin: [0, 2, 4, 6, 8, 10, 12, 14],
};

export function getFormVoiceSteps(
  formId: FormId,
  voiceId: VoiceId,
  measure = 0
): readonly number[] {
  const m = Number.isFinite(measure) ? Math.max(0, Math.floor(measure)) : 0;
  const bar = m % 4;
  const fallback = VOICES[voiceId]?.steps ?? [];

  switch (formId) {
    case 'canon':
      return CANON_STEPS[voiceId] ?? fallback;
    case 'passacaglia':
      if (voiceId === 'violin') {
        return PASSACAGLIA_VIOLIN_BARS[bar] ?? PASSACAGLIA_VIOLIN_BARS[0];
      }
      if (voiceId === 'flute') {
        return bar % 2 === 0 ? [4, 12] : [2, 6, 10, 14];
      }
      return PASSACAGLIA_FIXED_STEPS[voiceId] ?? fallback;
    case 'minimalist_phase':
      if (voiceId === 'flute') {
        const shift = m % 8;
        return PHASE_FLUTE_BASE.map((s) => (s + shift) % 16);
      }
      if (voiceId === 'horn') {
        return m % 2 === 0 ? [0] : [8];
      }
      if (voiceId === 'harp') {
        const shift = (m % 4) * 2;
        return PHASE_HARP_BASE.map((s) => (s + shift) % 16);
      }
      return PHASE_FIXED_STEPS[voiceId] ?? fallback;
    case 'strophic':
    default:
      return fallback;
  }
}

export const ARTICULATION_ORDER: readonly ArticulationId[] = ['arco', 'pizzicato', 'con_sordino'];

export const ARTICULATIONS: Record<ArticulationId, ArticulationDef> = {
  arco: {
    id: 'arco',
    name: 'Arco',
    shortName: 'Arco',
    tag: 'Bowed',
    summary: 'Bowed concert baseline · full Grounding & Harmony',
    unlockCost: 0,
    harmonyMult: 1.0,
    harmonyCapBonus: 0,
    polyrhythmCanonMult: 1.0,
    celloGroundingMult: 1.0,
    brassWeightMult: 1.0,
    masteryMult: 1.0,
    tempoThresholdOffset: 0,
  },
  pizzicato: {
    id: 'pizzicato',
    name: 'Pizzicato',
    shortName: 'Pizz.',
    tag: 'Plucked',
    summary: '+8 BPM limit · +15% Poly/Canon · −15% Cello Grounding · −5% Harmony',
    unlockCost: 950,
    harmonyMult: 0.95,
    harmonyCapBonus: 0,
    polyrhythmCanonMult: 1.15,
    celloGroundingMult: 0.85,
    brassWeightMult: 1.0,
    masteryMult: 1.0,
    tempoThresholdOffset: 8,
  },
  con_sordino: {
    id: 'con_sordino',
    name: 'Con Sordino',
    shortName: 'Sordino',
    tag: 'Muted',
    summary: '−20% Brass Weight · +18% Mastery · +6% Harmony · +0.25 Cap · −6 BPM',
    unlockCost: 3_400,
    harmonyMult: 1.06,
    harmonyCapBonus: 0.25,
    polyrhythmCanonMult: 1.0,
    celloGroundingMult: 1.0,
    brassWeightMult: 0.8,
    masteryMult: 1.18,
    tempoThresholdOffset: -6,
  },
};

export const HALL_ORDER: readonly HallId[] = ['cedar_salon', 'vienna_hall', 'stone_vault'];

export const HALLS: Record<HallId, HallDef> = {
  cedar_salon: {
    id: 'cedar_salon',
    name: 'Cedar Salon',
    shortName: 'Salon',
    tag: 'Intimate',
    summary: 'Crisp baseline · full Tempo ceiling',
    unlockCost: 0,
    harmonyMult: 1.0,
    harmonyCapBonus: 0,
    tempoThresholdOffset: 0,
    brassWeightMult: 1.0,
    masteryMult: 1.0,
    reverbWet: 0.14,
    reverbFeedback: 0.18,
    reverbDampingHz: 2600,
    tapDelaysSec: [0.019, 0.029, 0.043, 0.061],
    stereoWidth: 0.75,
  },
  vienna_hall: {
    id: 'vienna_hall',
    name: 'Vienna Shoebox Hall',
    shortName: 'Vienna',
    tag: 'Golden Bloom',
    summary: '+12% Harmony · −15% Brass · +5% Mastery · −4 BPM',
    unlockCost: 1_200,
    harmonyMult: 1.12,
    harmonyCapBonus: 0.4,
    tempoThresholdOffset: -4,
    brassWeightMult: 0.85,
    masteryMult: 1.05,
    reverbWet: 0.3,
    reverbFeedback: 0.38,
    reverbDampingHz: 2150,
    tapDelaysSec: [0.031, 0.047, 0.071, 0.097],
    stereoWidth: 0.95,
  },
  stone_vault: {
    id: 'stone_vault',
    name: 'Stone Vault',
    shortName: 'Vault',
    tag: 'Cathedral Tail',
    summary: '+25% Mastery · +18% Harmony · +30% Brass · −12 BPM',
    unlockCost: 12_000,
    harmonyMult: 1.18,
    harmonyCapBonus: 0.6,
    tempoThresholdOffset: -12,
    brassWeightMult: 1.3,
    masteryMult: 1.25,
    reverbWet: 0.45,
    reverbFeedback: 0.54,
    reverbDampingHz: 1500,
    tapDelaysSec: [0.049, 0.079, 0.113, 0.151],
    stereoWidth: 1.0,
  },
};

export const CHAIR_ORDER: readonly ChairId[] = ['contrabass', 'clarinet', 'celesta'];

export const CHAIRS: Record<ChairId, ChairDef> = {
  contrabass: {
    id: 'contrabass',
    voiceId: 'cello',
    name: "Contrabass 16'",
    shortName: "16' Bass",
    tag: 'Sub-Octave',
    summary: '+45% Cello · +40% Grounding · −4 BPM',
    unlockCost: 320,
    voiceOutputMult: 1.45,
    celloGroundingMult: 1.4,
    polyrhythmCanonMult: 1.0,
    harmonyCapBonus: 0,
    masteryMult: 1.0,
    tempoThresholdOffset: -4,
  },
  clarinet: {
    id: 'clarinet',
    voiceId: 'flute',
    name: 'Chalumeau Clarinet',
    shortName: 'Clarinet',
    tag: 'Warm Reed',
    summary: '+40% Flute · +25% Poly/Canon · +0.20 Cap · −8% Mastery',
    unlockCost: 2_400,
    voiceOutputMult: 1.4,
    celloGroundingMult: 1.0,
    polyrhythmCanonMult: 1.25,
    harmonyCapBonus: 0.2,
    masteryMult: 0.92,
    tempoThresholdOffset: 0,
  },
  celesta: {
    id: 'celesta',
    voiceId: 'harp',
    name: 'Celesta Bell-Plate',
    shortName: 'Celesta',
    tag: 'Bell Shimmer',
    summary: '+35% Harp · +18% Mastery · +0.25 Cap · −4 BPM',
    unlockCost: 9_500,
    voiceOutputMult: 1.35,
    celloGroundingMult: 1.0,
    polyrhythmCanonMult: 1.0,
    harmonyCapBonus: 0.25,
    masteryMult: 1.18,
    tempoThresholdOffset: -4,
  },
};

export function getVoiceChair(voiceId: VoiceId): ChairDef | null {
  for (const id of CHAIR_ORDER) {
    const def = CHAIRS[id];
    if (def.voiceId === voiceId) {
      return def;
    }
  }
  return null;
}

export const ETUDE_PASSIVE_CAP_BONUS = 0.05;
export const ETUDE_PASSIVE_MASTERY_BONUS = 0.04;

export const ETUDE_ORDER: readonly EtudeId[] = [
  'chamber_balance',
  'brass_discipline',
  'allegro_precision',
  'symphonic_architecture',
];

export const ETUDES: Record<EtudeId, EtudeDef> = {
  chamber_balance: {
    id: 'chamber_balance',
    roman: 'I',
    name: 'Study in Counterpoint',
    goal: '4+ active voices with 3:2 Polyrhythm at 100% Clarity',
    motifId: 'hemiola_spark',
  },
  brass_discipline: {
    id: 'brass_discipline',
    roman: 'II',
    name: 'Study in Brass Balance',
    goal: 'French Horn Lv. 2+ with zero Brass Mud (100% Clarity)',
    motifId: 'stopped_horn_echo',
  },
  allegro_precision: {
    id: 'allegro_precision',
    roman: 'III',
    name: 'Study in Allegro Precision',
    goal: 'Conduct at 112+ BPM with zero Tempo Fatigue (100% Clarity)',
    motifId: 'baroque_trill',
  },
  symphonic_architecture: {
    id: 'symphonic_architecture',
    roman: 'IV',
    name: 'Study in Acoustic Architecture',
    goal: 'All 6 voices active in an unlocked Form or Venue at 100% Clarity',
    motifId: 'contrapuntal_inversion',
  },
};

export const MOTIF_ORDER: readonly MotifId[] = [
  'hemiola_spark',
  'stopped_horn_echo',
  'baroque_trill',
  'contrapuntal_inversion',
];

export const MOTIFS: Record<MotifId, MotifDef> = {
  hemiola_spark: {
    id: 'hemiola_spark',
    name: 'Hemiola Spark',
    shortName: 'Hemiola',
    tag: '3:2 Accent',
    summary: '+15% Poly/Canon · +0.15 Cap · −2 BPM',
    harmonyMult: 1.0,
    harmonyCapBonus: 0.15,
    polyrhythmCanonMult: 1.15,
    brassWeightMult: 1.0,
    celloGroundingMult: 1.0,
    masteryMult: 1.0,
    tempoThresholdOffset: -2,
  },
  stopped_horn_echo: {
    id: 'stopped_horn_echo',
    name: 'Stopped Horn Echo',
    shortName: 'Horn Echo',
    tag: 'Muted Brass',
    summary: '−15% Brass Weight · +6% Harmony · −2 BPM',
    harmonyMult: 1.06,
    harmonyCapBonus: 0,
    polyrhythmCanonMult: 1.0,
    brassWeightMult: 0.85,
    celloGroundingMult: 1.0,
    masteryMult: 1.0,
    tempoThresholdOffset: -2,
  },
  baroque_trill: {
    id: 'baroque_trill',
    name: 'Baroque Ornament',
    shortName: 'Trill',
    tag: 'Cadence Trill',
    summary: '+6 BPM limit · +8% Mastery · −5% Cello Grounding',
    harmonyMult: 1.0,
    harmonyCapBonus: 0,
    polyrhythmCanonMult: 1.0,
    brassWeightMult: 1.0,
    celloGroundingMult: 0.95,
    masteryMult: 1.08,
    tempoThresholdOffset: 6,
  },
  contrapuntal_inversion: {
    id: 'contrapuntal_inversion',
    name: 'Contrapuntal Inversion',
    shortName: 'Mirror',
    tag: 'Mirror Voice',
    summary: '+10% Harmony · +0.25 Cap · +10% Mastery · −4 BPM',
    harmonyMult: 1.1,
    harmonyCapBonus: 0.25,
    polyrhythmCanonMult: 1.0,
    brassWeightMult: 1.0,
    celloGroundingMult: 1.0,
    masteryMult: 1.1,
    tempoThresholdOffset: -4,
  },
};

export const REPERTOIRE_BONUS_PER_EXTRA_PIECE = 0.04;

export const STARTER_PIECES: readonly PieceId[] = [
  'morning_prelude',
  'nocturne_velvet',
  'gymnopedie_drift',
];

export const PIECE_ORDER: readonly PieceId[] = [
  'morning_prelude',
  'nocturne_velvet',
  'gymnopedie_drift',
  'brandenburg_dialogue',
  'valse_triste',
  'glassworks_pulse',
  'pastoral_horizon',
  'midnight_fantasia',
];

export const PIECES: Record<PieceId, PieceDef> = {
  morning_prelude: {
    id: 'morning_prelude',
    title: 'Morning Prelude',
    subtitle: 'Flowing chamber phrases with an intimate B-section interlude',
    style: 'Chamber Baroque',
    mood: 'Warm & Flowing',
    barsPerCycle: 16,
    stepsPerBar: 16,
    unlockCost: 0,
    suggestedBpm: 84,
  },
  nocturne_velvet: {
    id: 'nocturne_velvet',
    title: 'Nocturne in Velvet',
    subtitle: 'Singing lyrical cantabile over softly breathing broken chords',
    style: 'Romantic Nocturne',
    mood: 'Tender & Spacious',
    barsPerCycle: 16,
    stepsPerBar: 16,
    unlockCost: 0,
    suggestedBpm: 72,
  },
  gymnopedie_drift: {
    id: 'gymnopedie_drift',
    title: 'Gymnopédie Drift',
    subtitle: 'Floating 3/4 major-seventh pads and delicate solo sighs',
    style: 'Impressionist Ambient',
    mood: 'Floating & Serene',
    barsPerCycle: 16,
    stepsPerBar: 12,
    unlockCost: 0,
    suggestedBpm: 68,
  },
  brandenburg_dialogue: {
    id: 'brandenburg_dialogue',
    title: 'Brandenburg Dialogue',
    subtitle: 'Playful antiphonal call-and-response between strings and winds',
    style: 'Contrapuntal',
    mood: 'Crisp Call & Response',
    barsPerCycle: 16,
    stepsPerBar: 16,
    unlockCost: 220,
    suggestedBpm: 92,
  },
  valse_triste: {
    id: 'valse_triste',
    title: 'Valse Triste',
    subtitle: 'Sweeping Viennese 3/4 waltz with romantic legato swells',
    style: 'Viennese 3/4 Waltz',
    mood: 'Sweeping Triple Meter',
    barsPerCycle: 16,
    stepsPerBar: 12,
    unlockCost: 850,
    suggestedBpm: 88,
  },
  glassworks_pulse: {
    id: 'glassworks_pulse',
    title: 'Glassworks Pulse',
    subtitle: 'Hypnotic 3+3+2 rippling arpeggios beneath soaring winds',
    style: 'Minimalist Arpeggio',
    mood: 'Hypnotic & Evolving',
    barsPerCycle: 16,
    stepsPerBar: 16,
    unlockCost: 2_200,
    suggestedBpm: 104,
  },
  pastoral_horizon: {
    id: 'pastoral_horizon',
    title: 'Pastoral Horizon',
    subtitle: 'Wide open-fifth drones, noble horn themes, and sunlit flutes',
    style: 'Open-Fifth Cinematic',
    mood: 'Wide & Luminous',
    barsPerCycle: 16,
    stepsPerBar: 16,
    unlockCost: 5_500,
    suggestedBpm: 78,
  },
  midnight_fantasia: {
    id: 'midnight_fantasia',
    title: 'Midnight Fantasia',
    subtitle: 'Chromatic lament bass, moonlit duet interlude, and full climax',
    style: 'Late-Romantic',
    mood: 'Dramatic & Chromatic',
    barsPerCycle: 16,
    stepsPerBar: 16,
    unlockCost: 13_500,
    suggestedBpm: 80,
  },
};

export const ERAS: readonly EraDef[] = [
  {
    index: 0,
    roman: 'I',
    name: 'I. Chamber Prelude',
    baseMult: 1.0,
    harmonyBonus: 0,
    tempoThresholdBonus: 0,
    polyrhythmBonus: 0,
    premiereResonanceGoal: 25_000,
    chordProgression: [0, 3, 4, 0],
    ruleText: 'Intimate acoustic baseline (1.00× Era output).',
  },
  {
    index: 1,
    roman: 'II',
    name: 'II. Baroque Counterpoint',
    baseMult: 1.5,
    harmonyBonus: 0.15,
    tempoThresholdBonus: 0,
    polyrhythmBonus: 0,
    premiereResonanceGoal: 120_000,
    chordProgression: [0, 4, 5, 2],
    ruleText: '1.50× Era output & +15% Counterpoint Harmony.',
  },
  {
    index: 2,
    roman: 'III',
    name: 'III. Classical Sonata',
    baseMult: 2.25,
    harmonyBonus: 0.15,
    tempoThresholdBonus: 8,
    polyrhythmBonus: 0,
    premiereResonanceGoal: 600_000,
    chordProgression: [0, 1, 4, 0],
    ruleText: '2.25× Era output, +15% Harmony, +8 BPM Precision.',
  },
  {
    index: 3,
    roman: 'IV',
    name: 'IV. Minimalist Polyrhythm',
    baseMult: 3.5,
    harmonyBonus: 0.2,
    tempoThresholdBonus: 10,
    polyrhythmBonus: 0.25,
    premiereResonanceGoal: 3_000_000,
    chordProgression: [0, 5, 3, 4],
    ruleText: '3.50× Era output, +25% Polyrhythm, +10 BPM Precision.',
  },
];
