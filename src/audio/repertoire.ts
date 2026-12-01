import { PIECES, getFormVoiceSteps } from '../engine/data';
import type { FormId, PieceId, VoiceId } from '../engine/types';

export interface PieceNoteEvent {
  degree: number;
  semitoneOffset?: number;
  octaveOffset?: number;
  gainMult?: number;
  decayMult?: number;
  cutoffMult?: number;
  absoluteDegree?: boolean;
  extraDegrees?: readonly number[];
}

type BarVoiceMap = Readonly<Record<number, PieceNoteEvent>>;

interface PieceScore {
  id: PieceId;
  stepsPerBar: 12 | 16;
  sections: readonly [string, string, string, string];
  chordRoots: readonly number[]; // length 16
  phraseGain: readonly number[]; // length 16 (0.84 -> 1.08 dynamic breathing arc)
  metronome: readonly (readonly number[])[]; // length 16
  voices: Record<Exclude<VoiceId, 'metronome'>, readonly BarVoiceMap[]>; // length 16 per voice
}

type NoteSpec = [
  step: number,
  degree: number,
  decayMult?: number,
  opts?: Omit<PieceNoteEvent, 'degree' | 'decayMult'>,
];

function bar(...notes: NoteSpec[]): BarVoiceMap {
  const out: Record<number, PieceNoteEvent> = {};
  for (const [step, degree, decayMult, opts] of notes) {
    out[step] = {
      degree,
      ...(decayMult !== undefined ? { decayMult } : {}),
      ...(opts ?? {}),
    };
  }
  return out;
}

const REST: BarVoiceMap = {};

// Helper for concise repeated bar arrays
function repeatBars(pattern: readonly BarVoiceMap[], count = 16): readonly BarVoiceMap[] {
  const out: BarVoiceMap[] = [];
  for (let i = 0; i < count; i++) {
    out.push(pattern[i % pattern.length]);
  }
  return out;
}

const METRO_4_4: readonly number[] = [0, 4, 8, 12];
const METRO_3_4: readonly number[] = [0, 4, 8];
const METRO_SILENT: readonly number[] = [];

// -----------------------------------------------------------------------------
// 1. Morning Prelude (16-step 4/4, Chamber Baroque)
// Progression: I–V–vi–iii | IV–I–ii–V | vi–iii–IV–I | IV–ii–V–I
// Note: Bars 0, 1, 3 preserve Cycle 1-5 audio step contracts cleanly.
// -----------------------------------------------------------------------------
const MORNING_PRELUDE: PieceScore = {
  id: 'morning_prelude',
  stepsPerBar: 16,
  sections: ['I · Theme A', 'II · Variation', 'III · Bridge', 'IV · Finale'],
  chordRoots: [0, 4, 5, 2, 3, 0, 1, 4, 5, 2, 3, 0, 3, 1, 4, 0],
  phraseGain: [
    0.94, 0.96, 0.98, 0.95,
    0.98, 1.01, 1.03, 0.99,
    0.86, 0.85, 0.88, 0.91,
    1.0, 1.04, 1.07, 0.96,
  ],
  metronome: [
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
  ],
  voices: {
    cello: [
      // A (bars 0-3): warm half-note chamber foundation [0, 8]
      bar([0, 0, 6.5], [8, 4, 6.0]),
      bar([0, 0, 6.5], [8, 2, 6.0]),
      bar([0, 0, 6.5], [8, 4, 6.0]),
      bar([0, 0, 6.5], [8, 2, 6.0]),
      // A' (bars 4-7): lyrical walking bass motion
      bar([0, 0, 5.5], [8, 2, 5.0], [12, 4, 4.0]),
      bar([0, 0, 6.5], [8, 4, 5.5]),
      bar([0, 0, 5.5], [8, 2, 5.0], [12, 1, 4.0]),
      bar([0, 0, 6.5], [8, 4, 6.0]),
      // B (bars 8-11): sustained whole-bar chamber drones
      bar([0, 0, 12.0, { gainMult: 0.88 }]),
      bar([0, 0, 12.0, { gainMult: 0.86 }]),
      bar([0, 0, 11.5, { gainMult: 0.9 }]),
      bar([0, 0, 7.0], [8, 4, 6.5]),
      // A'' (bars 12-15): returning warmth into tonic cadence
      bar([0, 0, 6.0], [8, 2, 5.5], [12, 4, 4.0]),
      bar([0, 0, 6.0], [8, 4, 5.5]),
      bar([0, 0, 5.5], [8, 2, 5.0], [12, 4, 4.5]),
      bar([0, 0, 13.0, { gainMult: 1.05 }]),
    ],
    violin: [
      // A (bars 0-3): singing Baroque melody (bar 0 has 0,6,12; bar 1 includes 12)
      bar([0, 0, 2.4], [2, 2, 2.2], [4, 4, 2.6], [6, 2, 2.4], [8, 4, 3.0], [10, 6, 2.4], [12, 4, 3.6]),
      bar([0, 4, 3.2], [4, 2, 2.8], [6, 3, 2.4], [8, 2, 3.4], [12, 0, 4.0]),
      bar([0, 2, 2.8], [2, 4, 2.2], [4, 5, 3.2], [8, 4, 2.8], [10, 2, 2.4], [12, 0, 3.8]),
      bar([0, 2, 3.4], [4, 4, 2.8], [8, 3, 3.2], [12, 2, 4.2]),
      // A' (bars 4-7): higher register lyrical expansion
      bar([0, 4, 2.8], [2, 5, 2.2], [4, 7, 3.2], [6, 6, 2.4], [8, 4, 3.0], [12, 2, 3.8]),
      bar([0, 4, 2.6], [2, 6, 2.2], [4, 7, 3.6], [8, 5, 2.8], [10, 4, 2.4], [12, 2, 3.6]),
      bar([0, 2, 2.8], [4, 4, 2.8], [6, 5, 2.4], [8, 6, 3.2], [12, 4, 3.6]),
      bar([0, 4, 3.0], [4, 2, 2.8], [8, 1, 3.4], [12, 0, 4.4]),
      // B (bars 8-11): intimate spacious phrases with rests
      bar([0, 4, 5.2, { gainMult: 0.9 }], [8, 2, 5.6, { gainMult: 0.85 }]),
      bar([4, 4, 4.8, { gainMult: 0.88 }], [10, 5, 4.2, { gainMult: 0.84 }]),
      bar([0, 6, 4.4, { gainMult: 0.92 }], [6, 4, 4.6, { gainMult: 0.88 }], [12, 2, 4.2]),
      bar([0, 4, 4.0], [4, 2, 3.6], [8, 0, 6.2]),
      // A'' (bars 12-15): glowing return & resolution
      bar([0, 4, 2.6], [2, 5, 2.2], [4, 7, 3.2], [8, 5, 2.6], [10, 4, 2.4], [12, 2, 3.4]),
      bar([0, 2, 2.6], [2, 4, 2.4], [4, 6, 3.4], [8, 5, 2.8], [12, 4, 3.6]),
      bar([0, 4, 3.0], [4, 6, 2.6], [6, 7, 2.8], [8, 6, 3.2], [12, 4, 3.6]),
      bar([0, 7, 6.0], [8, 4, 7.5, { gainMult: 0.95 }]),
    ],
    flute: [
      // A (bars 0-3): gentle 3:2 counterpoint (bar 0 has 0, 6, 12)
      bar([0, 4, 3.2], [6, 7, 3.8], [12, 6, 3.4]),
      bar([6, 4, 4.0], [12, 2, 4.2]),
      bar([0, 4, 3.6], [6, 6, 3.8], [12, 4, 3.8]),
      bar([6, 7, 4.6], [12, 4, 4.4]),
      // A' (bars 4-7)
      bar([0, 7, 3.8], [6, 6, 3.6], [12, 4, 3.8]),
      bar([4, 7, 4.0], [10, 6, 3.6], [14, 4, 3.2]),
      bar([0, 6, 3.6], [6, 7, 4.2], [12, 5, 3.8]),
      bar([0, 4, 4.4], [8, 2, 5.2]),
      // B (bars 8-11): singing flute duet answering violin
      bar([4, 7, 5.0, { gainMult: 1.08 }], [12, 6, 4.8]),
      bar([0, 4, 4.8, { gainMult: 1.05 }], [8, 7, 5.6, { gainMult: 1.08 }]),
      bar([2, 7, 4.4], [8, 6, 4.8], [14, 4, 3.6]),
      bar([4, 6, 4.2], [10, 4, 5.2]),
      // A'' (bars 12-15)
      bar([0, 7, 3.6], [6, 9, 4.0], [12, 7, 3.8]),
      bar([0, 6, 3.6], [6, 7, 4.0], [12, 6, 3.8]),
      bar([0, 7, 4.0], [6, 9, 4.2], [12, 7, 4.4]),
      bar([0, 7, 9.5, { gainMult: 1.04 }]),
    ],
    horn: [
      // A (bars 0-3)
      bar([0, 0, 6.0], [8, 2, 5.5]),
      bar([0, 0, 6.5]),
      bar([0, 0, 6.0], [8, 2, 5.5]),
      bar([0, 0, 7.0]),
      // A' (bars 4-7)
      bar([0, 0, 6.5], [8, 4, 5.5]),
      bar([0, 0, 7.0]),
      bar([0, 0, 6.0], [8, 2, 5.5]),
      bar([0, 0, 8.0]),
      // B (bars 8-11): horn rests for intimate chamber interlude, re-enters bar 11
      REST,
      REST,
      REST,
      bar([0, 0, 9.5, { gainMult: 0.78 }]),
      // A'' (bars 12-15): warm brass swell
      bar([0, 0, 6.5], [8, 2, 6.0]),
      bar([0, 0, 6.5], [8, 4, 6.0]),
      bar([0, 0, 7.5], [8, 2, 6.5]),
      bar([0, 0, 12.0, { gainMult: 1.05 }]),
    ],
    harp: [
      // A (bars 0-3): delicate offbeat arpeggios [1, 5, 9, 13]
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 7, 3.4], [13, 4, 3.2]),
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 6, 3.4], [13, 4, 3.2]),
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 7, 3.4], [13, 4, 3.2]),
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 6, 3.4], [13, 2, 3.2]),
      // A' (bars 4-7)
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 7, 3.4], [13, 9, 3.4]),
      bar([1, 4, 3.2], [5, 7, 3.2], [9, 9, 3.4], [13, 7, 3.2]),
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 6, 3.4], [13, 4, 3.2]),
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 7, 3.8], [13, 4, 3.4]),
      // B (bars 8-11): sparser translucent sparkles
      bar([2, 4, 4.2], [10, 7, 4.4]),
      bar([2, 2, 4.2], [10, 6, 4.4]),
      bar([2, 4, 4.2], [6, 7, 4.0], [10, 9, 4.4]),
      bar([2, 4, 4.0], [10, 7, 4.6]),
      // A'' (bars 12-15)
      bar([1, 2, 3.2], [5, 4, 3.2], [9, 7, 3.4], [13, 9, 3.4]),
      bar([1, 2, 3.2], [5, 6, 3.2], [9, 7, 3.4], [13, 4, 3.2]),
      bar([1, 4, 3.2], [5, 6, 3.2], [9, 7, 3.6], [13, 9, 3.6]),
      bar([1, 4, 5.0], [5, 7, 5.5], [9, 9, 6.0]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 2. Nocturne in Velvet (16-step 4/4, Romantic Nocturne)
// Progression: I–vi–IV–V | I–iii–ii–V | vi–IV–I–V | IV–ii–V–I
// Tender Chopin-like singing melody with 6ths/7ths, breathing rests, hushed B-section.
// -----------------------------------------------------------------------------
const NOCTURNE_VELVET: PieceScore = {
  id: 'nocturne_velvet',
  stepsPerBar: 16,
  sections: ['I · Nocturne A', 'II · Cantabile', 'III · Stillness', 'IV · Coda'],
  chordRoots: [0, 5, 3, 4, 0, 2, 1, 4, 5, 3, 0, 4, 3, 1, 4, 0],
  phraseGain: [
    0.88, 0.92, 0.95, 0.91,
    0.95, 0.99, 1.02, 0.96,
    0.84, 0.85, 0.87, 0.9,
    1.01, 1.05, 1.04, 0.89,
  ],
  metronome: [
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
  ],
  voices: {
    cello: [
      // A: lush broken-chord nocturne bass (root -> 5th -> 10th -> 5th)
      bar([0, 0, 5.2], [4, 4, 4.4, { gainMult: 0.78 }], [8, 9, 4.6, { gainMult: 0.72 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.2], [4, 4, 4.4, { gainMult: 0.78 }], [8, 7, 4.6, { gainMult: 0.72 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.2], [4, 4, 4.4, { gainMult: 0.78 }], [8, 6, 4.6, { gainMult: 0.74 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.4], [4, 4, 4.4, { gainMult: 0.78 }], [8, 6, 4.6, { gainMult: 0.72 }], [12, 2, 4.2, { gainMult: 0.74 }]),
      // A': deeper lyrical roll
      bar([0, 0, 5.2], [4, 4, 4.4, { gainMult: 0.8 }], [8, 9, 4.8, { gainMult: 0.74 }], [12, 7, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.2], [4, 4, 4.4, { gainMult: 0.78 }], [8, 7, 4.8, { gainMult: 0.74 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.2], [4, 4, 4.4, { gainMult: 0.78 }], [8, 6, 4.8, { gainMult: 0.74 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 6.0], [4, 4, 4.8, { gainMult: 0.78 }], [8, 6, 5.8, { gainMult: 0.74 }]),
      // B (bars 8-11): slow velvet half-note swells
      bar([0, 0, 9.5, { gainMult: 0.82 }], [8, 4, 8.5, { gainMult: 0.72 }]),
      bar([0, 0, 9.5, { gainMult: 0.82 }], [8, 2, 8.5, { gainMult: 0.72 }]),
      bar([0, 0, 9.5, { gainMult: 0.84 }], [8, 4, 8.5, { gainMult: 0.74 }]),
      bar([0, 0, 12.0, { gainMult: 0.82 }]),
      // A'' (bars 12-15): warm return into peaceful coda
      bar([0, 0, 5.4], [4, 4, 4.6, { gainMult: 0.8 }], [8, 9, 4.8, { gainMult: 0.76 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.4], [4, 4, 4.6, { gainMult: 0.8 }], [8, 6, 4.8, { gainMult: 0.76 }], [12, 4, 4.4, { gainMult: 0.76 }]),
      bar([0, 0, 5.6], [4, 4, 4.8, { gainMult: 0.8 }], [8, 6, 5.2, { gainMult: 0.76 }], [12, 4, 4.8, { gainMult: 0.74 }]),
      bar([0, 0, 14.0, { gainMult: 0.92, extraDegrees: [4] }]),
    ],
    violin: [
      // A: tender singing Chopin-esque melody with sighing 6ths & 7ths and rests
      bar([2, 4, 6.2, { cutoffMult: 0.86 }], [10, 6, 4.6, { cutoffMult: 0.88 }], [14, 5, 3.2, { gainMult: 0.85 }]),
      bar([0, 4, 7.0, { cutoffMult: 0.85 }], [10, 2, 5.4, { gainMult: 0.86 }]),
      bar([2, 6, 5.6, { cutoffMult: 0.9 }], [8, 5, 4.8], [12, 4, 4.6, { gainMult: 0.88 }]),
      bar([0, 2, 8.2, { cutoffMult: 0.82 }]),
      // A': soaring expressive phrase
      bar([2, 7, 5.8, { cutoffMult: 0.92 }], [8, 9, 4.4, { gainMult: 1.04 }], [12, 7, 4.2]),
      bar([0, 6, 6.2, { cutoffMult: 0.88 }], [8, 5, 4.4], [12, 4, 4.6]),
      bar([2, 6, 5.2], [6, 5, 3.8], [10, 4, 5.6]),
      bar([0, 2, 5.6], [8, 1, 6.4, { gainMult: 0.88 }]),
      // B: hushed reflective answers
      bar([6, 4, 6.4, { gainMult: 0.84, cutoffMult: 0.78 }]),
      bar([4, 6, 5.4, { gainMult: 0.84, cutoffMult: 0.8 }], [12, 5, 4.8, { gainMult: 0.8 }]),
      bar([2, 4, 6.2, { gainMult: 0.86, cutoffMult: 0.8 }], [10, 2, 5.4, { gainMult: 0.82 }]),
      bar([4, 4, 7.6, { gainMult: 0.82, cutoffMult: 0.78 }]),
      // A'': lifted romantic reprise -> tender resolution
      bar([0, 9, 5.8, { cutoffMult: 0.94, gainMult: 1.05 }], [8, 7, 4.6], [12, 6, 4.4]),
      bar([0, 6, 5.6, { cutoffMult: 0.9 }], [6, 5, 4.2], [10, 4, 5.4]),
      bar([0, 6, 5.2, { cutoffMult: 0.88 }], [6, 4, 4.8], [12, 2, 4.8]),
      bar([0, 4, 12.5, { cutoffMult: 0.78, gainMult: 0.9 }]),
    ],
    flute: [
      // A: rests on bar 0-1, enters gently on bar 2-3
      REST,
      bar([12, 7, 5.2, { gainMult: 0.76 }]),
      bar([0, 6, 6.0, { gainMult: 0.82 }]),
      bar([8, 4, 6.8, { gainMult: 0.78 }]),
      // A': warm breathing counter-melody
      bar([10, 7, 5.4, { gainMult: 0.86 }]),
      bar([4, 9, 5.6, { gainMult: 0.88 }], [12, 7, 5.0]),
      bar([8, 6, 5.8, { gainMult: 0.86 }]),
      bar([4, 6, 5.4, { gainMult: 0.84 }], [12, 4, 5.4]),
      // B: intimate nocturnal duet lead
      bar([0, 7, 6.2, { gainMult: 0.98 }], [10, 6, 5.4, { gainMult: 0.92 }]),
      bar([0, 4, 5.8, { gainMult: 0.95 }], [8, 7, 6.0, { gainMult: 0.96 }]),
      bar([0, 9, 6.0, { gainMult: 0.96 }], [8, 7, 6.2, { gainMult: 0.9 }]),
      bar([0, 6, 6.4, { gainMult: 0.88 }], [10, 4, 6.2, { gainMult: 0.82 }]),
      // A''
      bar([4, 7, 5.8, { gainMult: 0.9 }]),
      bar([0, 9, 5.6, { gainMult: 0.92 }], [10, 7, 5.2]),
      bar([4, 6, 5.8, { gainMult: 0.88 }], [12, 4, 5.0]),
      bar([0, 7, 11.5, { gainMult: 0.84 }]),
    ],
    horn: [
      // Silent opening bars for intimacy
      REST,
      REST,
      bar([0, 2, 10.5, { gainMult: 0.74, cutoffMult: 0.82 }]),
      bar([0, 0, 11.0, { gainMult: 0.72, cutoffMult: 0.8 }]),
      // A': velvet harmonic pad
      bar([0, 0, 10.5, { gainMult: 0.82, cutoffMult: 0.84 }]),
      bar([0, 2, 10.5, { gainMult: 0.8, cutoffMult: 0.84 }]),
      bar([0, 0, 10.5, { gainMult: 0.82, cutoffMult: 0.84 }]),
      bar([0, 0, 11.5, { gainMult: 0.8, cutoffMult: 0.82 }]),
      // B: completely silent so strings/flute breathe alone
      REST,
      REST,
      REST,
      REST,
      // A'': rich romantic swell
      bar([0, 0, 11.0, { gainMult: 0.9, cutoffMult: 0.86 }]),
      bar([0, 2, 11.0, { gainMult: 0.92, cutoffMult: 0.88 }]),
      bar([0, 0, 11.0, { gainMult: 0.88, cutoffMult: 0.85 }]),
      bar([0, 0, 14.0, { gainMult: 0.78, cutoffMult: 0.76 }]),
    ],
    harp: [
      // Lush nocturnal broken chords on offbeats
      bar([2, 2, 4.4], [6, 4, 4.4], [10, 6, 4.6], [14, 4, 4.2]),
      bar([2, 2, 4.4], [6, 4, 4.4], [10, 7, 4.6], [14, 4, 4.2]),
      bar([2, 2, 4.4], [6, 6, 4.6], [10, 4, 4.4], [14, 2, 4.2]),
      bar([2, 2, 4.4], [6, 4, 4.4], [10, 6, 4.8]),
      bar([2, 4, 4.4], [6, 6, 4.4], [10, 9, 4.8], [14, 7, 4.4]),
      bar([2, 2, 4.4], [6, 4, 4.4], [10, 7, 4.6], [14, 4, 4.2]),
      bar([2, 2, 4.4], [6, 6, 4.6], [10, 7, 4.6], [14, 4, 4.2]),
      bar([2, 2, 4.4], [6, 4, 4.6], [10, 6, 5.2]),
      // B: crystalline night-sky drops
      bar([0, 4, 5.6, { gainMult: 0.86 }], [8, 7, 5.8, { gainMult: 0.82 }]),
      bar([0, 2, 5.6, { gainMult: 0.86 }], [8, 6, 5.8, { gainMult: 0.82 }]),
      bar([0, 4, 5.6, { gainMult: 0.88 }], [8, 9, 5.8, { gainMult: 0.84 }]),
      bar([0, 2, 5.8, { gainMult: 0.82 }], [8, 6, 6.2, { gainMult: 0.78 }]),
      // A''
      bar([2, 4, 4.6], [6, 6, 4.6], [10, 9, 4.8], [14, 7, 4.4]),
      bar([2, 2, 4.6], [6, 6, 4.6], [10, 7, 4.8], [14, 4, 4.4]),
      bar([2, 2, 4.6], [6, 4, 4.8], [10, 6, 5.2], [14, 4, 4.6]),
      bar([2, 4, 6.8], [6, 7, 7.2], [10, 9, 8.2]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 3. Gymnopédie Drift (12-step 3/4!, Impressionist Ambient)
// Satie alternating Imaj7 – IVmaj7 slow floating waltz pads, vi7–ii9 Bridge.
// -----------------------------------------------------------------------------
const GYMNOPEDIE_DRIFT: PieceScore = {
  id: 'gymnopedie_drift',
  stepsPerBar: 12,
  sections: ['I · Float A', 'II · Drift', 'III · Mist', 'IV · Stillness'],
  chordRoots: [0, 3, 0, 3, 0, 3, 5, 1, 5, 1, 3, 4, 0, 3, 0, 0],
  phraseGain: [
    0.88, 0.9, 0.92, 0.9,
    0.93, 0.96, 0.98, 0.94,
    0.85, 0.86, 0.89, 0.91,
    0.95, 0.97, 0.92, 0.86,
  ],
  metronome: [
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
  ],
  voices: {
    cello: repeatBars([
      // Classic Satie: deep floating bass root on step 0, soft floating Maj7 chord voice on step 4
      bar([0, 0, 9.5, { gainMult: 0.92 }], [4, 4, 6.2, { octaveOffset: 1, gainMult: 0.56, extraDegrees: [6] }]),
      bar([0, 0, 9.5, { gainMult: 0.9 }], [4, 2, 6.2, { octaveOffset: 1, gainMult: 0.56, extraDegrees: [6] }]),
    ]),
    violin: [
      // A (bars 0-3): sparse, sighing Satie melody with intentional silence on bar 0!
      REST,
      bar([4, 6, 5.2, { cutoffMult: 0.84 }], [8, 9, 5.0, { cutoffMult: 0.86 }]),
      bar([0, 7, 5.4, { cutoffMult: 0.84 }], [4, 6, 5.0], [8, 4, 5.6]),
      bar([0, 2, 9.0, { cutoffMult: 0.8 }]),
      // A' (bars 4-7): gentle wistful arc
      bar([4, 4, 4.8], [8, 6, 5.0]),
      bar([0, 9, 5.2], [4, 7, 5.0], [8, 6, 5.2]),
      bar([0, 4, 5.8], [8, 2, 5.4]),
      bar([0, 4, 9.2, { cutoffMult: 0.82 }]),
      // B (bars 8-11): misty reflection
      bar([0, 6, 6.4, { gainMult: 0.86, cutoffMult: 0.78 }], [8, 4, 5.2, { gainMult: 0.82 }]),
      bar([4, 2, 7.6, { gainMult: 0.84, cutoffMult: 0.78 }]),
      bar([0, 4, 5.6, { gainMult: 0.88 }], [8, 6, 5.4]),
      bar([0, 4, 9.0, { gainMult: 0.84, cutoffMult: 0.8 }]),
      // A'' (bars 12-15): serene return & dissolve
      bar([4, 6, 5.2], [8, 9, 5.2]),
      bar([0, 7, 5.4], [4, 6, 5.0], [8, 4, 5.6]),
      bar([0, 6, 6.8, { gainMult: 0.9 }], [8, 4, 5.2, { gainMult: 0.85 }]),
      bar([0, 4, 11.0, { cutoffMult: 0.76, gainMult: 0.84 }]),
    ],
    flute: [
      // Delicate high sighs answering Violin
      bar([8, 6, 6.2, { gainMult: 0.78 }]),
      REST,
      bar([8, 9, 5.8, { gainMult: 0.8 }]),
      bar([4, 6, 7.2, { gainMult: 0.78 }]),
      bar([0, 7, 6.4, { gainMult: 0.82 }]),
      bar([8, 9, 5.6, { gainMult: 0.82 }]),
      bar([4, 6, 6.4, { gainMult: 0.84 }]),
      bar([8, 4, 6.6, { gainMult: 0.8 }]),
      // B: flute floats prominently above the mist
      bar([4, 9, 6.2, { gainMult: 0.94 }], [8, 7, 5.6, { gainMult: 0.9 }]),
      bar([0, 6, 6.4, { gainMult: 0.92 }], [8, 4, 5.8, { gainMult: 0.88 }]),
      bar([4, 7, 6.4, { gainMult: 0.92 }]),
      bar([4, 6, 7.2, { gainMult: 0.88 }]),
      // A''
      REST,
      bar([8, 9, 6.0, { gainMult: 0.82 }]),
      bar([4, 7, 6.8, { gainMult: 0.8 }]),
      bar([0, 6, 10.5, { gainMult: 0.76 }]),
    ],
    horn: [
      // Pillowy Maj7 chord pad on beat 2 (step 4)
      bar([4, 2, 7.2, { gainMult: 0.74, cutoffMult: 0.78, extraDegrees: [6] }]),
      bar([4, 2, 7.2, { gainMult: 0.74, cutoffMult: 0.78, extraDegrees: [6] }]),
      bar([4, 2, 7.2, { gainMult: 0.76, cutoffMult: 0.8, extraDegrees: [6] }]),
      bar([4, 2, 7.2, { gainMult: 0.74, cutoffMult: 0.78, extraDegrees: [6] }]),
      bar([4, 4, 7.2, { gainMult: 0.78, cutoffMult: 0.8, extraDegrees: [6] }]),
      bar([4, 2, 7.2, { gainMult: 0.78, cutoffMult: 0.8, extraDegrees: [6] }]),
      bar([4, 2, 7.4, { gainMult: 0.8, cutoffMult: 0.8, extraDegrees: [4] }]),
      bar([4, 2, 7.4, { gainMult: 0.78, cutoffMult: 0.78, extraDegrees: [6] }]),
      // Bridge: Horn rests completely
      REST,
      REST,
      REST,
      REST,
      // Return
      bar([4, 2, 7.6, { gainMult: 0.78, cutoffMult: 0.8, extraDegrees: [6] }]),
      bar([4, 2, 7.6, { gainMult: 0.78, cutoffMult: 0.8, extraDegrees: [6] }]),
      bar([4, 2, 7.8, { gainMult: 0.74, cutoffMult: 0.76, extraDegrees: [6] }]),
      bar([0, 0, 11.5, { gainMult: 0.7, cutoffMult: 0.74 }]),
    ],
    harp: repeatBars([
      bar([4, 6, 5.2, { gainMult: 0.82 }], [8, 4, 4.8, { gainMult: 0.72 }]),
      bar([4, 2, 5.2, { gainMult: 0.82 }], [8, 6, 5.0, { gainMult: 0.74 }]),
      bar([4, 6, 5.2, { gainMult: 0.84 }], [8, 9, 5.2, { gainMult: 0.76 }]),
      bar([4, 4, 5.6, { gainMult: 0.8 }]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 4. Brandenburg Dialogue (16-step 4/4, Contrapuntal)
// Crisp Baroque Concerto Grosso call-and-response between Violin, Flute, and Cello.
// -----------------------------------------------------------------------------
const BRANDENBURG_DIALOGUE: PieceScore = {
  id: 'brandenburg_dialogue',
  stepsPerBar: 16,
  sections: ['I · Call & Reply', 'II · Counterpoint', 'III · Antiphony', 'IV · Tutti'],
  chordRoots: [0, 3, 4, 0, 5, 1, 4, 0, 2, 5, 1, 4, 3, 4, 5, 0],
  phraseGain: [
    0.96, 0.96, 0.99, 1.0,
    0.98, 1.0, 1.03, 1.0,
    0.9, 0.92, 0.95, 0.98,
    1.03, 1.05, 1.08, 1.02,
  ],
  metronome: Array(16).fill(METRO_4_4),
  voices: {
    cello: [
      // A: alternates supportive half-notes (bars 0,2) with crisp walking bass reply (bars 1,3)
      bar([0, 0, 5.5], [8, 4, 5.0]),
      bar([0, 0, 3.0], [4, 2, 3.0], [8, 4, 3.0], [12, 2, 3.0]),
      bar([0, 0, 5.5], [8, 2, 5.0]),
      bar([0, 0, 3.0], [4, 4, 3.0], [8, 2, 3.0], [12, 4, 3.0]),
      // A': active Baroque basso continuo
      bar([0, 0, 3.2], [4, 2, 3.0], [8, 4, 3.2], [12, 5, 3.0]),
      bar([0, 0, 3.2], [4, 4, 3.0], [8, 2, 3.2], [12, 1, 3.0]),
      bar([0, 0, 3.2], [4, 2, 3.0], [8, 4, 3.2], [12, 2, 3.0]),
      bar([0, 0, 4.5], [8, 4, 4.5], [12, 0, 3.5]),
      // B: crisp chamber continuo
      bar([0, 0, 4.0], [8, 4, 4.0]),
      bar([0, 0, 4.0], [8, 2, 4.0]),
      bar([0, 0, 3.4], [4, 2, 3.2], [8, 4, 3.4], [12, 2, 3.2]),
      bar([0, 0, 3.4], [4, 4, 3.2], [8, 2, 3.4], [12, 4, 3.2]),
      // A'': driving concertino bass
      bar([0, 0, 3.2], [4, 2, 3.0], [8, 4, 3.2], [12, 2, 3.0]),
      bar([0, 0, 3.2], [4, 4, 3.0], [8, 5, 3.2], [12, 4, 3.0]),
      bar([0, 0, 3.2], [4, 2, 3.0], [8, 4, 3.2], [12, 2, 3.0]),
      bar([0, 0, 6.0], [8, 4, 4.5], [12, 0, 6.0]),
    ],
    violin: [
      // A: Violin calls on even bars (0,2), steps back on odd bars (1,3)
      bar([0, 0, 1.8], [2, 2, 1.8], [4, 4, 2.0], [6, 7, 2.2], [8, 5, 2.0], [10, 4, 1.8], [12, 2, 2.8]),
      bar([0, 4, 4.2, { gainMult: 0.72 }], [8, 2, 4.2, { gainMult: 0.72 }]),
      bar([0, 4, 1.8], [2, 5, 1.8], [4, 7, 2.0], [6, 6, 2.0], [8, 4, 2.2], [10, 2, 1.8], [12, 4, 2.8]),
      bar([0, 2, 4.2, { gainMult: 0.72 }], [8, 0, 4.6, { gainMult: 0.72 }]),
      // A': lively variation
      bar([0, 2, 1.8], [2, 4, 1.8], [4, 5, 2.0], [6, 4, 1.8], [8, 7, 2.2], [10, 5, 1.8], [12, 4, 2.6]),
      bar([0, 4, 3.2, { gainMult: 0.78 }], [8, 6, 2.4], [12, 4, 2.8]),
      bar([0, 4, 1.8], [2, 6, 1.8], [4, 7, 2.0], [6, 9, 2.2], [8, 7, 2.0], [10, 5, 1.8], [12, 4, 2.6]),
      bar([0, 4, 2.4], [4, 2, 2.4], [8, 0, 5.2]),
      // B: rapid 2-beat antiphonal call (steps 0..6), rests while Flute replies (steps 8..14)!
      bar([0, 0, 1.9], [2, 2, 1.9], [4, 4, 2.0], [6, 2, 2.2]),
      bar([0, 4, 1.9], [2, 5, 1.9], [4, 7, 2.0], [6, 5, 2.2]),
      bar([0, 2, 1.9], [2, 4, 1.9], [4, 6, 2.0], [6, 4, 2.2]),
      bar([0, 4, 1.9], [2, 6, 1.9], [4, 7, 2.2], [6, 9, 2.4]),
      // A'': tutti weaving counterpoint with Flute
      bar([0, 0, 1.8], [2, 2, 1.8], [4, 4, 2.0], [6, 5, 1.8], [8, 7, 2.2], [10, 5, 1.8], [12, 4, 2.4]),
      bar([0, 4, 1.8], [2, 6, 1.8], [4, 7, 2.0], [6, 6, 1.8], [8, 4, 2.2], [10, 2, 1.8], [12, 4, 2.4]),
      bar([0, 2, 1.8], [2, 4, 1.8], [4, 7, 2.2], [6, 9, 2.0], [8, 7, 2.2], [10, 6, 1.8], [12, 4, 2.4]),
      bar([0, 7, 2.6], [4, 4, 2.6], [8, 7, 6.2]),
    ],
    flute: [
      // A: rests on Violin call bars (0,2), answers briskly on bars (1,3)!
      REST,
      bar([0, 7, 2.0], [2, 5, 1.9], [4, 4, 2.0], [6, 2, 1.9], [8, 4, 2.2], [10, 6, 2.0], [12, 7, 2.8]),
      REST,
      bar([0, 7, 2.0], [2, 6, 1.9], [4, 4, 2.0], [6, 5, 1.9], [8, 7, 2.2], [10, 9, 2.0], [12, 7, 3.0]),
      // A': playful imitation
      bar([8, 7, 2.4], [12, 9, 2.8]),
      bar([0, 9, 2.0], [2, 7, 1.9], [4, 6, 2.0], [6, 4, 1.9], [8, 6, 2.2], [10, 7, 2.0], [12, 4, 2.8]),
      bar([8, 9, 2.4], [12, 7, 2.8]),
      bar([0, 7, 2.4], [4, 6, 2.4], [8, 4, 5.2]),
      // B: rapid 2-beat antiphonal reply (steps 8..14) answering Violin (steps 0..6)!
      bar([8, 4, 2.0], [10, 6, 2.0], [12, 7, 2.2], [14, 6, 2.0]),
      bar([8, 7, 2.0], [10, 9, 2.0], [12, 7, 2.2], [14, 5, 2.0]),
      bar([8, 6, 2.0], [10, 7, 2.0], [12, 9, 2.2], [14, 7, 2.0]),
      bar([8, 9, 2.0], [10, 7, 2.0], [12, 6, 2.4], [14, 7, 2.2]),
      // A'': joyful tutti weaving
      bar([0, 7, 2.2], [4, 9, 2.2], [6, 7, 2.0], [8, 6, 2.2], [12, 7, 2.8]),
      bar([0, 9, 2.2], [4, 7, 2.2], [6, 9, 2.0], [8, 11, 2.4], [12, 9, 2.8]),
      bar([0, 7, 2.2], [4, 9, 2.2], [8, 11, 2.4], [12, 9, 2.8]),
      bar([0, 7, 2.6], [4, 9, 2.6], [8, 7, 6.8]),
    ],
    horn: [
      // Crisp baroque hunting-horn punctuation on key structural bars
      bar([0, 0, 4.2], [12, 4, 3.2]),
      REST,
      bar([0, 0, 4.2], [12, 2, 3.2]),
      bar([0, 0, 5.2]),
      bar([0, 0, 4.4]),
      bar([0, 0, 4.4], [8, 2, 4.0]),
      bar([0, 0, 4.4]),
      bar([0, 0, 5.6], [8, 0, 5.2]),
      // B: rests during antiphonal chamber dialogue
      REST,
      REST,
      REST,
      bar([8, 0, 5.0, { gainMult: 0.85 }]),
      // A'': festive Brandenburg tutti fanfare
      bar([0, 0, 4.5], [8, 2, 4.2]),
      bar([0, 0, 4.5], [8, 4, 4.2]),
      bar([0, 0, 4.5], [8, 2, 4.2]),
      bar([0, 0, 4.2], [4, 2, 3.8], [8, 0, 7.2]),
    ],
    harp: repeatBars([
      // Crisp harpsichord-like continuo realization
      bar([0, 4, 2.2], [4, 7, 2.2], [8, 4, 2.2], [12, 2, 2.2]),
      bar([2, 4, 2.2], [6, 7, 2.2], [10, 6, 2.2], [14, 4, 2.2]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 5. Valse Triste (12-step 3/4!, Viennese Waltz)
// Authentic oom-pah-pah Cello accompaniment, sweeping romantic Violin & Harp flourishes.
// -----------------------------------------------------------------------------
const VALSE_TRISTE: PieceScore = {
  id: 'valse_triste',
  stepsPerBar: 12,
  sections: ['I · Waltz A', 'II · Sweep', 'III · Reverie', 'IV · Grand Waltz'],
  chordRoots: [0, 3, 4, 0, 5, 2, 1, 4, 3, 0, 5, 4, 3, 4, 4, 0],
  phraseGain: [
    0.92, 0.96, 1.0, 0.94,
    0.96, 1.0, 1.03, 0.98,
    0.86, 0.88, 0.92, 0.94,
    1.0, 1.05, 1.08, 0.95,
  ],
  metronome: Array(16).fill(METRO_3_4),
  voices: {
    cello: repeatBars([
      // Classic Viennese oom-pah-pah: low bass root on beat 1 (0), lighter warm inner chord on beats 2 & 3 (4, 8)
      bar(
        [0, 0, 4.2, { gainMult: 1.04 }],
        [4, 4, 2.2, { octaveOffset: 1, gainMult: 0.56, extraDegrees: [2] }],
        [8, 4, 2.0, { octaveOffset: 1, gainMult: 0.5, extraDegrees: [2] }]
      ),
    ]),
    violin: [
      // A: sweeping romantic waltz phrases with long dotted-half holds & beat-3 pickups
      bar([0, 4, 6.4], [8, 6, 3.6]),
      bar([0, 7, 6.0], [8, 6, 2.4], [10, 4, 2.2]),
      bar([0, 5, 6.4], [8, 4, 3.4]),
      bar([0, 2, 9.2]),
      // A': soaring higher waltz arc
      bar([0, 7, 5.8], [8, 9, 3.6]),
      bar([0, 11, 5.8, { gainMult: 1.04 }], [8, 9, 2.4], [10, 7, 2.2]),
      bar([0, 6, 6.2], [8, 5, 3.4]),
      bar([0, 4, 8.8]),
      // B: poignant lower counter-sighs while Flute sings lead
      bar([4, 4, 5.4, { gainMult: 0.82 }]),
      bar([4, 2, 5.4, { gainMult: 0.82 }]),
      bar([0, 4, 5.6, { gainMult: 0.86 }], [8, 6, 3.4]),
      bar([0, 4, 8.2, { gainMult: 0.85 }]),
      // A'': grand romantic waltz climax
      bar([0, 9, 5.8, { gainMult: 1.06 }], [8, 11, 3.6]),
      bar([0, 9, 5.6, { gainMult: 1.06 }], [8, 7, 2.4], [10, 6, 2.2]),
      bar([0, 7, 5.8, { gainMult: 1.04 }], [8, 6, 3.4]),
      bar([0, 4, 10.5, { gainMult: 0.96 }]),
    ],
    flute: [
      // A: delicate beat-2/3 romantic echoes
      bar([4, 7, 3.6, { gainMult: 0.82 }]),
      bar([8, 9, 3.8, { gainMult: 0.84 }]),
      bar([4, 6, 3.8, { gainMult: 0.82 }]),
      bar([4, 4, 5.2, { gainMult: 0.8 }]),
      // A'
      bar([4, 9, 3.8, { gainMult: 0.86 }]),
      bar([8, 11, 4.0, { gainMult: 0.88 }]),
      bar([4, 7, 4.2, { gainMult: 0.86 }]),
      bar([4, 6, 5.0, { gainMult: 0.84 }]),
      // B: Flute carries the wistful Reverie melody
      bar([0, 9, 5.6, { gainMult: 1.04 }], [8, 7, 3.6]),
      bar([0, 6, 5.8, { gainMult: 1.02 }], [8, 4, 3.6]),
      bar([0, 7, 5.6, { gainMult: 1.04 }], [8, 9, 3.6]),
      bar([0, 6, 8.2, { gainMult: 0.98 }]),
      // A'': soaring octave-coupled waltz climax
      bar([0, 9, 5.8, { gainMult: 0.96 }], [8, 11, 3.6]),
      bar([0, 9, 5.6, { gainMult: 0.96 }], [8, 7, 3.4]),
      bar([0, 7, 5.8, { gainMult: 0.94 }], [8, 6, 3.4]),
      bar([0, 7, 10.5, { gainMult: 0.92 }]),
    ],
    horn: [
      // Warm Viennese beat-2/3 accompaniment
      bar([4, 2, 3.2, { gainMult: 0.78 }], [8, 2, 2.8, { gainMult: 0.72 }]),
      bar([4, 2, 3.2, { gainMult: 0.78 }], [8, 2, 2.8, { gainMult: 0.72 }]),
      bar([4, 2, 3.2, { gainMult: 0.8 }], [8, 2, 2.8, { gainMult: 0.74 }]),
      bar([0, 0, 7.6, { gainMult: 0.82 }]),
      bar([4, 2, 3.4, { gainMult: 0.82 }], [8, 4, 3.0, { gainMult: 0.76 }]),
      bar([4, 2, 3.4, { gainMult: 0.82 }], [8, 4, 3.0, { gainMult: 0.76 }]),
      bar([4, 2, 3.4, { gainMult: 0.82 }], [8, 2, 3.0, { gainMult: 0.76 }]),
      bar([0, 0, 8.0, { gainMult: 0.84 }]),
      // B: rests first 2 bars of Reverie, enters softly on bar 10-11
      REST,
      REST,
      bar([0, 0, 8.5, { gainMult: 0.76 }]),
      bar([0, 0, 8.5, { gainMult: 0.8 }]),
      // A'': noble sweeping waltz counter-theme
      bar([0, 4, 5.6, { gainMult: 0.92 }], [8, 2, 3.8]),
      bar([0, 4, 5.6, { gainMult: 0.94 }], [8, 6, 3.8]),
      bar([0, 4, 6.2, { gainMult: 0.92 }], [8, 2, 3.8]),
      bar([0, 0, 10.5, { gainMult: 0.88 }]),
    ],
    harp: repeatBars([
      bar([4, 4, 3.2], [8, 7, 3.2]),
      bar([4, 6, 3.2], [8, 9, 3.2]),
      bar([4, 4, 3.2], [8, 7, 3.2]),
      // Sweeping waltz flourish on every 4th bar!
      bar([0, 2, 3.4], [2, 4, 3.4], [4, 7, 3.6], [6, 9, 3.6], [8, 7, 4.0]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 6. Glassworks Pulse (16-step 4/4, Minimalist Arpeggio)
// Philip Glass-style rippling 3+3+2 / 6+6+4 undulating arpeggios & soaring slow winds.
// -----------------------------------------------------------------------------
const GLASS_ARPEGGIO_A = bar(
  [0, 0, 1.9], [2, 2, 1.9], [4, 4, 1.9], [6, 2, 1.9],
  [8, 0, 1.9], [10, 2, 1.9], [12, 4, 1.9], [14, 6, 1.9]
);
const GLASS_ARPEGGIO_AP = bar(
  [0, 4, 1.9], [2, 2, 1.9], [4, 0, 1.9], [6, 4, 1.9],
  [8, 7, 2.0], [10, 4, 1.9], [12, 2, 1.9], [14, 4, 1.9]
);
const GLASS_ADDITIVE_B = bar(
  [0, 0, 2.1], [3, 4, 2.1], [6, 7, 2.1],
  [9, 4, 2.1], [12, 2, 2.1], [15, 4, 2.0]
);
const GLASS_CELLO_PULSE = bar(
  [0, 0, 2.8], [3, 4, 2.4, { gainMult: 0.85 }], [6, 2, 2.4, { gainMult: 0.85 }],
  [8, 0, 2.8], [11, 4, 2.4, { gainMult: 0.85 }], [14, 2, 2.2, { gainMult: 0.82 }]
);

const GLASSWORKS_PULSE: PieceScore = {
  id: 'glassworks_pulse',
  stepsPerBar: 16,
  sections: ['I · Pulse A', 'II · Undulation', 'III · Additive 3+3', 'IV · Crest'],
  chordRoots: [0, 5, 2, 6, 3, 0, 4, 0, 5, 3, 0, 4, 2, 5, 4, 0],
  phraseGain: [
    0.9, 0.93, 0.96, 0.98,
    0.96, 1.0, 1.03, 0.99,
    0.88, 0.91, 0.95, 0.99,
    1.03, 1.06, 1.08, 0.97,
  ],
  metronome: Array(16).fill(METRO_4_4),
  voices: {
    cello: [
      GLASS_CELLO_PULSE, GLASS_CELLO_PULSE, GLASS_CELLO_PULSE, GLASS_CELLO_PULSE,
      GLASS_CELLO_PULSE, GLASS_CELLO_PULSE, GLASS_CELLO_PULSE, GLASS_CELLO_PULSE,
      bar([0, 0, 4.2], [6, 4, 4.0], [12, 2, 3.8]),
      bar([0, 0, 4.2], [6, 4, 4.0], [12, 2, 3.8]),
      GLASS_CELLO_PULSE, GLASS_CELLO_PULSE,
      GLASS_CELLO_PULSE, GLASS_CELLO_PULSE, GLASS_CELLO_PULSE,
      bar([0, 0, 12.0, { gainMult: 1.02 }]),
    ],
    violin: [
      GLASS_ARPEGGIO_A, GLASS_ARPEGGIO_A, GLASS_ARPEGGIO_A, GLASS_ARPEGGIO_A,
      GLASS_ARPEGGIO_AP, GLASS_ARPEGGIO_AP, GLASS_ARPEGGIO_AP, GLASS_ARPEGGIO_AP,
      GLASS_ADDITIVE_B, GLASS_ADDITIVE_B, GLASS_ADDITIVE_B, GLASS_ADDITIVE_B,
      GLASS_ARPEGGIO_AP, GLASS_ARPEGGIO_AP, GLASS_ARPEGGIO_A,
      bar([0, 4, 2.2], [2, 7, 2.2], [4, 4, 2.2], [6, 2, 2.2], [8, 0, 7.5]),
    ],
    flute: [
      // Long, hypnotic sustained tones hovering over the fast strings
      bar([0, 7, 12.0, { gainMult: 0.92 }]),
      bar([0, 6, 12.0, { gainMult: 0.92 }]),
      bar([0, 4, 12.0, { gainMult: 0.92 }]),
      bar([0, 7, 7.0], [8, 9, 7.5]),
      bar([0, 9, 12.0, { gainMult: 0.96 }]),
      bar([0, 7, 12.0, { gainMult: 0.96 }]),
      bar([0, 6, 7.5], [8, 7, 7.5]),
      bar([0, 4, 12.5, { gainMult: 0.92 }]),
      // B: floating two-note calls against 3-note additive strings
      bar([0, 9, 7.5, { gainMult: 0.94 }], [8, 7, 7.5, { gainMult: 0.9 }]),
      bar([0, 6, 7.5, { gainMult: 0.94 }], [8, 4, 7.5, { gainMult: 0.9 }]),
      bar([0, 7, 7.5, { gainMult: 0.96 }], [8, 9, 7.5, { gainMult: 0.94 }]),
      bar([0, 11, 12.0, { gainMult: 0.98 }]),
      // A'': luminous crest
      bar([0, 9, 11.5, { gainMult: 1.0 }]),
      bar([0, 7, 11.5, { gainMult: 1.0 }]),
      bar([0, 6, 7.5, { gainMult: 1.0 }], [8, 7, 7.5]),
      bar([0, 7, 13.5, { gainMult: 0.94 }]),
    ],
    horn: [
      // Rests in opening exposition so arpeggios establish cleanly
      REST, REST, REST, REST,
      // Enters with slow noble 2-bar swells in A'
      bar([0, 0, 13.5, { gainMult: 0.88 }]),
      REST,
      bar([0, 0, 13.5, { gainMult: 0.9 }]),
      REST,
      // Rests in Bridge
      REST, REST, REST,
      bar([0, 0, 12.0, { gainMult: 0.84 }]),
      // Crests warmly in A''
      bar([0, 0, 11.0, { gainMult: 0.94 }]),
      bar([0, 2, 11.0, { gainMult: 0.96 }]),
      bar([0, 0, 11.5, { gainMult: 0.98 }]),
      bar([0, 0, 13.5, { gainMult: 0.92 }]),
    ],
    harp: repeatBars([
      // Additive glistening counter-arpeggio
      bar([1, 4, 2.6], [4, 7, 2.6], [7, 9, 2.6], [10, 7, 2.6], [13, 4, 2.6]),
      bar([0, 4, 2.6], [3, 7, 2.6], [6, 9, 2.6], [8, 7, 2.6], [11, 4, 2.6], [14, 2, 2.6]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 7. Pastoral Horizon (16-step 4/4, Open-Fifth Cinematic)
// Wide Copland/cinematic open fifths & tenths, pedal drones, noble French Horn hero theme.
// -----------------------------------------------------------------------------
const PASTORAL_HORIZON: PieceScore = {
  id: 'pastoral_horizon',
  stepsPerBar: 16,
  sections: ['I · Dawn', 'II · Meadow', 'III · Sunlit Air', 'IV · Horizon'],
  chordRoots: [0, 3, 0, 4, 5, 3, 1, 4, 3, 0, 5, 3, 0, 4, 3, 0],
  phraseGain: [
    0.89, 0.93, 0.96, 0.95,
    0.98, 1.01, 1.03, 0.99,
    0.85, 0.87, 0.89, 0.92,
    1.01, 1.05, 1.04, 0.94,
  ],
  metronome: [
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
  ],
  voices: {
    cello: [
      // Wide open-fifth resonant pedal drones
      bar([0, 0, 10.5], [8, 4, 8.5, { gainMult: 0.78 }]),
      bar([0, 0, 10.5], [8, 4, 8.5, { gainMult: 0.78 }]),
      bar([0, 0, 11.5], [8, 4, 8.5, { gainMult: 0.8 }]),
      bar([0, 0, 12.0]),
      bar([0, 0, 10.5], [8, 4, 8.5, { gainMult: 0.8 }]),
      bar([0, 0, 10.5], [8, 4, 8.5, { gainMult: 0.8 }]),
      bar([0, 0, 10.5], [8, 4, 8.5, { gainMult: 0.8 }]),
      bar([0, 0, 12.5]),
      // B: airy spacious single pedal per 2 bars
      bar([0, 0, 13.5, { gainMult: 0.76 }]),
      REST,
      bar([0, 0, 13.5, { gainMult: 0.78 }]),
      bar([0, 0, 12.0, { gainMult: 0.82 }]),
      // A'': luminous return
      bar([0, 0, 10.5, { extraDegrees: [4] }]),
      bar([0, 0, 10.5, { extraDegrees: [4] }]),
      bar([0, 0, 10.5], [8, 4, 8.5]),
      bar([0, 0, 14.0, { gainMult: 0.95, extraDegrees: [4] }]),
    ],
    violin: [
      // Wide Copland-like luminous tenths & open fifths (0, +4, +7, +9)
      bar([0, 4, 6.2], [8, 7, 6.4]),
      bar([0, 9, 6.8], [10, 7, 5.2]),
      bar([0, 4, 5.8], [6, 7, 5.4], [12, 9, 4.8]),
      bar([0, 7, 9.5]),
      bar([0, 4, 5.8], [8, 9, 6.4]),
      bar([0, 7, 6.0], [8, 4, 6.0]),
      bar([0, 9, 5.8], [6, 7, 5.4], [12, 4, 5.0]),
      bar([0, 4, 10.0]),
      // B: sparse sunlit shimmering upper tones
      bar([4, 9, 6.5, { gainMult: 0.86 }], [12, 7, 5.6, { gainMult: 0.82 }]),
      bar([4, 11, 6.8, { gainMult: 0.86 }]),
      bar([0, 9, 6.0, { gainMult: 0.88 }], [8, 7, 6.2, { gainMult: 0.84 }]),
      bar([4, 4, 8.5, { gainMult: 0.86 }]),
      // A'': wide triumphant horizon
      bar([0, 7, 6.2], [8, 11, 6.4, { gainMult: 1.04 }]),
      bar([0, 9, 6.0], [8, 7, 6.2]),
      bar([0, 9, 6.0], [6, 7, 5.2], [12, 4, 5.0]),
      bar([0, 7, 13.0, { gainMult: 0.95 }]),
    ],
    flute: [
      // Airy high counter-glints in A/A', taking center stage in sunlit B-section!
      bar([12, 9, 5.6, { gainMult: 0.8 }]),
      bar([4, 11, 6.2, { gainMult: 0.82 }]),
      REST,
      bar([8, 9, 6.4, { gainMult: 0.8 }]),
      bar([4, 7, 5.8, { gainMult: 0.85 }], [12, 9, 5.4]),
      bar([4, 11, 6.2, { gainMult: 0.86 }]),
      bar([8, 9, 5.8, { gainMult: 0.84 }]),
      bar([4, 7, 7.6, { gainMult: 0.84 }]),
      // B: sunlit flute melody over open sky
      bar([0, 7, 4.8, { gainMult: 1.02 }], [6, 9, 5.0, { gainMult: 1.04 }], [12, 11, 5.2]),
      bar([0, 9, 5.2, { gainMult: 1.0 }], [6, 7, 5.4], [12, 4, 5.0]),
      bar([0, 7, 5.0, { gainMult: 1.02 }], [6, 11, 5.4, { gainMult: 1.04 }], [12, 9, 5.2]),
      bar([0, 7, 9.2, { gainMult: 0.94 }]),
      // A''
      bar([4, 11, 6.0, { gainMult: 0.92 }]),
      bar([0, 9, 5.8, { gainMult: 0.92 }], [8, 11, 6.0]),
      bar([4, 9, 6.0, { gainMult: 0.9 }]),
      bar([0, 11, 12.5, { gainMult: 0.86 }]),
    ],
    horn: [
      // Noble lyrical French Horn hero theme (bars 0-7 & 12-15)
      bar([0, 0, 6.2, { gainMult: 1.04 }], [6, 4, 5.6, { gainMult: 1.06 }], [12, 7, 5.0]),
      bar([0, 4, 7.2, { gainMult: 1.02 }], [10, 2, 5.4]),
      bar([0, 0, 6.0, { gainMult: 1.04 }], [6, 4, 6.2, { gainMult: 1.06 }]),
      bar([0, 4, 10.5, { gainMult: 1.0 }]),
      bar([0, 0, 6.0, { gainMult: 1.05 }], [6, 4, 5.6], [12, 7, 5.2]),
      bar([0, 9, 6.8, { gainMult: 1.06 }], [8, 7, 6.4]),
      bar([0, 4, 6.2, { gainMult: 1.02 }], [8, 2, 6.4]),
      bar([0, 0, 11.0, { gainMult: 1.0 }]),
      // B: Horn rests peacefully during the sunlit B-section sunset
      REST, REST, REST, REST,
      // A'': glorious warm reprise of the Horn theme
      bar([0, 0, 6.4, { gainMult: 1.08 }], [6, 4, 5.8, { gainMult: 1.08 }], [12, 7, 5.2]),
      bar([0, 9, 7.0, { gainMult: 1.08 }], [8, 7, 6.4]),
      bar([0, 4, 6.4, { gainMult: 1.04 }], [8, 2, 6.2]),
      bar([0, 0, 13.5, { gainMult: 1.0 }]),
    ],
    harp: [
      // Wide luminous open-fifth & ninth harp ripples
      bar([0, 0, 4.4], [4, 4, 4.6], [8, 7, 4.8], [12, 9, 4.8]),
      bar([0, 4, 4.4], [4, 7, 4.6], [8, 9, 4.8], [12, 4, 4.6]),
      bar([0, 0, 4.4], [4, 4, 4.6], [8, 7, 4.8], [12, 11, 4.8]),
      bar([0, 4, 5.0], [8, 7, 5.6]),
      bar([0, 0, 4.4], [4, 4, 4.6], [8, 7, 4.8], [12, 9, 4.8]),
      bar([0, 4, 4.4], [4, 7, 4.6], [8, 9, 4.8], [12, 7, 4.6]),
      bar([0, 0, 4.4], [4, 4, 4.6], [8, 7, 4.8], [12, 4, 4.6]),
      bar([0, 4, 5.2], [8, 7, 5.8]),
      // B: shimmering sunlit sparkles
      bar([2, 7, 4.8], [6, 9, 4.8], [10, 11, 5.0], [14, 9, 4.8]),
      bar([2, 4, 4.8], [6, 7, 4.8], [10, 9, 5.0], [14, 7, 4.8]),
      bar([2, 7, 4.8], [6, 9, 4.8], [10, 11, 5.0], [14, 7, 4.8]),
      bar([2, 4, 5.0], [10, 7, 5.6]),
      // A''
      bar([0, 0, 4.6], [4, 4, 4.6], [8, 7, 4.8], [12, 11, 5.0]),
      bar([0, 4, 4.6], [4, 7, 4.8], [8, 9, 5.0], [12, 7, 4.8]),
      bar([0, 0, 4.6], [4, 4, 4.8], [8, 7, 5.0], [12, 4, 4.8]),
      bar([0, 4, 6.5], [4, 7, 7.0], [8, 11, 8.5]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 8. Midnight Fantasia (16-step 4/4, Late-Romantic Dramatic)
// Chromatic lament bass (0, -1, -2, -3), hushed Flute+Harp-only moonlit B-section,
// soaring full-orchestra climax in bars 12-15.
// -----------------------------------------------------------------------------
const MIDNIGHT_FANTASIA: PieceScore = {
  id: 'midnight_fantasia',
  stepsPerBar: 16,
  sections: ['I · Lament', 'II · Surge', 'III · Moonlit Duet', 'IV · Climax'],
  chordRoots: [0, 0, 0, 0, 3, 1, 4, 4, 5, 3, 1, 4, 0, 0, 4, 0],
  phraseGain: [
    0.92, 0.95, 0.98, 1.0,
    1.02, 1.04, 1.06, 0.99,
    0.84, 0.85, 0.87, 0.9,
    1.05, 1.08, 1.08, 0.96,
  ],
  metronome: [
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_4_4, METRO_4_4, METRO_4_4, METRO_4_4,
  ],
  voices: {
    cello: [
      // A: dramatic descending chromatic lament bass (0, -1, -2, -3 semitones)
      bar([0, 0, 7.5, { semitoneOffset: 0 }], [8, 4, 6.0]),
      bar([0, 0, 7.5, { semitoneOffset: -1 }], [8, 4, 6.0, { semitoneOffset: -1 }]),
      bar([0, 0, 7.5, { semitoneOffset: -2 }], [8, 4, 6.0]),
      bar([0, 0, 7.5, { semitoneOffset: -3 }], [8, 4, 6.0]),
      // A': surging late-Romantic low arpeggio motion
      bar([0, 0, 4.4], [4, 4, 4.0], [8, 7, 4.2], [12, 4, 4.0]),
      bar([0, 0, 4.4], [4, 4, 4.0], [8, 6, 4.2], [12, 2, 4.0]),
      bar([0, 0, 4.4], [4, 2, 4.0], [8, 4, 4.2], [12, 6, 4.0, { semitoneOffset: -1 }]),
      bar([0, 0, 8.5], [8, 4, 7.0]),
      // B (bars 8-11): Cello rests completely on bars 8-9 for fragile moonlit Flute+Harp duet!
      REST,
      REST,
      bar([0, 0, 11.0, { gainMult: 0.72 }]),
      bar([0, 0, 11.0, { gainMult: 0.78 }]),
      // A'': climactic lament bass return -> deep tonic cadence
      bar([0, 0, 6.2, { semitoneOffset: 0, gainMult: 1.08 }], [8, 0, 6.2, { semitoneOffset: -1, gainMult: 1.06 }]),
      bar([0, 0, 6.2, { semitoneOffset: -2, gainMult: 1.08 }], [8, 0, 6.2, { semitoneOffset: -3, gainMult: 1.06 }]),
      bar([0, 0, 6.0, { gainMult: 1.08 }], [8, 4, 6.0, { gainMult: 1.06 }]),
      bar([0, 0, 14.0, { gainMult: 1.04, extraDegrees: [4] }]),
    ],
    violin: [
      // A: passionate chromatic yearning cantabile
      bar([0, 4, 5.8], [6, 5, 3.6, { semitoneOffset: -1 }], [10, 4, 5.2]),
      bar([0, 6, 5.4, { semitoneOffset: -1 }], [8, 5, 4.2], [12, 4, 4.2]),
      bar([0, 7, 5.6], [6, 6, 3.8, { semitoneOffset: -1 }], [10, 5, 5.2]),
      bar([0, 4, 6.0], [8, 2, 6.8]),
      // A': intensifying surge
      bar([0, 4, 3.4], [4, 6, 3.4], [8, 7, 3.8], [12, 9, 3.6, { semitoneOffset: -1 }]),
      bar([0, 7, 4.2], [6, 6, 3.6], [10, 5, 4.8]),
      bar([0, 6, 4.0], [4, 7, 3.8], [8, 9, 4.4], [12, 7, 4.0]),
      bar([0, 6, 6.2, { semitoneOffset: -1 }], [8, 4, 6.6]),
      // B: rests bars 8-9 for pure Flute+Harp nocturne, enters softly on bars 10-11
      REST,
      REST,
      bar([4, 4, 6.8, { gainMult: 0.78, cutoffMult: 0.8 }]),
      bar([2, 6, 5.8, { gainMult: 0.82, cutoffMult: 0.82 }], [10, 7, 5.4, { gainMult: 0.84 }]),
      // A'': soaring late-Romantic climax
      bar([0, 9, 5.6, { gainMult: 1.08 }], [6, 8, 3.8, { semitoneOffset: -1 }], [10, 7, 5.0]),
      bar([0, 11, 5.8, { gainMult: 1.1 }], [6, 9, 4.0], [10, 7, 5.0]),
      bar([0, 9, 5.2, { gainMult: 1.08 }], [6, 7, 4.6], [12, 6, 4.4]),
      bar([0, 7, 13.0, { gainMult: 1.02 }]),
    ],
    flute: [
      // Dark breathy answers in A/A'
      bar([10, 7, 5.0, { gainMult: 0.82 }]),
      bar([8, 6, 5.2, { semitoneOffset: -1, gainMult: 0.82 }]),
      bar([10, 9, 5.0, { gainMult: 0.84 }]),
      bar([4, 7, 6.4, { gainMult: 0.8 }]),
      bar([4, 9, 4.4, { gainMult: 0.88 }], [12, 11, 4.4, { semitoneOffset: -1 }]),
      bar([4, 9, 4.6, { gainMult: 0.88 }], [12, 7, 4.8]),
      bar([0, 9, 4.8, { gainMult: 0.9 }], [8, 11, 5.0]),
      bar([0, 9, 6.0, { semitoneOffset: -1, gainMult: 0.86 }], [8, 7, 6.4]),
      // B (bars 8-11): crystalline moonlit solo flute over Harp!
      bar([0, 7, 5.4, { gainMult: 0.98 }], [6, 9, 4.8, { gainMult: 0.96 }], [12, 7, 5.2]),
      bar([0, 6, 5.6, { gainMult: 0.96 }], [8, 4, 5.8, { gainMult: 0.92 }]),
      bar([0, 7, 5.2, { gainMult: 0.98 }], [6, 9, 5.0], [12, 11, 5.4]),
      bar([0, 9, 6.2, { gainMult: 0.94 }], [10, 7, 5.8, { gainMult: 0.9 }]),
      // A'': soaring octave-coupled climax
      bar([0, 9, 5.6, { gainMult: 1.02 }], [6, 8, 4.0, { semitoneOffset: -1 }], [10, 7, 5.2]),
      bar([0, 11, 5.8, { gainMult: 1.04 }], [6, 9, 4.2], [10, 7, 5.2]),
      bar([0, 9, 5.2, { gainMult: 1.02 }], [6, 7, 4.8], [12, 6, 4.6]),
      bar([0, 7, 13.0, { gainMult: 0.95 }]),
    ],
    horn: [
      // Dark dramatic pedal chords
      bar([0, 0, 9.5, { gainMult: 0.86, cutoffMult: 0.8 }]),
      bar([0, 0, 9.5, { semitoneOffset: -1, gainMult: 0.86, cutoffMult: 0.8 }]),
      bar([0, 0, 9.5, { semitoneOffset: -2, gainMult: 0.88, cutoffMult: 0.82 }]),
      bar([0, 0, 10.0, { semitoneOffset: -3, gainMult: 0.86, cutoffMult: 0.8 }]),
      bar([0, 0, 7.5, { gainMult: 0.92 }], [8, 2, 6.8]),
      bar([0, 0, 7.5, { gainMult: 0.92 }], [8, 4, 6.8]),
      bar([0, 0, 8.0, { gainMult: 0.96 }], [8, 2, 7.2]),
      bar([0, 0, 11.0, { gainMult: 0.92 }]),
      // B: Horn rests completely during moonlit interlude
      REST, REST, REST, REST,
      // A'': dramatic climactic brass return
      bar([0, 0, 8.0, { gainMult: 1.06, extraDegrees: [4] }]),
      bar([0, 0, 8.0, { semitoneOffset: -2, gainMult: 1.06, extraDegrees: [4] }]),
      bar([0, 0, 8.5, { gainMult: 1.08 }], [8, 2, 7.5, { gainMult: 1.04 }]),
      bar([0, 0, 14.0, { gainMult: 1.0, extraDegrees: [4] }]),
    ],
    harp: [
      // Brooding broken minor-9th arpeggios
      bar([2, 2, 4.2], [6, 4, 4.2], [10, 8, 4.4, { semitoneOffset: -1 }], [14, 4, 4.0]),
      bar([2, 2, 4.2], [6, 4, 4.2], [10, 7, 4.4], [14, 4, 4.0]),
      bar([2, 2, 4.2], [6, 6, 4.2], [10, 8, 4.4, { semitoneOffset: -1 }], [14, 4, 4.0]),
      bar([2, 2, 4.2], [6, 4, 4.2], [10, 7, 4.6]),
      // A': sweeping romantic harp
      bar([0, 2, 3.6], [4, 4, 3.6], [8, 7, 3.8], [12, 9, 3.8]),
      bar([0, 2, 3.6], [4, 6, 3.6], [8, 7, 3.8], [12, 4, 3.6]),
      bar([0, 2, 3.6], [4, 4, 3.6], [8, 6, 3.8], [12, 9, 3.8]),
      bar([0, 2, 4.2], [4, 4, 4.2], [8, 7, 5.2]),
      // B (bars 8-11): crystalline moonlit arpeggio accompaniment for Flute duet
      bar([0, 0, 4.8], [4, 4, 4.8], [8, 7, 5.0], [12, 4, 4.8]),
      bar([0, 0, 4.8], [4, 4, 4.8], [8, 6, 5.0], [12, 2, 4.8]),
      bar([0, 0, 4.8], [4, 4, 4.8], [8, 7, 5.0], [12, 6, 4.8]),
      bar([0, 0, 4.8], [4, 4, 4.8], [8, 6, 5.2], [12, 4, 4.8]),
      // A'': sweeping climactic flourishes
      bar([0, 2, 3.4], [2, 4, 3.4], [4, 7, 3.6], [8, 9, 3.8], [12, 7, 3.8]),
      bar([0, 2, 3.4], [2, 6, 3.4], [4, 9, 3.6], [8, 11, 3.8], [12, 7, 3.8]),
      bar([0, 2, 3.4], [2, 4, 3.4], [4, 6, 3.6], [8, 9, 4.0], [12, 7, 4.0]),
      bar([0, 2, 6.2], [4, 4, 6.8], [8, 7, 8.2]),
    ],
  },
};

const SCORES: Record<PieceId, PieceScore> = {
  morning_prelude: MORNING_PRELUDE,
  nocturne_velvet: NOCTURNE_VELVET,
  gymnopedie_drift: GYMNOPEDIE_DRIFT,
  brandenburg_dialogue: BRANDENBURG_DIALOGUE,
  valse_triste: VALSE_TRISTE,
  glassworks_pulse: GLASSWORKS_PULSE,
  pastoral_horizon: PASTORAL_HORIZON,
  midnight_fantasia: MIDNIGHT_FANTASIA,
};

// Precompute sorted step arrays per (piece, voice, bar) for fast BeatGrid & Synth lookup
const CACHED_STEPS: Record<PieceId, Record<VoiceId, readonly (readonly number[])[]>> = (
  Object.keys(SCORES) as PieceId[]
).reduce(
  (acc, pieceId) => {
    const score = SCORES[pieceId];
    const voiceRecord = {
      metronome: score.metronome,
    } as Record<VoiceId, readonly (readonly number[])[]>;

    for (const v of ['cello', 'violin', 'flute', 'horn', 'harp'] as const) {
      voiceRecord[v] = score.voices[v].map((barMap) =>
        Object.keys(barMap)
          .map((k) => Number(k))
          .sort((a, b) => a - b)
      );
    }
    acc[pieceId] = voiceRecord;
    return acc;
  },
  {} as Record<PieceId, Record<VoiceId, readonly (readonly number[])[]>>
);

function safeBarIndex(measure: number): number {
  const m = Number.isFinite(measure) ? Math.max(0, Math.floor(measure)) : 0;
  return m % 16;
}

export function getPieceScore(pieceId: PieceId): PieceScore {
  return SCORES[pieceId] ?? SCORES.morning_prelude;
}

export function getPieceStepCount(pieceId: PieceId): 12 | 16 {
  const def = PIECES[pieceId];
  if (def && def.stepsPerBar === 12) return 12;
  return (SCORES[pieceId]?.stepsPerBar ?? 16) as 12 | 16;
}

export function getPieceSectionLabel(pieceId: PieceId, measure: number): string {
  const score = getPieceScore(pieceId);
  const barIdx = safeBarIndex(measure);
  const sectionIdx = Math.floor(barIdx / 4) % 4;
  return score.sections[sectionIdx] ?? score.sections[0];
}

export function getPieceChordRoot(pieceId: PieceId, measure: number): number {
  const score = getPieceScore(pieceId);
  const barIdx = safeBarIndex(measure);
  return score.chordRoots[barIdx] ?? 0;
}

export function getPiecePhraseGain(pieceId: PieceId, measure: number): number {
  const score = getPieceScore(pieceId);
  const barIdx = safeBarIndex(measure);
  return score.phraseGain[barIdx] ?? 1.0;
}

export function getPieceVoiceSteps(
  pieceId: PieceId,
  formId: FormId,
  voiceId: VoiceId,
  measure = 0
): readonly number[] {
  const safePiece: PieceId = SCORES[pieceId] ? pieceId : 'morning_prelude';
  if (safePiece === 'morning_prelude' && formId !== 'strophic') {
    return getFormVoiceSteps(formId, voiceId, measure);
  }
  const barIdx = safeBarIndex(measure);
  return CACHED_STEPS[safePiece][voiceId]?.[barIdx] ?? [];
}

export function getPieceVoiceEvent(
  pieceId: PieceId,
  voiceId: Exclude<VoiceId, 'metronome'>,
  measure: number,
  step: number
): PieceNoteEvent | null {
  const score = getPieceScore(pieceId);
  const barIdx = safeBarIndex(measure);
  const barMap = score.voices[voiceId]?.[barIdx];
  if (!barMap) return null;
  return barMap[step] ?? null;
}
