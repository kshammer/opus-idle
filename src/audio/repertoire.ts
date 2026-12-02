import { PIECES, getFormVoiceSteps } from '../engine/data';
import type { FormId, PieceId, VoiceId } from '../engine/types';

export interface PieceNoteEvent {
  /** Authentic MIDI note number (e.g. 60 = C4) */
  midi: number;
  /** Optional simultaneous chord tones (MIDI note numbers) */
  extraMidi?: readonly number[];
  /** Relative gain multiplier (default 1.0) */
  gainMult?: number;
  /** Note sustain/decay duration in steps */
  decayMult?: number;
  /** Filter cutoff multiplier (default 1.0) */
  cutoffMult?: number;
}

type BarVoiceMap = Readonly<Record<number, PieceNoteEvent>>;

export interface PieceScore {
  id: PieceId;
  stepsPerBar: 12 | 16;
  tonicMidi: number;
  scaleSemitones: readonly number[];
  sections: readonly [string, string, string, string];
  chordRoots: readonly number[]; // length 16 (diatonic degrees for motifs)
  phraseGain: readonly number[]; // length 16 (dynamic breathing arc)
  metronome: readonly (readonly number[])[]; // length 16
  piano: readonly BarVoiceMap[]; // length 16 — warm Chamber Piano accompaniment
  voices: Record<Exclude<VoiceId, 'metronome'>, readonly BarVoiceMap[]>; // length 16 per voice
}

type NoteSpec = [
  step: number,
  midi: number,
  decayMult?: number,
  opts?: Omit<PieceNoteEvent, 'midi' | 'decayMult'>,
];

function bar(...notes: NoteSpec[]): BarVoiceMap {
  const out: Record<number, PieceNoteEvent> = {};
  for (const [step, midi, decayMult, opts] of notes) {
    out[step] = {
      midi,
      ...(decayMult !== undefined ? { decayMult } : {}),
      ...(opts ?? {}),
    };
  }
  return out;
}

const REST: BarVoiceMap = {};

const MAJOR_SCALE: readonly number[] = [0, 2, 4, 5, 7, 9, 11, 12];
const MINOR_SCALE: readonly number[] = [0, 2, 3, 5, 7, 8, 10, 12];

const METRO_4_4: readonly number[] = [0, 4, 8, 12];
const METRO_3_4: readonly number[] = [0, 4, 8];
const METRO_12_8: readonly number[] = [0, 3, 6, 9];
const METRO_6_8: readonly number[] = [0, 6];
const METRO_SILENT: readonly number[] = [];

// Helper for Bach BWV 846 broken-chord piano measure:
// Iconic 8-note pattern repeated twice per bar: [b1, b2, m1, m2, t1, m1, m2, t1]
function bachPianoBar(b1: number, b2: number, m1: number, m2: number, t1: number): BarVoiceMap {
  return bar(
    [0, b1, 7.8, { gainMult: 1.05 }],
    [1, b2, 6.8, { gainMult: 0.92 }],
    [2, m1, 4.6, { gainMult: 0.82 }],
    [3, m2, 4.4, { gainMult: 0.85 }],
    [4, t1, 4.8, { gainMult: 0.94 }],
    [5, m1, 3.8, { gainMult: 0.76 }],
    [6, m2, 3.8, { gainMult: 0.8 }],
    [7, t1, 4.2, { gainMult: 0.88 }],
    [8, b1, 7.6, { gainMult: 1.0 }],
    [9, b2, 6.6, { gainMult: 0.88 }],
    [10, m1, 4.4, { gainMult: 0.8 }],
    [11, m2, 4.2, { gainMult: 0.82 }],
    [12, t1, 4.8, { gainMult: 0.92 }],
    [13, m1, 3.8, { gainMult: 0.75 }],
    [14, m2, 3.8, { gainMult: 0.78 }],
    [15, t1, 4.4, { gainMult: 0.86 }]
  );
}

// Helper for Beethoven Moonlight Sonata 12/8 continuous rolling triplets
function moonlightPianoBar(
  bassA: number,
  tripA: readonly [number, number, number],
  bassB?: number,
  tripB?: readonly [number, number, number],
  melody?: Readonly<Record<number, number>>
): BarVoiceMap {
  const b2 = bassB ?? bassA;
  const t2 = tripB ?? tripA;
  const specs: NoteSpec[] = [];
  for (let s = 0; s < 12; s++) {
    const secondHalf = s >= 6;
    const t = secondHalf ? t2 : tripA;
    const tripNote = t[s % 3];
    const extras: number[] = [];
    if (s === 0) {
      extras.push(bassA, bassA + 12);
    } else if (s === 6 && bassB !== undefined) {
      extras.push(b2, b2 + 12);
    }
    const mel = melody?.[s];
    if (mel !== undefined) {
      extras.push(mel);
    }
    const isBeat = s % 3 === 0;
    specs.push([
      s,
      tripNote,
      mel !== undefined ? 6.5 : isBeat ? 5.2 : 3.6,
      {
        gainMult: mel !== undefined ? 1.02 : isBeat ? 0.82 : 0.68,
        cutoffMult: mel !== undefined ? 0.96 : 0.78,
        ...(extras.length > 0 ? { extraMidi: extras } : {}),
      },
    ]);
  }
  return bar(...specs);
}

// Helper for Satie Gymnopédie 3/4 pendulum bar (beat 1 bass, beat 2 chord + optional melody)
function satiePianoBar(
  bass: number,
  chord: readonly number[],
  melody?: Readonly<Record<number, number>>
): BarVoiceMap {
  const specs: NoteSpec[] = [];
  const m0 = melody?.[0];
  const m4 = melody?.[4];
  const m8 = melody?.[8];
  specs.push([
    0,
    bass,
    9.5,
    {
      gainMult: 0.92,
      cutoffMult: 0.82,
      ...(m0 !== undefined ? { extraMidi: [m0] } : {}),
    },
  ]);
  const beat2Extras = m4 !== undefined ? [...chord.slice(1), m4] : chord.slice(1);
  specs.push([
    4,
    chord[0],
    7.8,
    {
      gainMult: 0.78,
      cutoffMult: 0.84,
      ...(beat2Extras.length > 0 ? { extraMidi: beat2Extras } : {}),
    },
  ]);
  if (m8 !== undefined) {
    specs.push([8, m8, 5.2, { gainMult: 0.92, cutoffMult: 0.92 }]);
  }
  return bar(...specs);
}

// Helper for 3/4 waltz accompaniment bar with optional melody overlay
function waltzPianoBar(
  bass: number,
  chord: readonly number[],
  melody?: Readonly<Record<number, number>>
): BarVoiceMap {
  const specs: NoteSpec[] = [];
  for (let s = 0; s < 12; s++) {
    const mel = melody?.[s];
    if (s === 0) {
      specs.push([
        0,
        bass,
        5.5,
        {
          gainMult: 0.98,
          ...(mel !== undefined ? { extraMidi: [mel] } : {}),
        },
      ]);
    } else if (s === 4 || s === 8) {
      const extras = mel !== undefined ? [...chord.slice(1), mel] : chord.slice(1);
      specs.push([
        s,
        chord[0],
        3.6,
        {
          gainMult: s === 4 ? 0.76 : 0.72,
          ...(extras.length > 0 ? { extraMidi: extras } : {}),
        },
      ]);
    } else if (mel !== undefined) {
      specs.push([s, mel, 4.0, { gainMult: 0.9 }]);
    }
  }
  return bar(...specs);
}

// -----------------------------------------------------------------------------
// 1. Prelude in C Major — J.S. Bach (BWV 846)
// Key: C major (C4 = 60), 16 steps/bar (4/4)
// Exact 16-bar harmonic sequence of BWV 846 with iconic broken-chord piano!
// -----------------------------------------------------------------------------
const MORNING_PRELUDE: PieceScore = {
  id: 'morning_prelude',
  stepsPerBar: 16,
  tonicMidi: 60, // C4
  scaleSemitones: MAJOR_SCALE,
  sections: ['I · Opening', 'II · Ascent', 'III · Modulations', 'IV · Tonic Cadence'],
  chordRoots: [0, 1, 4, 0, 5, 1, 4, 0, 5, 1, 4, 4, 1, 1, 4, 0],
  phraseGain: [
    0.92, 0.95, 0.97, 0.94,
    0.98, 1.01, 1.03, 0.98,
    0.88, 0.9, 0.93, 0.95,
    0.98, 1.02, 1.06, 0.96,
  ],
  metronome: Array.from({ length: 16 }, () => METRO_4_4),
  piano: [
    // Bars 0-3: C | Dm7/C | G7/B | C
    bachPianoBar(60, 64, 67, 72, 76), // C4-E4-G4-C5-E5
    bachPianoBar(60, 62, 69, 74, 77), // C4-D4-A4-D5-F5
    bachPianoBar(59, 62, 67, 74, 77), // B3-D4-G4-D5-F5
    bachPianoBar(60, 64, 67, 72, 76), // C4-E4-G4-C5-E5
    // Bars 4-7: Am/C | D7/C | G/B | Cmaj7/B
    bachPianoBar(60, 64, 69, 76, 81), // C4-E4-A4-E5-A5
    bachPianoBar(60, 62, 66, 69, 74), // C4-D4-F#4-A4-D5
    bachPianoBar(59, 62, 67, 74, 79), // B3-D4-G4-D5-G5
    bachPianoBar(59, 60, 64, 67, 72), // B3-C4-E4-G4-C5
    // Bars 8-11: Am7 | D7 | G | G#dim7/G
    bachPianoBar(57, 60, 64, 67, 72), // A3-C4-E4-G4-C5
    bachPianoBar(50, 57, 62, 66, 72), // D3-A3-D4-F#4-C5
    bachPianoBar(55, 59, 62, 67, 71), // G3-B3-D4-G4-B4
    bachPianoBar(55, 58, 64, 67, 73), // G3-Bb3-E4-G4-C#5
    // Bars 12-15: Dm/F | Fdim7 | G7 | C
    bachPianoBar(53, 57, 62, 69, 74), // F3-A3-D4-A4-D5
    bachPianoBar(53, 56, 62, 65, 71), // F3-Ab3-D4-F4-B4
    bachPianoBar(55, 62, 67, 71, 77), // G3-D4-G4-B4-F5
    bar(
      [0, 48, 12.0, { gainMult: 1.05, extraMidi: [60, 64, 67, 72] }],
      [4, 67, 8.5, { gainMult: 0.88 }],
      [8, 72, 10.0, { gainMult: 0.96, extraMidi: [64, 76] }]
    ),
  ],
  voices: {
    cello: [
      bar([0, 48, 7.5], [8, 48, 7.0]), // C3
      bar([0, 48, 7.5], [8, 50, 6.8]), // C3 -> D3
      bar([0, 47, 7.5], [8, 47, 7.0]), // B2
      bar([0, 48, 7.5], [8, 48, 7.0]), // C3
      bar([0, 48, 7.5], [8, 45, 7.0]), // C3 -> A2
      bar([0, 48, 7.5], [8, 50, 6.8]), // C3 -> D3
      bar([0, 47, 7.5], [8, 43, 7.0]), // B2 -> G2
      bar([0, 47, 7.5], [8, 48, 7.0]), // B2 -> C3
      bar([0, 45, 11.5, { gainMult: 0.9 }]), // A2
      bar([0, 50, 11.5, { gainMult: 0.9 }]), // D3
      bar([0, 43, 11.5, { gainMult: 0.92 }]), // G2
      bar([0, 43, 7.5], [8, 46, 6.8]), // G2 -> Bb2
      bar([0, 41, 7.5], [8, 45, 6.8]), // F2 -> A2
      bar([0, 41, 7.5], [8, 44, 6.8]), // F2 -> Ab2
      bar([0, 43, 7.5], [8, 47, 6.8]), // G2 -> B2
      bar([0, 48, 14.0, { gainMult: 1.05, extraMidi: [55] }]), // C3 + G3
    ],
    violin: [
      // Singing Gounod-inspired soaring counter-melody over Bach chords
      bar([0, 64, 5.5], [6, 67, 4.8], [12, 72, 4.5]), // E4 - G4 - C5
      bar([0, 65, 6.0], [8, 69, 4.8], [12, 74, 4.5]), // F4 - A4 - D5
      bar([0, 67, 5.8], [8, 71, 4.8], [12, 74, 4.5]), // G4 - B4 - D5
      bar([0, 72, 6.8], [8, 76, 6.0]), // C5 - E5
      bar([0, 81, 6.2], [8, 76, 5.2], [12, 72, 4.5]), // A5 - E5 - C5
      bar([0, 74, 6.0], [8, 78, 5.2], [12, 74, 4.5]), // D5 - F#5 - D5
      bar([0, 79, 6.2], [8, 74, 5.2], [12, 71, 4.5]), // G5 - D5 - B4
      bar([0, 72, 7.0], [8, 76, 6.0]), // C5 - E5
      bar([0, 72, 6.5, { gainMult: 0.9 }], [8, 69, 6.5, { gainMult: 0.88 }]), // C5 - A4
      bar([0, 66, 6.5, { gainMult: 0.9 }], [8, 72, 6.2]), // F#4 - C5
      bar([0, 71, 6.5], [8, 67, 6.2]), // B4 - G4
      bar([0, 73, 6.2], [8, 70, 6.0]), // C#5 - Bb4
      bar([0, 74, 6.0], [8, 69, 5.5], [12, 65, 4.5]), // D5 - A4 - F4
      bar([0, 71, 6.0], [8, 68, 5.5], [12, 65, 4.5]), // B4 - Ab4 - F4
      bar([0, 71, 5.5], [8, 74, 5.5], [12, 77, 4.8]), // B4 - D5 - F5
      bar([0, 76, 13.5, { gainMult: 1.02 }]), // E5 radiant cadence
    ],
    flute: [
      bar([0, 76, 4.2], [6, 79, 4.4], [12, 76, 4.0]),
      bar([6, 77, 4.5], [12, 74, 4.2]),
      bar([0, 74, 4.2], [6, 77, 4.4], [12, 74, 4.2]),
      bar([6, 76, 4.8], [12, 72, 4.4]),
      bar([0, 81, 4.4], [6, 79, 4.2], [12, 76, 4.4]),
      bar([6, 78, 4.6], [12, 74, 4.2]),
      bar([0, 79, 4.4], [6, 83, 4.6], [12, 79, 4.4]),
      bar([4, 76, 5.2], [10, 72, 5.0]),
      bar([4, 76, 5.5, { gainMult: 0.96 }], [12, 72, 5.2]),
      bar([4, 78, 5.5, { gainMult: 0.96 }], [12, 74, 5.2]),
      bar([4, 79, 5.5], [12, 74, 5.2]),
      bar([4, 79, 5.2], [12, 76, 5.0]),
      bar([0, 77, 4.4], [6, 81, 4.6], [12, 77, 4.4]),
      bar([0, 77, 4.4], [6, 80, 4.6], [12, 74, 4.4]),
      bar([0, 79, 4.6], [6, 83, 4.8], [12, 77, 4.6]),
      bar([0, 84, 11.5, { gainMult: 1.0 }]),
    ],
    horn: [
      bar([0, 48, 7.0], [8, 55, 6.2]),
      bar([0, 50, 7.0]),
      bar([0, 55, 7.0], [8, 53, 6.0]),
      bar([0, 52, 7.5]),
      bar([0, 57, 7.0], [8, 52, 6.2]),
      bar([0, 50, 7.0]),
      bar([0, 55, 7.0], [8, 59, 6.2]),
      bar([0, 52, 8.0]),
      REST,
      REST,
      REST,
      bar([0, 55, 9.0, { gainMult: 0.8 }]),
      bar([0, 53, 7.2], [8, 57, 6.2]),
      bar([0, 53, 7.2], [8, 56, 6.2]),
      bar([0, 55, 7.8], [8, 59, 6.8]),
      bar([0, 48, 12.5, { gainMult: 1.05, extraMidi: [55] }]),
    ],
    harp: [
      bar([1, 67, 3.6], [5, 72, 3.6], [9, 76, 3.8], [13, 72, 3.6]),
      bar([1, 69, 3.6], [5, 74, 3.6], [9, 77, 3.8], [13, 74, 3.6]),
      bar([1, 67, 3.6], [5, 74, 3.6], [9, 77, 3.8], [13, 71, 3.6]),
      bar([1, 67, 3.6], [5, 72, 3.6], [9, 76, 3.8], [13, 79, 3.6]),
      bar([1, 69, 3.6], [5, 76, 3.6], [9, 81, 3.8], [13, 76, 3.6]),
      bar([1, 66, 3.6], [5, 69, 3.6], [9, 74, 3.8], [13, 78, 3.6]),
      bar([1, 67, 3.6], [5, 74, 3.6], [9, 79, 3.8], [13, 74, 3.6]),
      bar([1, 64, 3.6], [5, 67, 3.6], [9, 72, 3.8], [13, 76, 3.6]),
      bar([2, 67, 4.4], [10, 72, 4.6]),
      bar([2, 66, 4.4], [10, 72, 4.6]),
      bar([2, 67, 4.4], [10, 71, 4.6]),
      bar([2, 67, 4.4], [10, 73, 4.6]),
      bar([1, 69, 3.6], [5, 74, 3.6], [9, 77, 3.8], [13, 74, 3.6]),
      bar([1, 68, 3.6], [5, 71, 3.6], [9, 74, 3.8], [13, 71, 3.6]),
      bar([1, 67, 3.6], [5, 71, 3.6], [9, 77, 4.0], [13, 79, 3.8]),
      bar([1, 72, 5.5], [5, 76, 6.0], [9, 79, 6.5]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 2. Nocturne, Op. 9 No. 2 — Frédéric Chopin
// Key: Eb major (Eb4 = 63), 12 steps/bar (12/8 — four dotted-quarter beats)
// Authentic Eb major singing melody Bb4–G5–F5–G5–F5–Eb5–Bb4 over Eb waltz bass!
// -----------------------------------------------------------------------------
const NOCTURNE_VELVET: PieceScore = {
  id: 'nocturne_velvet',
  stepsPerBar: 12,
  tonicMidi: 63, // Eb4
  scaleSemitones: MAJOR_SCALE,
  sections: ['I · Cantabile', 'II · Ornamental Turn', 'III · Dolcissimo', 'IV · Nocturne Coda'],
  chordRoots: [0, 5, 1, 0, 0, 5, 1, 0, 4, 0, 3, 4, 0, 5, 1, 0],
  phraseGain: [
    0.9, 0.94, 0.97, 0.92,
    0.96, 1.0, 1.03, 0.95,
    0.86, 0.9, 0.94, 0.96,
    1.02, 1.05, 1.02, 0.88,
  ],
  metronome: [
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
  ],
  piano: [
    // Bar 0: Eb -> G7/D | Melody: Bb4(0) -> G5(3) -> F5(8) -> G5(9) -> F5(10) -> Eb5(11)
    bar(
      [0, 51, 5.2, { extraMidi: [70] }],
      [1, 58, 3.0, { gainMult: 0.72, extraMidi: [63, 67] }],
      [3, 50, 5.2, { extraMidi: [79], gainMult: 1.02 }],
      [4, 59, 3.0, { gainMult: 0.72, extraMidi: [65, 67] }],
      [6, 51, 4.8, { gainMult: 0.86 }],
      [7, 58, 3.0, { gainMult: 0.72, extraMidi: [63, 67] }],
      [8, 77, 2.8, { gainMult: 0.94 }],
      [9, 55, 4.2, { extraMidi: [79], gainMult: 0.96 }],
      [10, 77, 2.4, { gainMult: 0.9 }],
      [11, 75, 2.8, { gainMult: 0.9 }]
    ),
    // Bar 1: Cm -> G7/B -> Cm | Melody: G5(0) -> C5(3) -> C5(9) -> Bb4(11)
    bar(
      [0, 48, 5.2, { extraMidi: [79], gainMult: 1.0 }],
      [1, 55, 3.0, { gainMult: 0.72, extraMidi: [60, 63] }],
      [3, 47, 5.2, { extraMidi: [72], gainMult: 0.95 }],
      [4, 55, 3.0, { gainMult: 0.72, extraMidi: [62, 65] }],
      [6, 48, 4.8, { gainMult: 0.86 }],
      [7, 55, 3.0, { gainMult: 0.72, extraMidi: [60, 63] }],
      [9, 48, 4.5, { extraMidi: [72], gainMult: 0.9 }],
      [11, 70, 3.0, { gainMult: 0.92 }]
    ),
    // Bar 2: Fm7 -> Bb7 | Melody: Ab5(0) -> G5(3) -> F5(6) -> Eb5(9) -> D5(11)
    bar(
      [0, 41, 5.2, { extraMidi: [80], gainMult: 1.0 }],
      [1, 53, 3.0, { gainMult: 0.72, extraMidi: [56, 60] }],
      [3, 41, 4.8, { extraMidi: [79], gainMult: 0.96 }],
      [4, 53, 3.0, { gainMult: 0.72, extraMidi: [56, 63] }],
      [6, 46, 5.0, { extraMidi: [77], gainMult: 0.95 }],
      [7, 56, 3.0, { gainMult: 0.72, extraMidi: [58, 62] }],
      [9, 46, 4.6, { extraMidi: [75], gainMult: 0.92 }],
      [11, 74, 3.0, { gainMult: 0.9 }]
    ),
    // Bar 3: Eb -> Bb7 | Melody: Eb5(0) -> G5(6) -> F5(9) -> Bb4(11)
    bar(
      [0, 51, 5.8, { extraMidi: [75], gainMult: 0.98 }],
      [1, 58, 3.0, { gainMult: 0.72, extraMidi: [63, 67] }],
      [3, 55, 4.5, { gainMult: 0.8 }],
      [4, 58, 3.0, { gainMult: 0.7, extraMidi: [63, 67] }],
      [6, 46, 5.0, { extraMidi: [79], gainMult: 0.94 }],
      [7, 56, 3.0, { gainMult: 0.72, extraMidi: [58, 62] }],
      [9, 46, 4.6, { extraMidi: [77], gainMult: 0.9 }],
      [11, 70, 3.2, { gainMult: 0.88 }]
    ),
    // Bar 4: Eb -> G7/D (ornamental variation) | Bb4 -> G5 -> A5 -> G5 -> F5 -> Eb5
    bar(
      [0, 51, 5.2, { extraMidi: [70] }],
      [1, 58, 3.0, { gainMult: 0.72, extraMidi: [63, 67] }],
      [3, 50, 5.2, { extraMidi: [79], gainMult: 1.02 }],
      [4, 59, 3.0, { gainMult: 0.72, extraMidi: [65, 67] }],
      [6, 51, 4.8, { extraMidi: [81], gainMult: 0.96 }],
      [8, 79, 2.6, { gainMult: 0.94 }],
      [9, 55, 4.4, { extraMidi: [77], gainMult: 0.94 }],
      [11, 75, 2.8, { gainMult: 0.9 }]
    ),
    // Bar 5: Cm -> G7 -> Cm | G5 -> C5 -> D5 -> Eb5 -> D5
    bar(
      [0, 48, 5.2, { extraMidi: [79], gainMult: 1.0 }],
      [1, 55, 3.0, { gainMult: 0.72, extraMidi: [60, 63] }],
      [3, 47, 5.0, { extraMidi: [72], gainMult: 0.94 }],
      [4, 55, 3.0, { gainMult: 0.72, extraMidi: [62, 65] }],
      [6, 48, 4.8, { extraMidi: [74], gainMult: 0.94 }],
      [9, 48, 4.6, { extraMidi: [75], gainMult: 0.92 }],
      [11, 74, 2.8, { gainMult: 0.9 }]
    ),
    // Bar 6: Fm7 -> Bb7 | C5 -> Ab5 -> G5 -> F5 -> Eb5 -> D5
    bar(
      [0, 41, 5.2, { extraMidi: [72], gainMult: 0.96 }],
      [1, 53, 3.0, { gainMult: 0.72, extraMidi: [56, 60] }],
      [3, 41, 5.0, { extraMidi: [80], gainMult: 1.02 }],
      [6, 46, 4.8, { extraMidi: [79], gainMult: 0.96 }],
      [8, 77, 2.6, { gainMult: 0.92 }],
      [9, 46, 4.6, { extraMidi: [75], gainMult: 0.92 }],
      [11, 74, 2.8, { gainMult: 0.9 }]
    ),
    // Bar 7: Eb resolution
    bar(
      [0, 51, 6.5, { extraMidi: [75], gainMult: 0.98 }],
      [2, 58, 3.5, { gainMult: 0.72, extraMidi: [63, 67] }],
      [6, 51, 5.5, { gainMult: 0.84, extraMidi: [63, 67] }],
      [9, 70, 3.8, { gainMult: 0.88 }]
    ),
    // Bars 8-11: Dolcissimo middle section (Bb7 -> Eb -> Ab -> Bb7)
    bar(
      [0, 46, 6.2, { extraMidi: [74], gainMult: 0.88 }],
      [3, 56, 4.5, { extraMidi: [77], gainMult: 0.9 }],
      [6, 58, 5.0, { extraMidi: [75], gainMult: 0.88 }],
      [9, 62, 4.5, { extraMidi: [74], gainMult: 0.86 }]
    ),
    bar(
      [0, 51, 6.2, { extraMidi: [75], gainMult: 0.9 }],
      [3, 58, 4.5, { extraMidi: [79], gainMult: 0.94 }],
      [6, 63, 5.0, { extraMidi: [77], gainMult: 0.9 }],
      [9, 58, 4.5, { extraMidi: [75], gainMult: 0.88 }]
    ),
    bar(
      [0, 44, 6.2, { extraMidi: [80], gainMult: 0.94 }],
      [3, 56, 4.5, { extraMidi: [79], gainMult: 0.92 }],
      [6, 41, 5.0, { extraMidi: [77], gainMult: 0.9 }],
      [9, 53, 4.5, { extraMidi: [72], gainMult: 0.88 }]
    ),
    bar(
      [0, 46, 6.2, { extraMidi: [74], gainMult: 0.92 }],
      [3, 58, 4.5, { extraMidi: [77], gainMult: 0.94 }],
      [6, 56, 5.0, { extraMidi: [80], gainMult: 0.96 }],
      [9, 58, 4.5, { extraMidi: [77], gainMult: 0.9 }],
      [11, 70, 3.2, { gainMult: 0.9 }]
    ),
    // Bars 12-15: Expressive return & serene Eb major coda
    bar(
      [0, 51, 5.4, { extraMidi: [79], gainMult: 1.02 }],
      [1, 58, 3.0, { gainMult: 0.74, extraMidi: [63, 67] }],
      [3, 50, 5.4, { extraMidi: [82], gainMult: 1.04 }],
      [6, 51, 5.0, { extraMidi: [80], gainMult: 0.98 }],
      [9, 55, 4.6, { extraMidi: [79], gainMult: 0.96 }],
      [11, 77, 2.8, { gainMult: 0.92 }]
    ),
    bar(
      [0, 48, 5.4, { extraMidi: [75], gainMult: 1.0 }],
      [1, 55, 3.0, { gainMult: 0.74, extraMidi: [60, 63] }],
      [3, 48, 5.0, { extraMidi: [72], gainMult: 0.95 }],
      [6, 44, 5.2, { extraMidi: [80], gainMult: 1.0 }],
      [9, 44, 4.8, { extraMidi: [79], gainMult: 0.96 }]
    ),
    bar(
      [0, 41, 5.4, { extraMidi: [77], gainMult: 0.98 }],
      [1, 53, 3.0, { gainMult: 0.74, extraMidi: [56, 60] }],
      [3, 41, 5.0, { extraMidi: [79], gainMult: 0.96 }],
      [6, 46, 5.2, { extraMidi: [77], gainMult: 0.94 }],
      [9, 46, 4.8, { extraMidi: [75], gainMult: 0.92 }],
      [11, 74, 3.0, { gainMult: 0.9 }]
    ),
    bar(
      [0, 39, 12.0, { extraMidi: [51, 63, 67, 75], gainMult: 0.96 }],
      [6, 70, 7.5, { gainMult: 0.78, extraMidi: [75] }]
    ),
  ],
  voices: {
    cello: [
      bar([0, 39, 6.2], [6, 46, 5.8]), // Eb2 - Bb2
      bar([0, 48, 6.2], [6, 43, 5.8]), // C3 - G2
      bar([0, 41, 6.2], [6, 46, 5.8]), // F2 - Bb2
      bar([0, 39, 6.2], [6, 46, 5.8]), // Eb2 - Bb2
      bar([0, 39, 6.2], [6, 50, 5.8]), // Eb2 - D3
      bar([0, 48, 6.2], [6, 47, 5.8]), // C3 - B2
      bar([0, 41, 6.2], [6, 46, 5.8]), // F2 - Bb2
      bar([0, 39, 10.5]), // Eb2
      bar([0, 46, 10.5, { gainMult: 0.85 }]), // Bb2
      bar([0, 39, 10.5, { gainMult: 0.86 }]), // Eb2
      bar([0, 44, 6.2, { gainMult: 0.88 }], [6, 41, 5.8, { gainMult: 0.86 }]), // Ab2 - F2
      bar([0, 46, 10.5, { gainMult: 0.88 }]), // Bb2
      bar([0, 39, 6.2], [6, 50, 5.8]), // Eb2 - D3
      bar([0, 48, 6.2], [6, 44, 5.8]), // C3 - Ab2
      bar([0, 41, 6.2], [6, 46, 5.8]), // F2 - Bb2
      bar([0, 39, 12.0, { extraMidi: [46], gainMult: 0.96 }]), // Eb2 + Bb2
    ],
    violin: [
      bar([0, 70, 3.6], [3, 79, 5.2], [8, 77, 2.4], [9, 79, 2.2], [10, 77, 2.2], [11, 75, 2.6]),
      bar([0, 79, 3.8], [3, 72, 5.8], [9, 72, 2.8], [11, 70, 2.6]),
      bar([0, 80, 3.8], [3, 79, 3.6], [6, 77, 3.8], [9, 75, 2.8], [11, 74, 2.6]),
      bar([0, 75, 6.2], [6, 79, 3.8], [9, 77, 3.0], [11, 70, 2.6]),
      bar([0, 70, 3.6], [3, 79, 3.8], [6, 81, 3.0], [8, 79, 2.4], [9, 77, 2.8], [11, 75, 2.6]),
      bar([0, 79, 3.8], [3, 72, 3.8], [6, 74, 3.6], [9, 75, 2.8], [11, 74, 2.6]),
      bar([0, 72, 3.8], [3, 80, 3.8], [6, 79, 3.0], [8, 77, 2.4], [9, 75, 2.8], [11, 74, 2.6]),
      bar([0, 75, 8.8], [9, 70, 3.2]),
      bar([0, 74, 4.0, { gainMult: 0.88 }], [3, 77, 3.8], [6, 75, 3.8], [9, 74, 3.8]),
      bar([0, 75, 4.0, { gainMult: 0.9 }], [3, 79, 3.8], [6, 77, 3.8], [9, 75, 3.8]),
      bar([0, 80, 4.0], [3, 79, 3.8], [6, 77, 3.8], [9, 72, 3.8]),
      bar([0, 74, 3.8], [3, 77, 3.8], [6, 80, 3.8], [9, 77, 2.8], [11, 70, 2.6]),
      bar([0, 79, 3.8, { gainMult: 1.04 }], [3, 82, 4.2, { gainMult: 1.06 }], [6, 80, 3.8], [9, 79, 2.8], [11, 77, 2.6]),
      bar([0, 75, 3.8], [3, 72, 3.8], [6, 80, 4.0], [9, 79, 3.8]),
      bar([0, 77, 3.8], [3, 79, 3.8], [6, 77, 3.8], [9, 75, 2.8], [11, 74, 2.6]),
      bar([0, 75, 11.5, { gainMult: 0.94 }]),
    ],
    flute: [
      REST,
      bar([6, 79, 4.8, { gainMult: 0.84 }]),
      bar([3, 80, 4.6, { gainMult: 0.86 }], [9, 77, 4.4]),
      bar([0, 79, 5.8, { gainMult: 0.82 }]),
      bar([6, 82, 4.6, { gainMult: 0.88 }]),
      bar([6, 79, 4.8, { gainMult: 0.88 }]),
      bar([3, 80, 4.8], [9, 77, 4.6]),
      bar([0, 79, 7.2, { gainMult: 0.85 }]),
      bar([0, 82, 5.2, { gainMult: 0.92 }], [6, 80, 5.2]),
      bar([0, 79, 5.2, { gainMult: 0.92 }], [6, 82, 5.2]),
      bar([0, 84, 5.2, { gainMult: 0.94 }], [6, 80, 5.2]),
      bar([0, 82, 5.2, { gainMult: 0.9 }], [6, 77, 5.2]),
      bar([3, 82, 5.0], [9, 79, 4.8]),
      bar([6, 84, 5.0], [9, 82, 4.6]),
      bar([3, 80, 4.8], [9, 77, 4.6]),
      bar([0, 79, 10.5, { gainMult: 0.86 }]),
    ],
    horn: [
      REST,
      REST,
      bar([0, 53, 8.5, { gainMult: 0.76 }]),
      bar([0, 51, 9.5, { gainMult: 0.74 }]),
      bar([0, 51, 8.5, { gainMult: 0.82 }]),
      bar([0, 48, 8.5, { gainMult: 0.82 }]),
      bar([0, 53, 8.5, { gainMult: 0.84 }]),
      bar([0, 51, 9.5, { gainMult: 0.82 }]),
      REST,
      REST,
      REST,
      bar([0, 58, 9.5, { gainMult: 0.78 }]),
      bar([0, 51, 8.5, { gainMult: 0.9 }]),
      bar([0, 48, 8.5, { gainMult: 0.9 }]),
      bar([0, 53, 8.5, { gainMult: 0.92 }]),
      bar([0, 51, 11.5, { gainMult: 0.88, extraMidi: [58] }]),
    ],
    harp: [
      bar([3, 67, 4.0], [9, 70, 4.0]),
      bar([3, 63, 4.0], [9, 67, 4.0]),
      bar([3, 68, 4.0], [9, 70, 4.0]),
      bar([3, 67, 4.2], [9, 74, 4.2]),
      bar([3, 70, 4.0], [9, 75, 4.0]),
      bar([3, 67, 4.0], [9, 72, 4.0]),
      bar([3, 68, 4.0], [9, 74, 4.0]),
      bar([3, 70, 4.8], [9, 75, 4.8]),
      bar([2, 70, 4.6], [8, 74, 4.6]),
      bar([2, 70, 4.6], [8, 75, 4.6]),
      bar([2, 72, 4.6], [8, 77, 4.6]),
      bar([2, 70, 4.6], [8, 74, 4.6]),
      bar([3, 70, 4.0], [6, 75, 4.0], [9, 79, 4.2]),
      bar([3, 67, 4.0], [6, 72, 4.0], [9, 75, 4.2]),
      bar([3, 68, 4.0], [6, 70, 4.0], [9, 74, 4.2]),
      bar([0, 67, 6.2], [4, 70, 6.5], [8, 75, 7.2]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 3. Gymnopédie No. 1 — Erik Satie
// Key: D major (D4 = 62), 12 steps/bar (3/4 — beat 1=0, beat 2=4, beat 3=8)
// Authentic Gmaj7 / Dmaj7 pendulum + F#5–A5–G5–F#5–C#5–B4–C#5–D5 melody!
// -----------------------------------------------------------------------------
const GYMNOPEDIE_DRIFT: PieceScore = {
  id: 'gymnopedie_drift',
  stepsPerBar: 12,
  tonicMidi: 62, // D4
  scaleSemitones: MAJOR_SCALE,
  sections: ['I · Pendulum', 'II · Theme A', 'III · Wistful B', 'IV · Serene Drift'],
  chordRoots: [3, 0, 3, 0, 3, 0, 3, 0, 3, 2, 5, 1, 4, 0, 3, 0],
  phraseGain: [
    0.84, 0.86, 0.88, 0.86,
    0.94, 0.97, 0.95, 0.9,
    0.88, 0.94, 0.98, 0.96,
    0.94, 0.92, 0.89, 0.85,
  ],
  metronome: [
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
  ],
  piano: [
    // Bars 0-3: Iconic Gmaj7 / Dmaj7 pendulum introduction
    satiePianoBar(43, [59, 62, 66]), // G2 + B3-D4-F#4
    satiePianoBar(38, [57, 61, 66]), // D2 + A3-C#4-F#4
    satiePianoBar(43, [59, 62, 66]), // G2 + B3-D4-F#4
    satiePianoBar(38, [57, 61, 66]), // D2 + A3-C#4-F#4
    // Bars 4-7: Iconic Satie melody F#5-A5 | G5-F#5-C#5 | B4-C#5-D5 | A4
    satiePianoBar(43, [59, 62, 66], { 4: 78, 8: 81 }), // F#5, A5
    satiePianoBar(38, [57, 61, 66], { 0: 79, 4: 78, 8: 73 }), // G5, F#5, C#5
    satiePianoBar(43, [59, 62, 66], { 0: 71, 4: 73, 8: 74 }), // B4, C#5, D5
    satiePianoBar(38, [57, 61, 66], { 0: 69 }), // A4
    // Bars 8-11: Continuation over Gmaj7 -> F#m7 -> Bm7 -> Em7
    satiePianoBar(43, [59, 62, 66], { 0: 66 }), // F#4
    satiePianoBar(42, [57, 61, 66], { 4: 78, 8: 81 }), // F#5, A5
    satiePianoBar(47, [62, 66, 69], { 0: 79, 4: 78, 8: 73 }), // G5, F#5, C#5
    satiePianoBar(40, [59, 62, 66], { 0: 71, 4: 73, 8: 74 }), // B4, C#5, D5
    // Bars 12-15: Luminous resolution
    satiePianoBar(45, [59, 64, 67], { 0: 69, 4: 73, 8: 78 }), // A4, C#5, F#5
    satiePianoBar(42, [57, 62, 66], { 0: 76, 4: 74, 8: 71 }), // E5, D5, B4
    satiePianoBar(43, [59, 64, 67], { 0: 74, 8: 73 }), // D5, C#5
    satiePianoBar(38, [57, 61, 66], { 0: 74 }), // D5 floating resolve
  ],
  voices: {
    cello: [
      bar([0, 43, 10.5]), // G2
      bar([0, 38, 10.5]), // D2
      bar([0, 43, 10.5]), // G2
      bar([0, 38, 10.5]), // D2
      bar([0, 43, 10.5]), // G2
      bar([0, 38, 10.5]), // D2
      bar([0, 43, 10.5]), // G2
      bar([0, 38, 10.5]), // D2
      bar([0, 43, 10.5, { gainMult: 0.88 }]), // G2
      bar([0, 42, 10.5, { gainMult: 0.9 }]), // F#2
      bar([0, 47, 10.5, { gainMult: 0.9 }]), // B2
      bar([0, 40, 10.5, { gainMult: 0.9 }]), // E2
      bar([0, 45, 10.5]), // A2
      bar([0, 42, 10.5]), // F#2
      bar([0, 43, 10.5]), // G2
      bar([0, 38, 12.5, { extraMidi: [45] }]), // D2 + A2
    ],
    violin: [
      // Rests gently in bars 0-1, sighs softly in bar 2-3, sings full theme in bars 4-15
      REST,
      REST,
      bar([4, 66, 7.5, { gainMult: 0.78 }]), // F#4
      bar([4, 61, 7.5, { gainMult: 0.76 }]), // C#4
      bar([4, 78, 4.6], [8, 81, 4.6]), // F#5 - A5
      bar([0, 79, 4.4], [4, 78, 4.4], [8, 73, 4.6]), // G5 - F#5 - C#5
      bar([0, 71, 4.4], [4, 73, 4.4], [8, 74, 4.6]), // B4 - C#5 - D5
      bar([0, 69, 10.8]), // A4
      bar([0, 66, 10.5, { gainMult: 0.88 }]), // F#4
      bar([4, 78, 4.6], [8, 81, 4.6]), // F#5 - A5
      bar([0, 79, 4.4], [4, 78, 4.4], [8, 73, 4.6]), // G5 - F#5 - C#5
      bar([0, 71, 4.4], [4, 73, 4.4], [8, 74, 4.6]), // B4 - C#5 - D5
      bar([0, 69, 4.4], [4, 73, 4.4], [8, 78, 4.6]), // A4 - C#5 - F#5
      bar([0, 76, 4.4], [4, 74, 4.4], [8, 71, 4.6]), // E5 - D5 - B4
      bar([0, 74, 6.8], [8, 73, 4.6]), // D5 - C#5
      bar([0, 74, 11.8, { gainMult: 0.9 }]), // D5
    ],
    flute: [
      REST,
      bar([4, 78, 6.2, { gainMult: 0.76 }]),
      REST,
      bar([4, 73, 6.2, { gainMult: 0.76 }]),
      bar([8, 81, 5.2, { gainMult: 0.84 }]),
      bar([4, 78, 5.2, { gainMult: 0.84 }]),
      bar([8, 74, 5.5, { gainMult: 0.84 }]),
      bar([4, 78, 7.0, { gainMult: 0.82 }]),
      bar([4, 74, 6.8, { gainMult: 0.86 }]),
      bar([4, 81, 5.6, { gainMult: 0.88 }]),
      bar([4, 78, 5.6, { gainMult: 0.88 }]),
      bar([4, 74, 5.6, { gainMult: 0.88 }]),
      bar([8, 78, 5.4, { gainMult: 0.86 }]),
      bar([4, 76, 5.4, { gainMult: 0.84 }]),
      bar([4, 74, 6.0, { gainMult: 0.82 }]),
      bar([0, 78, 11.0, { gainMult: 0.82 }]),
    ],
    horn: [
      REST,
      REST,
      REST,
      REST,
      bar([0, 55, 10.0, { gainMult: 0.76 }]), // G3
      bar([0, 50, 10.0, { gainMult: 0.76 }]), // D3
      bar([0, 55, 10.0, { gainMult: 0.76 }]), // G3
      bar([0, 50, 10.0, { gainMult: 0.76 }]), // D3
      REST,
      REST,
      bar([0, 54, 10.0, { gainMult: 0.78 }]), // F#3
      bar([0, 52, 10.0, { gainMult: 0.78 }]), // E3
      bar([0, 57, 10.0, { gainMult: 0.8 }]), // A3
      bar([0, 54, 10.0, { gainMult: 0.78 }]), // F#3
      bar([0, 55, 10.0, { gainMult: 0.78 }]), // G3
      bar([0, 50, 12.0, { gainMult: 0.82, extraMidi: [57] }]), // D3 + A3
    ],
    harp: [
      bar([4, 66, 5.4], [8, 71, 5.4]),
      bar([4, 66, 5.4], [8, 73, 5.4]),
      bar([4, 66, 5.4], [8, 74, 5.4]),
      bar([4, 66, 5.4], [8, 73, 5.4]),
      bar([4, 71, 5.2], [8, 74, 5.2]),
      bar([4, 69, 5.2], [8, 73, 5.2]),
      bar([4, 71, 5.2], [8, 74, 5.2]),
      bar([4, 73, 5.6], [8, 78, 5.6]),
      bar([4, 66, 5.6]),
      bar([4, 69, 5.6]),
      bar([4, 74, 5.6]),
      bar([4, 71, 5.6]),
      bar([4, 73, 5.2], [8, 76, 5.2]),
      bar([4, 74, 5.2], [8, 78, 5.2]),
      bar([4, 71, 5.6], [8, 76, 5.6]),
      bar([0, 69, 7.5], [4, 73, 8.0], [8, 78, 8.8]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 4. Canon in D — Johann Pachelbel
// Key: D major (D4 = 62), 16 steps/bar (4/4)
// Authentic ground bass D–A–Bm–F#m–G–D–G–A + F#5–E5–D5–C#5–B4–A4–B4–C#5 canon!
// -----------------------------------------------------------------------------
const BRANDENBURG_DIALOGUE: PieceScore = {
  id: 'brandenburg_dialogue',
  stepsPerBar: 16,
  tonicMidi: 62, // D4
  scaleSemitones: MAJOR_SCALE,
  sections: ['I · Ground Theme', 'II · Quarter Flow', 'III · Canon in 8ths', 'IV · Full Canon'],
  chordRoots: [0, 5, 3, 3, 0, 5, 3, 3, 0, 5, 3, 3, 0, 5, 3, 3],
  phraseGain: [
    0.9, 0.92, 0.94, 0.96,
    0.95, 0.98, 1.0, 1.01,
    0.94, 0.98, 1.02, 1.04,
    1.0, 1.04, 1.07, 0.98,
  ],
  metronome: Array.from({ length: 16 }, () => METRO_4_4),
  piano: [
    // Bars 0-3: Ground bass + iconic half-note theme F#5–E5 | D5–C#5 | B4–A4 | B4–C#5
    bar(
      [0, 50, 7.5, { extraMidi: [57, 62, 78] }],
      [4, 66, 4.2, { gainMult: 0.78 }],
      [8, 45, 7.5, { extraMidi: [57, 61, 76] }],
      [12, 64, 4.2, { gainMult: 0.78 }]
    ),
    bar(
      [0, 47, 7.5, { extraMidi: [54, 59, 74] }],
      [4, 62, 4.2, { gainMult: 0.78 }],
      [8, 42, 7.5, { extraMidi: [54, 57, 73] }],
      [12, 61, 4.2, { gainMult: 0.78 }]
    ),
    bar(
      [0, 43, 7.5, { extraMidi: [55, 59, 71] }],
      [4, 62, 4.2, { gainMult: 0.78 }],
      [8, 50, 7.5, { extraMidi: [57, 62, 69] }],
      [12, 66, 4.2, { gainMult: 0.78 }]
    ),
    bar(
      [0, 43, 7.5, { extraMidi: [55, 59, 71] }],
      [4, 62, 4.2, { gainMult: 0.78 }],
      [8, 45, 7.5, { extraMidi: [57, 64, 73] }],
      [12, 64, 4.2, { gainMult: 0.78 }]
    ),
    // Bars 4-7: Flowing quarter-note variation
    bar(
      [0, 50, 7.0, { extraMidi: [62, 74] }],
      [4, 78, 4.4, { gainMult: 0.9 }],
      [8, 45, 7.0, { extraMidi: [61, 81] }],
      [12, 79, 4.4, { gainMult: 0.9 }]
    ),
    bar(
      [0, 47, 7.0, { extraMidi: [59, 78] }],
      [4, 74, 4.4, { gainMult: 0.9 }],
      [8, 42, 7.0, { extraMidi: [57, 78] }],
      [12, 76, 4.4, { gainMult: 0.9 }]
    ),
    bar(
      [0, 43, 7.0, { extraMidi: [59, 74] }],
      [4, 71, 4.4, { gainMult: 0.9 }],
      [8, 50, 7.0, { extraMidi: [62, 74] }],
      [12, 81, 4.4, { gainMult: 0.9 }]
    ),
    bar(
      [0, 43, 7.0, { extraMidi: [59, 79] }],
      [4, 83, 4.4, { gainMult: 0.92 }],
      [8, 45, 7.0, { extraMidi: [61, 81] }],
      [12, 79, 4.4, { gainMult: 0.9 }]
    ),
    // Bars 8-11: Iconic Baroque 8th-note passage
    bar(
      [0, 50, 6.5, { extraMidi: [78] }],
      [2, 74, 2.8, { gainMult: 0.86 }],
      [4, 76, 2.8, { gainMult: 0.88 }],
      [6, 78, 2.8, { gainMult: 0.9 }],
      [8, 45, 6.5, { extraMidi: [76] }],
      [10, 73, 2.8, { gainMult: 0.86 }],
      [12, 74, 2.8, { gainMult: 0.88 }],
      [14, 76, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 47, 6.5, { extraMidi: [74] }],
      [2, 71, 2.8, { gainMult: 0.86 }],
      [4, 73, 2.8, { gainMult: 0.88 }],
      [6, 74, 2.8, { gainMult: 0.9 }],
      [8, 42, 6.5, { extraMidi: [73] }],
      [10, 69, 2.8, { gainMult: 0.86 }],
      [12, 71, 2.8, { gainMult: 0.88 }],
      [14, 73, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 43, 6.5, { extraMidi: [71] }],
      [2, 67, 2.8, { gainMult: 0.86 }],
      [4, 69, 2.8, { gainMult: 0.88 }],
      [6, 71, 2.8, { gainMult: 0.9 }],
      [8, 50, 6.5, { extraMidi: [69] }],
      [10, 66, 2.8, { gainMult: 0.86 }],
      [12, 67, 2.8, { gainMult: 0.88 }],
      [14, 69, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 43, 6.5, { extraMidi: [71] }],
      [2, 67, 2.8, { gainMult: 0.86 }],
      [4, 71, 2.8, { gainMult: 0.88 }],
      [6, 74, 2.8, { gainMult: 0.9 }],
      [8, 45, 6.5, { extraMidi: [73] }],
      [10, 76, 2.8, { gainMult: 0.88 }],
      [12, 73, 2.8, { gainMult: 0.88 }],
      [14, 76, 2.8, { gainMult: 0.9 }]
    ),
    // Bars 12-15: Radiant return of iconic melody with continuo drive
    bar(
      [0, 50, 7.2, { extraMidi: [62, 78] }],
      [4, 69, 3.6, { gainMult: 0.82 }],
      [8, 45, 7.2, { extraMidi: [61, 76] }],
      [12, 69, 3.6, { gainMult: 0.82 }]
    ),
    bar(
      [0, 47, 7.2, { extraMidi: [59, 74] }],
      [4, 66, 3.6, { gainMult: 0.82 }],
      [8, 42, 7.2, { extraMidi: [57, 73] }],
      [12, 66, 3.6, { gainMult: 0.82 }]
    ),
    bar(
      [0, 43, 7.2, { extraMidi: [59, 71] }],
      [4, 67, 3.6, { gainMult: 0.82 }],
      [8, 50, 7.2, { extraMidi: [62, 69] }],
      [12, 66, 3.6, { gainMult: 0.82 }]
    ),
    bar(
      [0, 43, 7.2, { extraMidi: [59, 71] }],
      [4, 67, 3.6, { gainMult: 0.84 }],
      [8, 45, 7.2, { extraMidi: [61, 73] }],
      [12, 64, 4.2, { gainMult: 0.86, extraMidi: [74] }]
    ),
  ],
  voices: {
    // Steadfast Pachelbel ground bass: D-A | Bm-F#m | G-D | G-A repeated 4 times!
    cello: Array.from({ length: 16 }, (_, i) => {
      const m = i % 4;
      if (m === 0) return bar([0, 50, 7.5], [8, 45, 7.5]); // D3 - A2
      if (m === 1) return bar([0, 47, 7.5], [8, 42, 7.5]); // B2 - F#2
      if (m === 2) return bar([0, 43, 7.5], [8, 50, 7.5]); // G2 - D3
      return bar([0, 43, 7.5], [8, 45, 7.5]); // G2 - A2
    }),
    violin: [
      // Bars 0-3: Iconic F#5-E5-D5-C#5-B4-A4-B4-C#5
      bar([0, 78, 7.2], [8, 76, 7.2]),
      bar([0, 74, 7.2], [8, 73, 7.2]),
      bar([0, 71, 7.2], [8, 69, 7.2]),
      bar([0, 71, 7.2], [8, 73, 7.2]),
      // Bars 4-7: Flowing quarters
      bar([0, 74, 3.8], [4, 78, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      bar([0, 78, 3.8], [4, 74, 3.8], [8, 78, 3.8], [12, 76, 3.8]),
      bar([0, 74, 3.8], [4, 71, 3.8], [8, 74, 3.8], [12, 81, 3.8]),
      bar([0, 79, 3.8], [4, 83, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      // Bars 8-11: Flowing 8ths
      bar([0, 78, 2.2], [2, 74, 2.2], [4, 76, 2.2], [6, 78, 2.2], [8, 76, 2.2], [10, 73, 2.2], [12, 74, 2.2], [14, 76, 2.2]),
      bar([0, 74, 2.2], [2, 71, 2.2], [4, 73, 2.2], [6, 74, 2.2], [8, 73, 2.2], [10, 69, 2.2], [12, 71, 2.2], [14, 73, 2.2]),
      bar([0, 71, 2.2], [2, 67, 2.2], [4, 69, 2.2], [6, 71, 2.2], [8, 69, 2.2], [10, 66, 2.2], [12, 67, 2.2], [14, 69, 2.2]),
      bar([0, 71, 2.2], [2, 67, 2.2], [4, 71, 2.2], [6, 74, 2.2], [8, 73, 2.2], [10, 76, 2.2], [12, 73, 2.2], [14, 76, 2.2]),
      // Bars 12-15: Triumphant upper canon statement
      bar([0, 78, 5.2], [4, 81, 3.2], [8, 76, 5.2], [12, 79, 3.2]),
      bar([0, 74, 5.2], [4, 78, 3.2], [8, 73, 5.2], [12, 76, 3.2]),
      bar([0, 71, 5.2], [4, 74, 3.2], [8, 69, 5.2], [12, 74, 3.2]),
      bar([0, 71, 5.2], [4, 74, 3.2], [8, 73, 5.5], [12, 76, 4.2]),
    ],
    flute: [
      // True canon: Flute enters 1 bar after Violin, echoing the theme a voice above/below!
      REST,
      bar([0, 78, 7.0], [8, 76, 7.0]),
      bar([0, 74, 7.0], [8, 73, 7.0]),
      bar([0, 71, 7.0], [8, 69, 7.0]),
      bar([0, 71, 7.0], [8, 73, 7.0]),
      bar([0, 74, 3.8], [4, 78, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      bar([0, 78, 3.8], [4, 74, 3.8], [8, 78, 3.8], [12, 76, 3.8]),
      bar([0, 74, 3.8], [4, 71, 3.8], [8, 74, 3.8], [12, 81, 3.8]),
      bar([0, 79, 3.8], [4, 83, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      bar([0, 78, 3.6], [6, 81, 3.6], [12, 76, 3.6]),
      bar([0, 74, 3.6], [6, 78, 3.6], [12, 73, 3.6]),
      bar([0, 71, 3.6], [6, 74, 3.6], [12, 76, 3.6]),
      bar([0, 81, 5.2], [8, 79, 5.2]),
      bar([0, 78, 5.2], [8, 76, 5.2]),
      bar([0, 74, 5.2], [8, 78, 5.2]),
      bar([0, 79, 5.2], [8, 76, 6.2]),
    ],
    horn: [
      REST, REST, REST, REST,
      bar([0, 50, 7.2], [8, 57, 7.2]),
      bar([0, 54, 7.2], [8, 54, 7.2]),
      bar([0, 55, 7.2], [8, 57, 7.2]),
      bar([0, 55, 7.2], [8, 57, 7.2]),
      REST, REST,
      bar([0, 55, 7.2], [8, 50, 7.2]),
      bar([0, 55, 7.2], [8, 57, 7.2]),
      bar([0, 50, 7.2, { gainMult: 1.04 }], [8, 57, 7.2]),
      bar([0, 59, 7.2], [8, 54, 7.2]),
      bar([0, 55, 7.2], [8, 57, 7.2]),
      bar([0, 55, 7.2], [8, 57, 8.2, { extraMidi: [61] }]),
    ],
    harp: Array.from({ length: 16 }, (_, i) => {
      const m = i % 4;
      if (m === 0) return bar([2, 66, 3.4], [6, 74, 3.4], [10, 64, 3.4], [14, 73, 3.4]);
      if (m === 1) return bar([2, 62, 3.4], [6, 71, 3.4], [10, 66, 3.4], [14, 73, 3.4]);
      if (m === 2) return bar([2, 67, 3.4], [6, 71, 3.4], [10, 66, 3.4], [14, 74, 3.4]);
      return bar([2, 67, 3.4], [6, 71, 3.4], [10, 64, 3.4], [14, 76, 3.4]);
    }),
  },
};

// -----------------------------------------------------------------------------
// 5. Swan Lake Waltz — P.I. Tchaikovsky
// Key: A minor (A3 = 57), 12 steps/bar (3/4 Concert Waltz)
// Sweeping Russian romantic waltz in A minor with soaring major-key lift!
// -----------------------------------------------------------------------------
const VALSE_TRISTE: PieceScore = {
  id: 'valse_triste',
  stepsPerBar: 12,
  tonicMidi: 57, // A3
  scaleSemitones: MINOR_SCALE,
  sections: ['I · Waltz Theme', 'II · Lyrical Sweep', 'III · Radiant Lift', 'IV · Grand Finale'],
  chordRoots: [0, 0, 3, 4, 0, 5, 3, 4, 2, 6, 2, 4, 0, 3, 4, 0],
  phraseGain: [
    0.92, 0.95, 0.99, 0.94,
    0.96, 1.01, 1.03, 0.98,
    0.94, 0.98, 1.01, 0.96,
    1.04, 1.07, 1.05, 0.95,
  ],
  metronome: Array.from({ length: 16 }, () => METRO_3_4),
  piano: [
    // Bars 0-3: Am | Am | Dm | E7
    waltzPianoBar(45, [57, 60, 64], { 0: 76, 8: 69 }), // E5 -> A4
    waltzPianoBar(45, [57, 60, 64], { 0: 71, 4: 72, 8: 74 }), // B4 - C5 - D5
    waltzPianoBar(50, [57, 62, 65], { 0: 76, 8: 77 }), // E5 -> F5
    waltzPianoBar(40, [56, 59, 64], { 0: 76, 4: 74, 8: 71 }), // E5 - D5 - B4
    // Bars 4-7: Am | F | Dm | E7
    waltzPianoBar(45, [57, 60, 64], { 0: 72, 8: 69 }), // C5 -> A4
    waltzPianoBar(41, [57, 60, 65], { 0: 72, 4: 77, 8: 76 }), // C5 - F5 - E5
    waltzPianoBar(50, [57, 62, 65], { 0: 74, 4: 72, 8: 71 }), // D5 - C5 - B4
    waltzPianoBar(40, [56, 59, 62], { 0: 76 }), // E5 dramatic swell
    // Bars 8-11: C | G7 | C | E7 (luminous relative major)
    waltzPianoBar(48, [60, 64, 67], { 0: 79, 8: 76 }), // G5 -> E5
    waltzPianoBar(43, [59, 62, 65], { 0: 77, 4: 74, 8: 71 }), // F5 - D5 - B4
    waltzPianoBar(48, [60, 64, 67], { 0: 76, 8: 72 }), // E5 -> C5
    waltzPianoBar(40, [56, 59, 64], { 0: 71, 4: 74, 8: 76 }), // B4 - D5 - E5
    // Bars 12-15: Am | Dm | E7 | Am (soaring climax)
    waltzPianoBar(45, [57, 60, 64], { 0: 81, 8: 76 }), // A5 -> E5
    waltzPianoBar(50, [57, 62, 65], { 0: 77, 4: 76, 8: 74 }), // F5 - E5 - D5
    waltzPianoBar(40, [56, 59, 64], { 0: 72, 4: 71, 8: 68 }), // C5 - B4 - G#4
    bar([0, 45, 11.0, { extraMidi: [57, 60, 64, 69], gainMult: 1.02 }]), // Am resolution
  ],
  voices: {
    cello: [
      bar([0, 45, 5.6], [8, 52, 3.8]),
      bar([0, 45, 5.6], [8, 52, 3.8]),
      bar([0, 50, 5.6], [8, 45, 3.8]),
      bar([0, 40, 5.6], [8, 47, 3.8]),
      bar([0, 45, 5.6], [8, 52, 3.8]),
      bar([0, 41, 5.6], [8, 48, 3.8]),
      bar([0, 50, 5.6], [8, 45, 3.8]),
      bar([0, 40, 9.5]),
      bar([0, 48, 5.6], [8, 43, 3.8]),
      bar([0, 43, 5.6], [8, 47, 3.8]),
      bar([0, 48, 5.6], [8, 55, 3.8]),
      bar([0, 40, 9.2]),
      bar([0, 45, 5.8], [8, 52, 3.8]),
      bar([0, 50, 5.8], [8, 45, 3.8]),
      bar([0, 40, 5.8], [8, 47, 3.8]),
      bar([0, 45, 11.5, { extraMidi: [52], gainMult: 1.04 }]),
    ],
    violin: [
      bar([0, 76, 7.6], [8, 69, 3.8]),
      bar([0, 71, 3.8], [4, 72, 3.8], [8, 74, 3.8]),
      bar([0, 76, 7.6], [8, 77, 3.8]),
      bar([0, 76, 3.8], [4, 74, 3.8], [8, 71, 3.8]),
      bar([0, 72, 7.6], [8, 69, 3.8]),
      bar([0, 72, 3.8], [4, 77, 3.8], [8, 76, 3.8]),
      bar([0, 74, 3.8], [4, 72, 3.8], [8, 71, 3.8]),
      bar([0, 76, 10.5, { gainMult: 1.04 }]),
      bar([0, 79, 7.6], [8, 76, 3.8]),
      bar([0, 77, 3.8], [4, 74, 3.8], [8, 71, 3.8]),
      bar([0, 76, 7.6], [8, 72, 3.8]),
      bar([0, 71, 3.8], [4, 74, 3.8], [8, 76, 3.8]),
      bar([0, 81, 7.8, { gainMult: 1.08 }], [8, 76, 3.8]),
      bar([0, 77, 3.8], [4, 76, 3.8], [8, 74, 3.8]),
      bar([0, 72, 3.8], [4, 71, 3.8], [8, 68, 3.8]),
      bar([0, 69, 11.2, { gainMult: 1.02 }]),
    ],
    flute: [
      bar([4, 81, 4.4], [8, 76, 4.0]),
      bar([4, 76, 4.4], [8, 79, 4.0]),
      bar([4, 81, 4.4], [8, 77, 4.0]),
      bar([4, 76, 4.4], [8, 74, 4.0]),
      bar([4, 76, 4.4], [8, 72, 4.0]),
      bar([4, 81, 4.4], [8, 79, 4.0]),
      bar([4, 77, 4.4], [8, 74, 4.0]),
      bar([0, 80, 9.2]),
      bar([0, 84, 6.2], [8, 79, 4.0]),
      bar([4, 77, 4.4], [8, 74, 4.0]),
      bar([0, 84, 6.2], [8, 76, 4.0]),
      bar([4, 76, 4.4], [8, 80, 4.4]),
      bar([0, 88, 6.5, { gainMult: 1.04 }], [8, 81, 4.2]),
      bar([4, 81, 4.4], [8, 77, 4.2]),
      bar([4, 76, 4.4], [8, 80, 4.4]),
      bar([0, 81, 10.5, { gainMult: 1.0 }]),
    ],
    horn: [
      bar([0, 57, 6.5]),
      bar([0, 57, 6.5]),
      bar([0, 53, 6.5]),
      bar([0, 52, 6.5]),
      bar([0, 57, 6.5]),
      bar([0, 53, 6.5]),
      bar([0, 50, 6.5]),
      bar([0, 52, 9.5, { gainMult: 1.02 }]),
      bar([0, 48, 6.5]),
      bar([0, 55, 6.5]),
      bar([0, 48, 6.5]),
      bar([0, 52, 8.5]),
      bar([0, 57, 7.5, { gainMult: 1.06, extraMidi: [64] }]),
      bar([0, 50, 7.5, { gainMult: 1.04 }]),
      bar([0, 52, 7.5, { gainMult: 1.06 }]),
      bar([0, 57, 11.2, { gainMult: 1.02, extraMidi: [64] }]),
    ],
    harp: [
      bar([0, 64, 3.8], [4, 69, 3.6], [8, 72, 3.6]),
      bar([0, 64, 3.8], [4, 69, 3.6], [8, 76, 3.6]),
      bar([0, 65, 3.8], [4, 69, 3.6], [8, 74, 3.6]),
      bar([0, 64, 3.8], [4, 68, 3.6], [8, 71, 3.6]),
      bar([0, 64, 3.8], [4, 69, 3.6], [8, 72, 3.6]),
      bar([0, 65, 3.8], [4, 69, 3.6], [8, 72, 3.6]),
      bar([0, 62, 3.8], [4, 65, 3.6], [8, 69, 3.6]),
      bar([0, 64, 4.2], [4, 68, 4.2], [8, 71, 4.2]),
      bar([0, 67, 3.8], [4, 72, 3.6], [8, 76, 3.6]),
      bar([0, 67, 3.8], [4, 71, 3.6], [8, 74, 3.6]),
      bar([0, 67, 3.8], [4, 72, 3.6], [8, 76, 3.6]),
      bar([0, 68, 3.8], [4, 71, 3.6], [8, 76, 3.6]),
      bar([0, 69, 3.8], [4, 72, 3.6], [8, 76, 3.8]),
      bar([0, 69, 3.8], [4, 74, 3.6], [8, 77, 3.8]),
      bar([0, 68, 3.8], [4, 71, 3.6], [8, 76, 3.8]),
      bar([0, 69, 6.2], [4, 72, 6.5], [8, 76, 7.2]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 6. Moonlight Sonata, Mvt. I — L. van Beethoven (Op. 27 No. 2)
// Key: C# minor (C#4 = 61), 12 steps/bar (12/8 Adagio — rolling triplets!)
// Authentic G#3–C#4–E4 triplets + haunting dotted G#4 melody!
// -----------------------------------------------------------------------------
const GLASSWORKS_PULSE: PieceScore = {
  id: 'glassworks_pulse',
  stepsPerBar: 12,
  tonicMidi: 61, // C#4
  scaleSemitones: MINOR_SCALE,
  sections: ['I · Triplet Shadow', 'II · Dotted Lament', 'III · E Major Glow', 'IV · Nocturnal Return'],
  chordRoots: [0, 6, 5, 4, 0, 4, 0, 5, 4, 2, 6, 2, 3, 4, 4, 0],
  phraseGain: [
    0.85, 0.87, 0.9, 0.88,
    0.94, 0.96, 0.98, 0.96,
    0.92, 0.98, 1.02, 0.96,
    0.94, 0.98, 0.96, 0.86,
  ],
  metronome: [
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
  ],
  piano: [
    // Bars 0-3: Authentic opening 4-bar triplet introduction
    moonlightPianoBar(37, [56, 61, 64]), // C#m: G#3-C#4-E4
    moonlightPianoBar(35, [56, 61, 64]), // C#m/B: G#3-C#4-E4
    moonlightPianoBar(45, [57, 61, 64], 42, [57, 62, 66]), // A -> D/F#
    moonlightPianoBar(44, [56, 60, 66], 44, [56, 61, 64]), // G#7 -> C#m/G#
    // Bars 4-7: Iconic dotted G#4 melody enters!
    moonlightPianoBar(37, [56, 61, 64], undefined, undefined, { 9: 68, 11: 68 }),
    moonlightPianoBar(37, [56, 63, 66], undefined, undefined, { 0: 68, 9: 68, 11: 68 }),
    moonlightPianoBar(37, [56, 61, 64], undefined, undefined, { 0: 68, 6: 69 }),
    moonlightPianoBar(42, [57, 62, 66], undefined, undefined, { 0: 69, 9: 69, 11: 69 }),
    // Bars 8-11: Modulation to luminous E major
    moonlightPianoBar(44, [56, 59, 66], undefined, undefined, { 0: 68, 6: 66, 9: 64, 11: 68 }),
    moonlightPianoBar(40, [59, 64, 68], undefined, undefined, { 0: 71, 9: 71, 11: 71 }),
    moonlightPianoBar(40, [59, 63, 69], undefined, undefined, { 0: 71, 6: 72, 9: 71, 11: 69 }),
    moonlightPianoBar(40, [59, 64, 68], 49, [56, 61, 64], { 0: 68, 6: 66, 9: 64 }),
    // Bars 12-15: F#m7 -> G#7 -> C#m nocturnal cadence
    moonlightPianoBar(42, [57, 61, 66], undefined, undefined, { 0: 66, 6: 69, 9: 68, 11: 66 }),
    moonlightPianoBar(44, [56, 61, 64], 44, [56, 60, 63], { 0: 64, 6: 63, 9: 68, 11: 68 }),
    moonlightPianoBar(44, [56, 61, 64], 44, [56, 60, 63], { 0: 64, 6: 63 }),
    moonlightPianoBar(37, [56, 61, 64], undefined, undefined, { 0: 61 }),
  ],
  voices: {
    cello: [
      bar([0, 37, 11.5]), // C#2
      bar([0, 47, 11.5]), // B2
      bar([0, 45, 6.2], [6, 42, 6.2]), // A2 - F#2
      bar([0, 44, 11.5]), // G#2
      bar([0, 37, 11.5]), // C#2
      bar([0, 37, 11.5]), // C#2
      bar([0, 37, 11.5]), // C#2
      bar([0, 42, 11.5]), // F#2
      bar([0, 44, 11.5]), // G#2
      bar([0, 40, 11.5]), // E2
      bar([0, 40, 11.5]), // E2
      bar([0, 40, 6.2], [6, 49, 6.2]), // E2 - C#3
      bar([0, 42, 11.5]), // F#2
      bar([0, 44, 11.5]), // G#2
      bar([0, 44, 11.5]), // G#2
      bar([0, 37, 12.5, { extraMidi: [49] }]), // C#2 + C#3
    ],
    violin: [
      // Quiet brooding presence in bars 0-3, iconic dotted lament enters bar 4!
      REST,
      REST,
      bar([0, 64, 6.0, { gainMult: 0.72 }], [6, 66, 6.0, { gainMult: 0.72 }]),
      bar([0, 66, 6.0, { gainMult: 0.72 }], [6, 64, 6.0, { gainMult: 0.7 }]),
      bar([9, 68, 2.4], [11, 68, 2.0]), // Dotted G#4 - G#4
      bar([0, 68, 8.2], [9, 68, 2.4], [11, 68, 2.0]),
      bar([0, 68, 5.8], [6, 69, 5.8]), // G#4 - A4
      bar([0, 69, 8.2], [9, 69, 2.4], [11, 69, 2.0]),
      bar([0, 68, 5.8], [6, 66, 3.2], [9, 64, 2.4], [11, 68, 2.0]),
      bar([0, 71, 8.2], [9, 71, 2.4], [11, 71, 2.0]), // E major glow: B4
      bar([0, 71, 5.8], [6, 72, 3.2], [9, 71, 2.4], [11, 69, 2.0]),
      bar([0, 68, 5.8], [6, 66, 3.2], [9, 64, 3.6]),
      bar([0, 66, 5.8], [6, 69, 3.2], [9, 68, 2.4], [11, 66, 2.0]),
      bar([0, 64, 5.8], [6, 63, 3.2], [9, 68, 2.4], [11, 68, 2.0]),
      bar([0, 64, 5.8], [6, 63, 6.0]),
      bar([0, 61, 11.8, { gainMult: 0.9 }]),
    ],
    flute: [
      REST, REST, REST, REST,
      bar([0, 76, 6.5, { gainMult: 0.78 }]),
      bar([0, 75, 6.5, { gainMult: 0.78 }]),
      bar([0, 76, 6.5, { gainMult: 0.8 }], [6, 73, 5.5]),
      bar([0, 74, 6.8, { gainMult: 0.82 }]),
      bar([0, 75, 6.5, { gainMult: 0.84 }]),
      bar([0, 80, 6.5, { gainMult: 0.9 }], [6, 76, 5.8]),
      bar([0, 81, 6.5, { gainMult: 0.92 }], [6, 79, 5.8]),
      bar([0, 80, 6.5, { gainMult: 0.88 }], [6, 76, 5.8]),
      bar([0, 78, 6.5, { gainMult: 0.86 }]),
      bar([0, 76, 6.5, { gainMult: 0.84 }], [6, 75, 5.8]),
      bar([0, 76, 6.5, { gainMult: 0.82 }], [6, 75, 5.8]),
      bar([0, 73, 11.0, { gainMult: 0.8 }]),
    ],
    horn: [
      bar([0, 49, 10.5, { gainMult: 0.76 }]),
      bar([0, 47, 10.5, { gainMult: 0.76 }]),
      bar([0, 45, 6.0, { gainMult: 0.78 }], [6, 50, 6.0, { gainMult: 0.78 }]),
      bar([0, 44, 10.5, { gainMult: 0.78 }]),
      bar([0, 49, 10.5, { gainMult: 0.82 }]),
      bar([0, 49, 10.5, { gainMult: 0.82 }]),
      bar([0, 49, 10.5, { gainMult: 0.84 }]),
      bar([0, 50, 10.5, { gainMult: 0.84 }]),
      REST,
      bar([0, 52, 10.5, { gainMult: 0.86 }]),
      bar([0, 51, 10.5, { gainMult: 0.86 }]),
      bar([0, 52, 10.5, { gainMult: 0.84 }]),
      bar([0, 54, 10.5, { gainMult: 0.86 }]),
      bar([0, 56, 10.5, { gainMult: 0.88 }]),
      bar([0, 56, 10.5, { gainMult: 0.86 }]),
      bar([0, 49, 12.0, { gainMult: 0.86, extraMidi: [56] }]),
    ],
    harp: [
      bar([2, 64, 3.8], [5, 64, 3.8], [8, 64, 3.8], [11, 64, 3.8]),
      bar([2, 64, 3.8], [5, 64, 3.8], [8, 64, 3.8], [11, 64, 3.8]),
      bar([2, 64, 3.8], [5, 64, 3.8], [8, 66, 3.8], [11, 66, 3.8]),
      bar([2, 66, 3.8], [5, 66, 3.8], [8, 64, 3.8], [11, 63, 3.8]),
      bar([2, 64, 3.8], [8, 68, 4.2]),
      bar([2, 66, 3.8], [8, 68, 4.2]),
      bar([2, 64, 3.8], [8, 69, 4.2]),
      bar([2, 66, 3.8], [8, 69, 4.2]),
      bar([2, 66, 3.8], [8, 68, 4.2]),
      bar([2, 68, 3.8], [5, 71, 3.8], [8, 76, 4.2]),
      bar([2, 69, 3.8], [5, 71, 3.8], [8, 75, 4.2]),
      bar([2, 68, 3.8], [8, 73, 4.2]),
      bar([2, 66, 3.8], [8, 73, 4.2]),
      bar([2, 64, 3.8], [8, 72, 4.2]),
      bar([2, 64, 3.8], [8, 68, 4.2]),
      bar([0, 64, 6.2], [4, 68, 6.8], [8, 73, 7.6]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 7. Morning Mood — Edvard Grieg (Peer Gynt Suite No. 1)
// Key: E major (E4 = 64), 12 steps/bar (6/8 Pastoral — eighth notes on 0,2,4,6,8,10)
// Iconic sunrise pentatonic motif B5–G#5–F#5–E5–F#5–G#5!
// -----------------------------------------------------------------------------
const PASTORAL_HORIZON: PieceScore = {
  id: 'pastoral_horizon',
  stepsPerBar: 12,
  tonicMidi: 64, // E4
  scaleSemitones: MAJOR_SCALE,
  sections: ['I · First Light', 'II · Pastoral Echo', 'III · Golden Ascent', 'IV · Sunlit Horizon'],
  chordRoots: [0, 0, 5, 4, 0, 0, 2, 4, 2, 3, 1, 4, 0, 3, 4, 0],
  phraseGain: [
    0.88, 0.91, 0.95, 0.92,
    0.9, 0.93, 0.96, 0.94,
    0.96, 1.0, 1.04, 1.01,
    1.03, 1.06, 1.04, 0.96,
  ],
  metronome: Array.from({ length: 16 }, () => METRO_6_8),
  piano: [
    // Bars 0-3: Luminous E major sunrise motif B5-G#5-F#5-E5-F#5-G#5
    bar(
      [0, 52, 6.5, { extraMidi: [59, 83] }],
      [2, 80, 2.8, { gainMult: 0.88 }],
      [4, 78, 2.8, { gainMult: 0.86 }],
      [6, 52, 6.0, { extraMidi: [64, 76], gainMult: 0.9 }],
      [8, 78, 2.8, { gainMult: 0.86 }],
      [10, 80, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 52, 6.5, { extraMidi: [59, 83] }],
      [2, 80, 2.8, { gainMult: 0.88 }],
      [4, 78, 2.8, { gainMult: 0.86 }],
      [6, 52, 6.0, { extraMidi: [64, 76], gainMult: 0.9 }],
      [8, 78, 2.8, { gainMult: 0.86 }],
      [10, 80, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 52, 6.5, { extraMidi: [59, 83] }],
      [2, 80, 2.8, { gainMult: 0.88 }],
      [4, 83, 2.8, { gainMult: 0.92 }],
      [6, 49, 6.2, { extraMidi: [56, 85], gainMult: 0.94 }],
      [8, 80, 2.8, { gainMult: 0.88 }],
      [10, 85, 2.8, { gainMult: 0.92 }]
    ),
    bar(
      [0, 47, 6.5, { extraMidi: [54, 83] }],
      [2, 80, 2.8, { gainMult: 0.88 }],
      [4, 78, 2.8, { gainMult: 0.86 }],
      [6, 52, 7.2, { extraMidi: [59, 76], gainMult: 0.9 }]
    ),
    // Bars 4-7: Warm lower-octave oboe answer B4-G#4-F#4-E4-F#4-G#4
    bar(
      [0, 52, 6.5, { extraMidi: [59, 71] }],
      [2, 68, 2.8, { gainMult: 0.86 }],
      [4, 66, 2.8, { gainMult: 0.84 }],
      [6, 52, 6.0, { extraMidi: [59, 64], gainMult: 0.88 }],
      [8, 66, 2.8, { gainMult: 0.84 }],
      [10, 68, 2.8, { gainMult: 0.88 }]
    ),
    bar(
      [0, 52, 6.5, { extraMidi: [59, 71] }],
      [2, 68, 2.8, { gainMult: 0.86 }],
      [4, 66, 2.8, { gainMult: 0.84 }],
      [6, 52, 6.0, { extraMidi: [59, 64], gainMult: 0.88 }],
      [8, 66, 2.8, { gainMult: 0.84 }],
      [10, 68, 2.8, { gainMult: 0.88 }]
    ),
    bar(
      [0, 44, 6.5, { extraMidi: [56, 71] }],
      [2, 68, 2.8, { gainMult: 0.86 }],
      [4, 71, 2.8, { gainMult: 0.9 }],
      [6, 47, 6.2, { extraMidi: [54, 73], gainMult: 0.9 }],
      [8, 68, 2.8, { gainMult: 0.86 }],
      [10, 73, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 47, 6.5, { extraMidi: [54, 71] }],
      [2, 68, 2.8, { gainMult: 0.86 }],
      [4, 66, 2.8, { gainMult: 0.84 }],
      [6, 47, 7.0, { extraMidi: [54, 66], gainMult: 0.88 }]
    ),
    // Bars 8-11: Golden rising sunrise modulation
    bar(
      [0, 44, 6.5, { extraMidi: [56, 75] }],
      [2, 71, 2.8, { gainMult: 0.88 }],
      [4, 69, 2.8, { gainMult: 0.86 }],
      [6, 47, 6.2, { extraMidi: [56, 68], gainMult: 0.9 }],
      [8, 69, 2.8, { gainMult: 0.88 }],
      [10, 71, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 45, 6.5, { extraMidi: [57, 76] }],
      [2, 73, 2.8, { gainMult: 0.9 }],
      [4, 71, 2.8, { gainMult: 0.88 }],
      [6, 45, 6.2, { extraMidi: [57, 69], gainMult: 0.92 }],
      [8, 71, 2.8, { gainMult: 0.9 }],
      [10, 73, 2.8, { gainMult: 0.92 }]
    ),
    bar(
      [0, 42, 6.5, { extraMidi: [54, 78] }],
      [2, 75, 2.8, { gainMult: 0.92 }],
      [4, 73, 2.8, { gainMult: 0.9 }],
      [6, 47, 6.2, { extraMidi: [54, 71], gainMult: 0.94 }],
      [8, 73, 2.8, { gainMult: 0.92 }],
      [10, 75, 2.8, { gainMult: 0.94 }]
    ),
    bar(
      [0, 47, 6.5, { extraMidi: [54, 76] }],
      [2, 75, 2.8, { gainMult: 0.92 }],
      [4, 73, 2.8, { gainMult: 0.9 }],
      [6, 47, 7.0, { extraMidi: [59, 71], gainMult: 0.92 }]
    ),
    // Bars 12-15: Radiant orchestral sunrise return in E major
    bar(
      [0, 52, 6.5, { extraMidi: [59, 83] }],
      [2, 80, 2.8, { gainMult: 0.94 }],
      [4, 78, 2.8, { gainMult: 0.92 }],
      [6, 52, 6.2, { extraMidi: [64, 76], gainMult: 0.94 }],
      [8, 78, 2.8, { gainMult: 0.92 }],
      [10, 80, 2.8, { gainMult: 0.94 }]
    ),
    bar(
      [0, 52, 6.5, { extraMidi: [59, 83] }],
      [2, 80, 2.8, { gainMult: 0.94 }],
      [4, 83, 2.8, { gainMult: 0.96 }],
      [6, 45, 6.2, { extraMidi: [57, 85], gainMult: 0.98 }],
      [8, 83, 2.8, { gainMult: 0.94 }],
      [10, 81, 2.8, { gainMult: 0.94 }]
    ),
    bar(
      [0, 47, 6.5, { extraMidi: [59, 80] }],
      [2, 78, 2.8, { gainMult: 0.92 }],
      [4, 76, 2.8, { gainMult: 0.9 }],
      [6, 47, 6.2, { extraMidi: [54, 78], gainMult: 0.92 }],
      [8, 80, 2.8, { gainMult: 0.92 }],
      [10, 78, 2.8, { gainMult: 0.9 }]
    ),
    bar(
      [0, 40, 12.0, { extraMidi: [52, 59, 64, 76], gainMult: 1.0 }],
      [6, 71, 7.5, { extraMidi: [76, 80], gainMult: 0.84 }]
    ),
  ],
  voices: {
    cello: [
      bar([0, 40, 11.2, { extraMidi: [47] }]), // E2 + B2 open pastoral fifth
      bar([0, 40, 11.2]),
      bar([0, 40, 6.0], [6, 49, 6.0]), // E2 -> C#3
      bar([0, 47, 6.0], [6, 40, 6.5]), // B2 -> E2
      bar([0, 40, 11.2]),
      bar([0, 40, 11.2]),
      bar([0, 44, 6.0], [6, 47, 6.0]),
      bar([0, 47, 11.2]),
      bar([0, 44, 6.0], [6, 47, 6.0]),
      bar([0, 45, 11.2]),
      bar([0, 42, 6.0], [6, 47, 6.0]),
      bar([0, 47, 11.2]),
      bar([0, 40, 11.2, { extraMidi: [47] }]),
      bar([0, 40, 6.0], [6, 45, 6.0]),
      bar([0, 47, 11.2]),
      bar([0, 40, 12.2, { extraMidi: [47], gainMult: 1.04 }]),
    ],
    violin: [
      // Gentle warm harmonies in bars 0-3, takes the lead echo in bars 4-7, soars in bars 8-15
      bar([0, 68, 6.2, { gainMult: 0.8 }], [6, 64, 6.2, { gainMult: 0.8 }]),
      bar([0, 68, 6.2, { gainMult: 0.8 }], [6, 64, 6.2, { gainMult: 0.8 }]),
      bar([0, 68, 6.2, { gainMult: 0.85 }], [6, 73, 6.2, { gainMult: 0.85 }]),
      bar([0, 71, 6.2, { gainMult: 0.85 }], [6, 64, 6.2, { gainMult: 0.82 }]),
      bar([0, 71, 2.4], [2, 68, 2.4], [4, 66, 2.4], [6, 64, 2.4], [8, 66, 2.4], [10, 68, 2.4]),
      bar([0, 71, 2.4], [2, 68, 2.4], [4, 66, 2.4], [6, 64, 2.4], [8, 66, 2.4], [10, 68, 2.4]),
      bar([0, 71, 2.4], [2, 68, 2.4], [4, 71, 2.4], [6, 73, 2.4], [8, 68, 2.4], [10, 73, 2.4]),
      bar([0, 71, 2.4], [2, 68, 2.4], [4, 66, 2.4], [6, 66, 6.2]),
      bar([0, 75, 2.4], [2, 71, 2.4], [4, 69, 2.4], [6, 68, 2.4], [8, 69, 2.4], [10, 71, 2.4]),
      bar([0, 76, 2.4], [2, 73, 2.4], [4, 71, 2.4], [6, 69, 2.4], [8, 71, 2.4], [10, 73, 2.4]),
      bar([0, 78, 2.4], [2, 75, 2.4], [4, 73, 2.4], [6, 71, 2.4], [8, 73, 2.4], [10, 75, 2.4]),
      bar([0, 76, 2.4], [2, 75, 2.4], [4, 73, 2.4], [6, 71, 6.2]),
      bar([0, 83, 2.6, { gainMult: 1.04 }], [2, 80, 2.4], [4, 78, 2.4], [6, 76, 2.4], [8, 78, 2.4], [10, 80, 2.4]),
      bar([0, 83, 2.6], [2, 80, 2.4], [4, 83, 2.4], [6, 85, 2.6], [8, 83, 2.4], [10, 81, 2.4]),
      bar([0, 80, 2.4], [2, 78, 2.4], [4, 76, 2.4], [6, 78, 2.4], [8, 80, 2.4], [10, 78, 2.4]),
      bar([0, 76, 11.5, { gainMult: 1.0 }]),
    ],
    flute: [
      // Iconic Grieg flute sunrise solo!
      bar([0, 83, 2.5, { gainMult: 1.05 }], [2, 80, 2.4], [4, 78, 2.4], [6, 76, 2.5], [8, 78, 2.4], [10, 80, 2.4]),
      bar([0, 83, 2.5, { gainMult: 1.05 }], [2, 80, 2.4], [4, 78, 2.4], [6, 76, 2.5], [8, 78, 2.4], [10, 80, 2.4]),
      bar([0, 83, 2.5], [2, 80, 2.4], [4, 83, 2.4], [6, 85, 2.5], [8, 80, 2.4], [10, 85, 2.5]),
      bar([0, 83, 2.5], [2, 80, 2.4], [4, 78, 2.4], [6, 76, 6.4]),
      REST,
      REST,
      bar([6, 85, 5.2, { gainMult: 0.85 }]),
      bar([0, 83, 5.5, { gainMult: 0.85 }]),
      bar([0, 83, 5.5, { gainMult: 0.9 }], [6, 80, 5.5]),
      bar([0, 85, 5.5, { gainMult: 0.94 }], [6, 81, 5.5]),
      bar([0, 87, 5.5, { gainMult: 0.96 }], [6, 83, 5.5]),
      bar([0, 83, 8.8, { gainMult: 0.94 }]),
      bar([0, 83, 2.5, { gainMult: 1.06 }], [2, 80, 2.4], [4, 78, 2.4], [6, 76, 2.5], [8, 78, 2.4], [10, 80, 2.4]),
      bar([0, 83, 2.5], [2, 80, 2.4], [4, 83, 2.4], [6, 85, 2.6], [8, 83, 2.4], [10, 81, 2.4]),
      bar([0, 80, 2.5], [2, 78, 2.4], [4, 76, 2.4], [6, 78, 2.5], [8, 80, 2.4], [10, 78, 2.4]),
      bar([0, 88, 11.2, { gainMult: 0.96 }]),
    ],
    horn: [
      REST, REST,
      bar([0, 52, 10.0, { gainMult: 0.78 }]),
      bar([0, 59, 6.0, { gainMult: 0.78 }], [6, 52, 6.2, { gainMult: 0.78 }]),
      bar([0, 52, 10.5, { gainMult: 0.82 }]),
      bar([0, 52, 10.5, { gainMult: 0.82 }]),
      bar([0, 56, 6.0, { gainMult: 0.84 }], [6, 59, 6.0, { gainMult: 0.84 }]),
      bar([0, 59, 10.5, { gainMult: 0.84 }]),
      bar([0, 56, 10.5, { gainMult: 0.88 }]),
      bar([0, 57, 10.5, { gainMult: 0.92 }]),
      bar([0, 54, 6.0, { gainMult: 0.94 }], [6, 59, 6.0, { gainMult: 0.94 }]),
      bar([0, 59, 10.5, { gainMult: 0.94 }]),
      bar([0, 52, 10.5, { gainMult: 1.0, extraMidi: [59] }]),
      bar([0, 52, 6.0, { gainMult: 1.0 }], [6, 57, 6.0, { gainMult: 1.0 }]),
      bar([0, 59, 10.5, { gainMult: 1.0 }]),
      bar([0, 52, 12.0, { gainMult: 1.02, extraMidi: [59] }]),
    ],
    harp: [
      bar([0, 64, 4.0], [4, 68, 4.0], [8, 71, 4.0]),
      bar([0, 64, 4.0], [4, 68, 4.0], [8, 71, 4.0]),
      bar([0, 68, 4.0], [4, 71, 4.0], [8, 73, 4.0]),
      bar([0, 71, 4.0], [4, 75, 4.0], [8, 76, 4.2]),
      bar([0, 64, 4.0], [4, 68, 4.0], [8, 71, 4.0]),
      bar([0, 64, 4.0], [4, 68, 4.0], [8, 71, 4.0]),
      bar([0, 68, 4.0], [4, 71, 4.0], [8, 75, 4.0]),
      bar([0, 66, 4.0], [4, 71, 4.0], [8, 75, 4.0]),
      bar([0, 68, 4.0], [4, 71, 4.0], [8, 75, 4.0]),
      bar([0, 69, 4.0], [4, 73, 4.0], [8, 76, 4.0]),
      bar([0, 69, 4.0], [4, 73, 4.0], [8, 78, 4.0]),
      bar([0, 71, 4.0], [4, 75, 4.0], [8, 78, 4.2]),
      bar([0, 68, 4.0], [4, 71, 4.0], [8, 76, 4.2]),
      bar([0, 68, 4.0], [4, 73, 4.0], [8, 76, 4.2]),
      bar([0, 71, 4.0], [4, 75, 4.0], [8, 78, 4.2]),
      bar([0, 68, 6.5], [4, 71, 7.0], [8, 76, 7.8]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 8. Clair de Lune — Claude Debussy (Suite bergamasque, Mvt. III)
// Key: Db major (Db4 = 61), 12 steps/bar (9/8 Impressionist rubato)
// Iconic descending paired thirds F5–Db5–C5–Db5–C5–Bb4 + moonlit arpeggios!
// -----------------------------------------------------------------------------
const MIDNIGHT_FANTASIA: PieceScore = {
  id: 'midnight_fantasia',
  stepsPerBar: 12,
  tonicMidi: 61, // Db4
  scaleSemitones: MAJOR_SCALE,
  sections: ['I · Descending Thirds', 'II · Velvet Cadence', 'III · Moonlit Arpeggio', 'IV · Shimmering Coda'],
  chordRoots: [0, 2, 1, 4, 3, 0, 4, 0, 0, 2, 3, 4, 0, 5, 1, 0],
  phraseGain: [
    0.84, 0.88, 0.9, 0.87,
    0.86, 0.84, 0.82, 0.88,
    0.94, 0.98, 1.02, 0.96,
    0.98, 0.94, 0.9, 0.84,
  ],
  metronome: [
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
  ],
  piano: [
    // Bars 0-3: Iconic Debussy descending paired thirds in Db major!
    bar(
      [4, 77, 6.2, { extraMidi: [73], gainMult: 0.9 }], // F5 + Db5 (enters gently on beat 2!)
      [8, 73, 6.0, { extraMidi: [70], gainMult: 0.86 }] // Db5 + Bb4
    ),
    bar(
      [0, 72, 5.8, { extraMidi: [68, 53], gainMult: 0.9 }], // C5 + Ab4 over F3
      [4, 73, 3.6, { extraMidi: [70], gainMult: 0.9 }], // Db5 + Bb4
      [6, 72, 3.2, { extraMidi: [68], gainMult: 0.86 }], // C5 + Ab4
      [8, 70, 5.8, { extraMidi: [66, 46], gainMult: 0.88 }] // Bb4 + Gb4
    ),
    bar(
      [0, 70, 5.8, { extraMidi: [66, 51], gainMult: 0.9 }], // Bb4 + Gb4 over Eb3
      [4, 72, 3.6, { extraMidi: [68], gainMult: 0.9 }], // C5 + Ab4
      [6, 70, 3.2, { extraMidi: [66], gainMult: 0.86 }], // Bb4 + Gb4
      [8, 68, 5.8, { extraMidi: [65], gainMult: 0.88 }] // Ab4 + F4
    ),
    bar(
      [0, 68, 5.8, { extraMidi: [65, 44], gainMult: 0.9 }], // Ab4 + F4 over Ab2
      [4, 70, 3.6, { extraMidi: [66], gainMult: 0.88 }], // Bb4 + Gb4
      [6, 68, 3.2, { extraMidi: [65], gainMult: 0.85 }], // Ab4 + F4
      [8, 66, 5.8, { extraMidi: [63], gainMult: 0.86 }] // Gb4 + Eb4
    ),
    // Bars 4-7: Continuing velvet descent to Db major stillness
    bar(
      [0, 66, 5.8, { extraMidi: [63, 42], gainMult: 0.88 }], // Gb4 + Eb4 over Gb2
      [4, 68, 3.6, { extraMidi: [65], gainMult: 0.88 }],
      [6, 66, 3.2, { extraMidi: [63], gainMult: 0.84 }],
      [8, 65, 5.8, { extraMidi: [61], gainMult: 0.86 }] // F4 + Db4
    ),
    bar(
      [0, 65, 5.8, { extraMidi: [61, 49], gainMult: 0.86 }], // F4 + Db4 over Db3
      [4, 66, 3.6, { extraMidi: [63], gainMult: 0.84 }],
      [6, 65, 3.2, { extraMidi: [61], gainMult: 0.82 }],
      [8, 63, 6.2, { extraMidi: [60], gainMult: 0.84 }] // Eb4 + C4
    ),
    bar(
      [0, 63, 8.8, { extraMidi: [56, 60], gainMult: 0.82 }], // Ab9sus4 stillness
      [8, 65, 5.8, { extraMidi: [61], gainMult: 0.84 }]
    ),
    bar(
      [0, 61, 8.5, { extraMidi: [49, 56], gainMult: 0.88 }],
      [4, 65, 6.0, { gainMult: 0.82 }],
      [8, 68, 6.5, { extraMidi: [61], gainMult: 0.86 }]
    ),
    // Bars 8-11: Un poco mosso — shimmering moonlit Db major arpeggios!
    bar(
      [0, 49, 6.5, { extraMidi: [77] }], // Db3 + F5
      [2, 56, 4.2, { gainMult: 0.78 }],
      [4, 60, 4.2, { gainMult: 0.8 }],
      [6, 65, 4.6, { extraMidi: [75], gainMult: 0.88 }], // Eb5
      [8, 68, 4.2, { gainMult: 0.82 }],
      [10, 73, 4.6, { gainMult: 0.88 }] // Db5
    ),
    bar(
      [0, 53, 6.5, { extraMidi: [72] }], // F3 + C5
      [2, 60, 4.2, { gainMult: 0.78 }],
      [4, 63, 4.6, { extraMidi: [73], gainMult: 0.88 }], // Db5
      [6, 68, 4.2, { gainMult: 0.82 }],
      [8, 72, 4.6, { extraMidi: [75], gainMult: 0.9 }], // Eb5
      [10, 68, 4.2, { gainMult: 0.82 }]
    ),
    bar(
      [0, 42, 6.5, { extraMidi: [77] }], // Gb2 + F5
      [2, 49, 4.2, { gainMult: 0.78 }],
      [4, 53, 4.6, { extraMidi: [75], gainMult: 0.9 }], // Eb5
      [6, 58, 4.2, { gainMult: 0.82 }],
      [8, 61, 4.6, { extraMidi: [73], gainMult: 0.9 }], // Db5
      [10, 65, 4.2, { gainMult: 0.84 }]
    ),
    bar(
      [0, 44, 6.5, { extraMidi: [72] }], // Ab2 + C5
      [2, 51, 4.2, { gainMult: 0.78 }],
      [4, 54, 4.6, { extraMidi: [70], gainMult: 0.88 }], // Bb4
      [6, 58, 4.2, { gainMult: 0.82 }],
      [8, 60, 4.6, { extraMidi: [68], gainMult: 0.88 }], // Ab4
      [10, 63, 4.2, { gainMult: 0.82 }]
    ),
    // Bars 12-15: Luminous high reprise -> Dbmaj9 shimmering coda
    bar(
      [0, 49, 7.5, { extraMidi: [56, 80], gainMult: 0.94 }], // Ab5
      [4, 77, 5.5, { extraMidi: [73], gainMult: 0.9 }], // F5 + Db5
      [8, 73, 5.5, { extraMidi: [68], gainMult: 0.88 }] // Db5 + Ab4
    ),
    bar(
      [0, 46, 7.5, { extraMidi: [53, 72], gainMult: 0.9 }], // Bbm9
      [4, 73, 3.8, { extraMidi: [70], gainMult: 0.88 }],
      [6, 72, 3.4, { extraMidi: [68], gainMult: 0.86 }],
      [8, 70, 5.5, { extraMidi: [66], gainMult: 0.86 }]
    ),
    bar(
      [0, 51, 7.2, { extraMidi: [58, 70], gainMult: 0.88 }], // Ebm9
      [4, 68, 5.5, { extraMidi: [65], gainMult: 0.86 }],
      [8, 44, 6.8, { extraMidi: [56, 66], gainMult: 0.84 }] // Ab13
    ),
    bar(
      [0, 37, 12.5, { extraMidi: [49, 61, 68, 73, 77], gainMult: 0.9 }], // Dbmaj9 shimmer
      [6, 73, 8.0, { extraMidi: [77, 80], gainMult: 0.72 }]
    ),
  ],
  voices: {
    cello: [
      bar([4, 49, 8.8, { gainMult: 0.82 }]), // Db3 enters gently
      bar([0, 41, 6.5], [8, 46, 5.5]), // F2 -> Bb2
      bar([0, 51, 10.5]), // Eb3
      bar([0, 44, 10.5]), // Ab2
      bar([0, 42, 10.5]), // Gb2
      bar([0, 49, 10.5]), // Db3
      bar([0, 44, 10.5, { gainMult: 0.8 }]), // Ab2
      bar([0, 49, 10.5, { gainMult: 0.84 }]), // Db3
      bar([0, 49, 10.8]), // Db3
      bar([0, 41, 10.8]), // F2
      bar([0, 42, 10.8]), // Gb2
      bar([0, 44, 10.8]), // Ab2
      bar([0, 49, 10.8]), // Db3
      bar([0, 46, 10.8]), // Bb2
      bar([0, 51, 6.5], [8, 44, 5.8]), // Eb3 -> Ab2
      bar([0, 37, 12.5, { extraMidi: [49], gainMult: 0.92 }]), // Db2 + Db3
    ],
    violin: [
      bar([4, 77, 5.2, { gainMult: 0.88 }], [8, 73, 5.2, { gainMult: 0.86 }]),
      bar([0, 72, 4.8], [4, 73, 3.0], [6, 72, 2.8], [8, 70, 5.0]),
      bar([0, 70, 4.8], [4, 72, 3.0], [6, 70, 2.8], [8, 68, 5.0]),
      bar([0, 68, 4.8], [4, 70, 3.0], [6, 68, 2.8], [8, 66, 5.0]),
      bar([0, 66, 4.8], [4, 68, 3.0], [6, 66, 2.8], [8, 65, 5.0]),
      bar([0, 65, 4.8], [4, 66, 3.0], [6, 65, 2.8], [8, 63, 5.5]),
      bar([0, 63, 8.2, { gainMult: 0.8 }], [8, 65, 4.8]),
      bar([0, 61, 5.2], [4, 65, 4.8], [8, 68, 5.2]),
      bar([0, 77, 6.2], [6, 75, 4.2], [10, 73, 4.0]),
      bar([0, 72, 4.8], [4, 73, 4.6], [8, 75, 5.2]),
      bar([0, 77, 4.8], [4, 75, 4.6], [8, 73, 5.2]),
      bar([0, 72, 4.8], [4, 70, 4.6], [8, 68, 5.2]),
      bar([0, 80, 5.2], [4, 77, 4.8], [8, 73, 5.2]),
      bar([0, 72, 4.8], [4, 73, 3.0], [6, 72, 2.8], [8, 70, 5.0]),
      bar([0, 70, 4.8], [4, 68, 4.8], [8, 66, 5.2]),
      bar([0, 77, 11.8, { gainMult: 0.88 }]),
    ],
    flute: [
      REST,
      bar([4, 77, 5.8, { gainMult: 0.82 }]),
      bar([4, 75, 5.8, { gainMult: 0.82 }]),
      bar([4, 73, 5.8, { gainMult: 0.82 }]),
      bar([4, 73, 5.8, { gainMult: 0.8 }]),
      bar([4, 72, 5.8, { gainMult: 0.78 }]),
      REST,
      bar([4, 77, 6.5, { gainMult: 0.84 }]),
      bar([0, 80, 6.2, { gainMult: 0.9 }], [6, 77, 5.5]),
      bar([0, 77, 6.2, { gainMult: 0.9 }], [6, 80, 5.5]),
      bar([0, 82, 6.2, { gainMult: 0.94 }], [6, 77, 5.5]),
      bar([0, 80, 6.2, { gainMult: 0.9 }], [6, 75, 5.5]),
      bar([0, 85, 6.5, { gainMult: 0.92 }], [8, 80, 5.5]),
      bar([4, 77, 5.8, { gainMult: 0.86 }]),
      bar([4, 75, 5.8, { gainMult: 0.84 }]),
      bar([0, 80, 11.5, { gainMult: 0.84 }]),
    ],
    horn: [
      REST, REST, REST, REST,
      bar([0, 54, 10.0, { gainMult: 0.74 }]), // Gb3
      bar([0, 53, 10.0, { gainMult: 0.74 }]), // F3
      REST,
      REST,
      bar([0, 56, 10.2, { gainMult: 0.82 }]), // Ab3
      bar([0, 53, 10.2, { gainMult: 0.82 }]), // F3
      bar([0, 54, 10.2, { gainMult: 0.86 }]), // Gb3
      bar([0, 56, 10.2, { gainMult: 0.84 }]), // Ab3
      bar([0, 56, 10.2, { gainMult: 0.86 }]), // Ab3
      bar([0, 53, 10.2, { gainMult: 0.82 }]), // F3
      bar([0, 51, 10.2, { gainMult: 0.8 }]), // Eb3
      bar([0, 49, 12.2, { gainMult: 0.82, extraMidi: [56] }]), // Db3 + Ab3
    ],
    harp: [
      bar([4, 68, 5.2], [8, 73, 5.2]),
      bar([0, 68, 4.8], [6, 72, 4.8]),
      bar([0, 66, 4.8], [6, 70, 4.8]),
      bar([0, 65, 4.8], [6, 68, 4.8]),
      bar([0, 66, 4.8], [6, 70, 4.8]),
      bar([0, 65, 4.8], [6, 68, 4.8]),
      bar([0, 63, 5.2], [6, 68, 5.2]),
      bar([0, 65, 5.2], [6, 68, 5.2]),
      bar([0, 61, 4.2], [3, 65, 4.2], [6, 68, 4.2], [9, 73, 4.4]),
      bar([0, 65, 4.2], [3, 68, 4.2], [6, 72, 4.2], [9, 75, 4.4]),
      bar([0, 66, 4.2], [3, 70, 4.2], [6, 73, 4.2], [9, 77, 4.4]),
      bar([0, 63, 4.2], [3, 68, 4.2], [6, 72, 4.2], [9, 75, 4.4]),
      bar([0, 68, 4.8], [4, 73, 4.8], [8, 77, 5.0]),
      bar([0, 65, 4.8], [4, 70, 4.8], [8, 73, 5.0]),
      bar([0, 66, 4.8], [4, 70, 4.8], [8, 75, 5.0]),
      bar([0, 68, 7.2], [4, 73, 7.8], [8, 77, 8.6]),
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

export function getPieceTonicMidi(pieceId: PieceId): number {
  return getPieceScore(pieceId).tonicMidi;
}

export function getPieceScaleSemitones(pieceId: PieceId): readonly number[] {
  return getPieceScore(pieceId).scaleSemitones;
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

export function getPiecePianoEvent(
  pieceId: PieceId,
  measure: number,
  step: number
): PieceNoteEvent | null {
  const score = getPieceScore(pieceId);
  const barIdx = safeBarIndex(measure);
  const barMap = score.piano[barIdx];
  if (!barMap) return null;
  return barMap[step] ?? null;
}
