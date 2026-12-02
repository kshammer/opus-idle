import { PIECES, getFormVoiceSteps } from '../engine/data';
import type { FormId, PieceId, VoiceId } from '../engine/types';

export interface PieceNoteEvent {
  midi: number;
  extraMidis?: readonly number[];
  gainMult?: number;
  decayMult?: number;
  cutoffMult?: number;
}

type BarVoiceMap = Readonly<Record<number, PieceNoteEvent>>;

export interface PieceKeySignature {
  tonicMidi: number;
  scaleSemitones: readonly number[];
}

export interface PieceScore {
  id: PieceId;
  stepsPerBar: 12 | 16;
  key: PieceKeySignature;
  sections: readonly [string, string, string, string];
  chordRoots: readonly number[]; // length 16
  phraseGain: readonly number[]; // length 16 (0.84 -> 1.08 dynamic breathing arc)
  metronome: readonly (readonly number[])[]; // length 16
  piano: readonly BarVoiceMap[]; // length 16 — warm Chamber Piano active from minute 1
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

function repeatBars(pattern: readonly BarVoiceMap[], count = 16): readonly BarVoiceMap[] {
  const out: BarVoiceMap[] = [];
  for (let i = 0; i < count; i++) {
    out.push(pattern[i % pattern.length]);
  }
  return out;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11, 12] as const;
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10, 12] as const;

const METRO_4_4: readonly number[] = [0, 4, 8, 12];
const METRO_3_4: readonly number[] = [0, 4, 8];
const METRO_12_8: readonly number[] = [0, 3, 6, 9];
const METRO_6_8: readonly number[] = [0, 6];
const METRO_SILENT: readonly number[] = [];

/**
 * Helper to generate an authentic J.S. Bach BWV 846 16-step arpeggio bar:
 * [b, m, t1, t2, t3, t1, t2, t3, b, m, t1, t2, t3, t1, t2, t3]
 */
function bachBar(b: number, m: number, t1: number, t2: number, t3: number, gain = 0.88): BarVoiceMap {
  return bar(
    [0, b, 7.5, { gainMult: gain * 1.08 }],
    [1, m, 6.2, { gainMult: gain * 0.96 }],
    [2, t1, 4.0, { gainMult: gain * 0.9 }],
    [3, t2, 3.6, { gainMult: gain * 0.94 }],
    [4, t3, 3.4, { gainMult: gain }],
    [5, t1, 3.4, { gainMult: gain * 0.84 }],
    [6, t2, 3.4, { gainMult: gain * 0.9 }],
    [7, t3, 3.6, { gainMult: gain * 0.94 }],
    [8, b, 7.5, { gainMult: gain * 1.04 }],
    [9, m, 6.2, { gainMult: gain * 0.92 }],
    [10, t1, 4.0, { gainMult: gain * 0.88 }],
    [11, t2, 3.6, { gainMult: gain * 0.92 }],
    [12, t3, 3.4, { gainMult: gain * 0.98 }],
    [13, t1, 3.4, { gainMult: gain * 0.84 }],
    [14, t2, 3.4, { gainMult: gain * 0.9 }],
    [15, t3, 3.6, { gainMult: gain * 0.94 }]
  );
}

// -----------------------------------------------------------------------------
// 1. Prelude in C Major — J.S. Bach · BWV 846 (16-step 4/4, Key of C Major)
// Authentic 16-bar BWV 846 harmonic sequence + Gounod-inspired lyrical strings/winds.
// -----------------------------------------------------------------------------
const MORNING_PRELUDE: PieceScore = {
  id: 'morning_prelude',
  stepsPerBar: 16,
  key: { tonicMidi: 60, scaleSemitones: MAJOR_SCALE },
  sections: ['I · Prelude A', 'II · Modulation', 'III · Cascade', 'IV · C Major Cadence'],
  chordRoots: [0, 1, 4, 0, 5, 1, 4, 0, 5, 1, 4, 4, 1, 6, 0, 0],
  phraseGain: [
    0.92, 0.94, 0.97, 0.95,
    0.98, 1.01, 1.03, 0.99,
    0.88, 0.9, 0.93, 0.95,
    0.99, 1.03, 1.06, 0.96,
  ],
  metronome: Array(16).fill(METRO_4_4),
  piano: [
    bachBar(60, 64, 67, 72, 76, 0.86), // m.1  C
    bachBar(60, 62, 69, 74, 77, 0.86), // m.2  Dm7/C
    bachBar(59, 62, 67, 74, 77, 0.88), // m.3  G7/B
    bachBar(60, 64, 67, 72, 76, 0.86), // m.4  C
    bachBar(60, 64, 69, 76, 81, 0.9),  // m.5  Am/C
    bachBar(60, 62, 66, 69, 74, 0.9),  // m.6  D7/C
    bachBar(59, 62, 67, 74, 79, 0.92), // m.7  G/B
    bachBar(59, 60, 64, 67, 72, 0.88), // m.8  Cmaj7/B
    bachBar(57, 60, 64, 67, 72, 0.84), // m.9  Am7
    bachBar(50, 57, 62, 66, 72, 0.84), // m.10 D7
    bachBar(55, 59, 62, 67, 71, 0.86), // m.11 G
    bachBar(55, 58, 64, 67, 73, 0.86), // m.12 C#dim7/G
    bachBar(53, 57, 62, 69, 74, 0.9),  // m.13 Dm/F
    bachBar(53, 56, 62, 65, 71, 0.92), // m.14 Bdim7/F
    bachBar(52, 55, 60, 67, 72, 0.94), // m.15 C/E
    // m.16 G7 -> C peaceful tonic resolution
    bar(
      [0, 55, 6.5, { gainMult: 0.94 }],
      [1, 59, 5.5, { gainMult: 0.84 }],
      [2, 62, 4.0, { gainMult: 0.84 }],
      [3, 65, 4.0, { gainMult: 0.86 }],
      [4, 71, 4.2, { gainMult: 0.9 }],
      [5, 62, 3.6, { gainMult: 0.82 }],
      [6, 65, 3.6, { gainMult: 0.84 }],
      [7, 71, 3.8, { gainMult: 0.88 }],
      [8, 48, 12.0, { gainMult: 0.98, extraMidis: [60, 64, 67, 72] }]
    ),
  ],
  voices: {
    cello: [
      bar([0, 48, 7.5], [8, 48, 7.0, { gainMult: 0.86 }]), // C3
      bar([0, 48, 7.5], [8, 50, 7.0, { gainMult: 0.88 }]), // C3 -> D3
      bar([0, 47, 7.5], [8, 47, 7.0, { gainMult: 0.88 }]), // B2
      bar([0, 48, 7.5], [8, 52, 7.0, { gainMult: 0.86 }]), // C3 -> E3
      bar([0, 48, 7.5], [8, 45, 7.0]),                     // C3 -> A2
      bar([0, 48, 7.5], [8, 50, 7.0]),                     // C3 -> D3
      bar([0, 47, 7.5], [8, 43, 7.0]),                     // B2 -> G2
      bar([0, 47, 11.5]),                                  // B2
      bar([0, 45, 11.5, { gainMult: 0.88 }]),              // A2
      bar([0, 38, 11.5, { gainMult: 0.88 }]),              // D2
      bar([0, 43, 11.5, { gainMult: 0.9 }]),               // G2
      bar([0, 43, 11.5, { gainMult: 0.9 }]),               // G2
      bar([0, 41, 7.5], [8, 45, 7.0]),                     // F2 -> A2
      bar([0, 41, 7.5], [8, 44, 7.0]),                     // F2 -> Ab2
      bar([0, 40, 7.5], [8, 43, 7.0]),                     // E2 -> G2
      bar([0, 43, 7.5], [8, 48, 12.5, { gainMult: 1.04 }]), // G2 -> C3
    ],
    violin: [
      // Singing Gounod-like cantabile counter-melody (bar 0 has steps 0, 6, 12)
      bar([0, 76, 5.5], [6, 72, 4.8], [12, 76, 4.5]),      // E5 - C5 - E5
      bar([0, 77, 6.2], [8, 74, 5.2], [12, 69, 4.5]),      // F5 - D5 - A4
      bar([0, 74, 5.8], [6, 71, 4.8], [12, 74, 4.5]),      // D5 - B4 - D5
      bar([0, 72, 7.2], [8, 76, 6.5]),                     // C5 - E5
      bar([0, 81, 5.8], [6, 76, 4.8], [12, 72, 4.5]),      // A5 - E5 - C5
      bar([0, 74, 5.8], [8, 78, 5.2], [12, 74, 4.2]),      // D5 - F#5 - D5
      bar([0, 79, 6.0], [8, 74, 5.5]),                     // G5 - D5
      bar([0, 76, 6.5], [8, 72, 6.8]),                     // E5 - C5
      // B-section intimate phrasing
      bar([0, 72, 6.8, { gainMult: 0.9 }], [8, 76, 6.2, { gainMult: 0.86 }]),
      bar([0, 74, 6.8, { gainMult: 0.9 }], [8, 72, 6.2, { gainMult: 0.86 }]),
      bar([0, 71, 6.8, { gainMult: 0.92 }], [8, 74, 6.2]),
      bar([0, 73, 6.5, { gainMult: 0.9 }], [8, 76, 6.5]),
      // Return & luminous cadence
      bar([0, 77, 5.6], [6, 74, 5.0], [12, 69, 4.5]),
      bar([0, 74, 5.6], [6, 71, 5.0], [12, 68, 4.5]),
      bar([0, 72, 6.0], [8, 76, 5.6]),
      bar([0, 74, 6.5], [8, 72, 11.5, { gainMult: 1.02 }]),
    ],
    flute: [
      // Delicate 3:2 upper Baroque descant (bar 0 includes 0, 6, 12)
      bar([0, 79, 4.2, { gainMult: 0.86 }], [6, 84, 4.4], [12, 79, 4.2]),
      bar([6, 81, 4.8], [12, 77, 4.6]),
      bar([0, 79, 4.2], [6, 83, 4.6], [12, 79, 4.2]),
      bar([6, 84, 5.2], [12, 79, 4.8]),
      bar([0, 81, 4.8], [6, 84, 4.6], [12, 81, 4.4]),
      bar([4, 81, 4.8], [10, 78, 4.8]),
      bar([0, 79, 4.8], [6, 83, 5.0], [12, 79, 4.6]),
      bar([0, 84, 5.8], [8, 79, 6.0]),
      // B: warm singing flute duet
      bar([4, 84, 5.6, { gainMult: 0.96 }], [12, 79, 5.2]),
      bar([4, 81, 5.6, { gainMult: 0.94 }], [12, 78, 5.2]),
      bar([4, 79, 5.6, { gainMult: 0.94 }], [12, 83, 5.2]),
      bar([4, 85, 5.6, { gainMult: 0.94 }], [12, 79, 5.2]),
      // A''
      bar([0, 81, 4.8], [6, 86, 5.0], [12, 81, 4.6]),
      bar([0, 83, 4.8], [6, 80, 5.0], [12, 77, 4.6]),
      bar([0, 79, 5.2], [6, 84, 5.4], [12, 79, 4.8]),
      bar([0, 83, 6.2], [8, 84, 11.0, { gainMult: 0.98 }]),
    ],
    horn: [
      bar([0, 55, 8.5, { gainMult: 0.85 }]),               // G3
      bar([0, 57, 8.5, { gainMult: 0.84 }]),               // A3
      bar([0, 55, 8.5, { gainMult: 0.86 }]),               // G3
      bar([0, 52, 9.0, { gainMult: 0.84 }]),               // E3
      bar([0, 57, 8.5, { gainMult: 0.88 }]),               // A3
      bar([0, 54, 8.5, { gainMult: 0.86 }]),               // F#3
      bar([0, 55, 9.0, { gainMult: 0.88 }]),               // G3
      bar([0, 55, 9.5, { gainMult: 0.82 }]),               // G3
      REST,
      REST,
      bar([0, 55, 9.5, { gainMult: 0.78 }]),
      bar([0, 55, 9.5, { gainMult: 0.8 }]),
      bar([0, 53, 8.5, { gainMult: 0.9 }]),                // F3
      bar([0, 53, 8.5, { gainMult: 0.9 }]),                // F3
      bar([0, 55, 8.5, { gainMult: 0.92 }]),               // G3
      bar([0, 55, 7.0], [8, 60, 12.0, { gainMult: 0.96 }]),
    ],
    harp: [
      bar([1, 67, 3.6], [5, 72, 3.6], [9, 76, 3.8], [13, 72, 3.6]),
      bar([1, 69, 3.6], [5, 74, 3.6], [9, 77, 3.8], [13, 74, 3.6]),
      bar([1, 67, 3.6], [5, 74, 3.6], [9, 77, 3.8], [13, 71, 3.6]),
      bar([1, 67, 3.6], [5, 72, 3.6], [9, 76, 3.8], [13, 72, 3.6]),
      bar([1, 69, 3.6], [5, 76, 3.6], [9, 81, 3.8], [13, 76, 3.6]),
      bar([1, 66, 3.6], [5, 69, 3.6], [9, 74, 3.8], [13, 69, 3.6]),
      bar([1, 67, 3.6], [5, 74, 3.6], [9, 79, 3.8], [13, 74, 3.6]),
      bar([1, 64, 3.6], [5, 67, 3.6], [9, 72, 3.8], [13, 67, 3.6]),
      bar([2, 64, 4.4], [10, 72, 4.6]),
      bar([2, 66, 4.4], [10, 72, 4.6]),
      bar([2, 67, 4.4], [10, 71, 4.6]),
      bar([2, 67, 4.4], [10, 73, 4.6]),
      bar([1, 62, 3.6], [5, 69, 3.6], [9, 74, 3.8], [13, 69, 3.6]),
      bar([1, 62, 3.6], [5, 65, 3.6], [9, 71, 3.8], [13, 65, 3.6]),
      bar([1, 60, 3.6], [5, 67, 3.6], [9, 72, 3.8], [13, 67, 3.6]),
      bar([1, 65, 4.0], [5, 71, 4.2], [9, 72, 6.2], [11, 76, 6.5], [13, 79, 7.2]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 2. Nocturne, Op. 9 No. 2 — Frédéric Chopin (12-step 12/8, Key of Eb Major)
// Authentic rocking 12/8 Eb-Major nocturne left-hand + iconic lyrical cantabile.
// -----------------------------------------------------------------------------
function chopinBar(
  b1: number, c1: readonly number[],
  b2: number, c2: readonly number[],
  b3: number, c3: readonly number[],
  b4: number, c4: readonly number[],
  melody: readonly NoteSpec[] = []
): BarVoiceMap {
  const specs: NoteSpec[] = [
    [0, b1, 4.2, { gainMult: 0.88 }],
    [1, c1[0], 2.6, { gainMult: 0.56, extraMidis: c1.slice(1) }],
    [2, c1[0], 2.2, { gainMult: 0.48, extraMidis: c1.slice(1) }],
    [3, b2, 4.2, { gainMult: 0.84 }],
    [4, c2[0], 2.6, { gainMult: 0.56, extraMidis: c2.slice(1) }],
    [5, c2[0], 2.2, { gainMult: 0.48, extraMidis: c2.slice(1) }],
    [6, b3, 4.2, { gainMult: 0.86 }],
    [7, c3[0], 2.6, { gainMult: 0.56, extraMidis: c3.slice(1) }],
    [8, c3[0], 2.2, { gainMult: 0.48, extraMidis: c3.slice(1) }],
    [9, b4, 4.2, { gainMult: 0.84 }],
    [10, c4[0], 2.6, { gainMult: 0.56, extraMidis: c4.slice(1) }],
    [11, c4[0], 2.2, { gainMult: 0.48, extraMidis: c4.slice(1) }],
  ];
  const map: Record<number, PieceNoteEvent> = {};
  for (const [step, midi, decayMult, opts] of specs) {
    map[step] = { midi, decayMult, ...(opts ?? {}) };
  }
  for (const [step, midi, decayMult, opts] of melody) {
    const existing = map[step];
    if (existing) {
      const merged = [existing.midi, ...(existing.extraMidis ?? []), ...(opts?.extraMidis ?? [])];
      map[step] = {
        midi,
        decayMult: Math.max(decayMult ?? 4.5, existing.decayMult ?? 2.5),
        gainMult: Math.max(opts?.gainMult ?? 0.92, existing.gainMult ?? 0.6),
        extraMidis: merged,
      };
    } else {
      map[step] = { midi, decayMult, ...(opts ?? {}) };
    }
  }
  return map;
}

const EB_CH = [55, 58, 63] as const; // G3 Bb3 Eb4
const BB7_CH = [56, 58, 62] as const; // Ab3 Bb3 D4
const CM_CH = [55, 60, 63] as const; // G3 C4 Eb4
const FM_CH = [56, 60, 65] as const; // Ab3 C4 F4
const AB_CH = [56, 60, 63] as const; // Ab3 C4 Eb4
const G7_CH = [55, 59, 65] as const; // G3 B3 F4
const F7_CH = [57, 60, 63] as const; // A3 C4 Eb4
const BB_CH = [53, 58, 62] as const; // F3 Bb3 D4

const NOCTURNE_VELVET: PieceScore = {
  id: 'nocturne_velvet',
  stepsPerBar: 12,
  key: { tonicMidi: 63, scaleSemitones: MAJOR_SCALE }, // Eb Major
  sections: ['I · Andante Eb', 'II · Dolce Reprise', 'III · Bb Cantabile', 'IV · Coda'],
  chordRoots: [0, 4, 5, 1, 0, 3, 4, 0, 4, 1, 4, 4, 0, 3, 4, 0],
  phraseGain: [
    0.88, 0.93, 0.96, 0.92,
    0.95, 1.0, 1.02, 0.95,
    0.86, 0.9, 0.94, 0.92,
    1.0, 1.05, 1.02, 0.88,
  ],
  metronome: [
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
  ],
  piano: [
    // m.1: iconic Eb Major opening: Bb4 pickup feeling -> G5 (long) - F5 - G5 - F5 - Eb5
    chopinBar(39, EB_CH, 43, EB_CH, 46, BB7_CH, 39, EB_CH, [
      [0, 79, 5.2, { gainMult: 0.96 }], [5, 77, 2.8], [6, 79, 2.8], [8, 77, 2.6], [9, 75, 4.2], [11, 70, 2.4],
    ]),
    // m.2: G5 -> C6 -> Bb5 -> G5
    chopinBar(39, EB_CH, 48, CM_CH, 41, FM_CH, 46, BB7_CH, [
      [0, 79, 4.4], [3, 84, 5.2, { gainMult: 0.98 }], [8, 82, 3.0], [9, 79, 4.2],
    ]),
    // m.3: Ab5 - G5 - F5 - G5 - D5 - Eb5
    chopinBar(44, AB_CH, 43, G7_CH, 48, CM_CH, 41, FM_CH, [
      [0, 80, 4.0], [3, 79, 3.8], [6, 77, 3.6], [8, 79, 2.8], [9, 74, 4.0],
    ]),
    // m.4: Eb5 - C5 - Bb4 tender half cadence
    chopinBar(46, BB7_CH, 46, BB7_CH, 39, EB_CH, 46, BB7_CH, [
      [0, 75, 5.2], [6, 72, 4.0], [9, 70, 4.6],
    ]),
    // m.5-8: ornate lyrical reprise
    chopinBar(39, EB_CH, 43, EB_CH, 46, BB7_CH, 39, EB_CH, [
      [0, 79, 5.0], [4, 76, 2.2], [5, 77, 2.4], [6, 79, 3.4], [9, 75, 4.2], [11, 70, 2.4],
    ]),
    chopinBar(44, AB_CH, 44, AB_CH, 41, F7_CH, 46, BB7_CH, [
      [0, 80, 4.6], [3, 84, 5.0], [6, 82, 4.0], [9, 77, 4.2],
    ]),
    chopinBar(46, BB7_CH, 41, FM_CH, 46, BB7_CH, 46, BB7_CH, [
      [0, 79, 4.2], [3, 77, 4.0], [6, 75, 3.8], [9, 74, 4.2],
    ]),
    chopinBar(39, EB_CH, 43, EB_CH, 46, EB_CH, 39, EB_CH, [
      [0, 75, 9.0, { gainMult: 0.94 }],
    ]),
    // m.9-12: B-section modulation to Bb Major (dolce)
    chopinBar(46, BB_CH, 41, F7_CH, 46, BB_CH, 41, F7_CH, [
      [0, 74, 4.6], [3, 82, 5.0], [8, 81, 2.8], [9, 79, 4.0],
    ]),
    chopinBar(43, G7_CH, 48, CM_CH, 41, F7_CH, 46, BB_CH, [
      [0, 77, 4.4], [3, 75, 4.2], [6, 72, 4.0], [9, 74, 4.2],
    ]),
    chopinBar(46, BB_CH, 43, G7_CH, 48, CM_CH, 41, F7_CH, [
      [0, 82, 4.8], [3, 80, 4.0], [6, 79, 4.2], [9, 77, 4.4],
    ]),
    chopinBar(46, BB7_CH, 46, BB7_CH, 46, BB7_CH, 46, BB7_CH, [
      [0, 77, 5.5], [6, 74, 5.0], [11, 70, 2.8],
    ]),
    // m.13-16: radiant Eb Major return & velvet coda
    chopinBar(39, EB_CH, 43, EB_CH, 46, BB7_CH, 39, EB_CH, [
      [0, 79, 5.4, { gainMult: 1.0 }], [6, 80, 3.6], [8, 79, 2.8], [9, 75, 4.2],
    ]),
    chopinBar(44, AB_CH, 44, AB_CH, 41, FM_CH, 46, BB7_CH, [
      [0, 84, 5.2, { gainMult: 1.02 }], [6, 82, 4.2], [9, 77, 4.2],
    ]),
    chopinBar(46, BB7_CH, 46, BB7_CH, 46, BB7_CH, 46, BB7_CH, [
      [0, 79, 4.4], [3, 77, 4.4], [6, 74, 4.6], [9, 77, 4.2],
    ]),
    bar(
      [0, 39, 12.0, { gainMult: 0.94, extraMidis: [51, 55, 58, 63, 75] }],
      [6, 58, 6.5, { gainMult: 0.72, extraMidis: [63, 67] }]
    ),
  ],
  voices: {
    cello: [
      bar([0, 39, 6.0], [6, 46, 5.5]),
      bar([0, 39, 5.5], [3, 48, 4.5], [6, 41, 4.5], [9, 46, 4.5]),
      bar([0, 44, 5.5], [6, 48, 5.5]),
      bar([0, 46, 6.0], [6, 39, 5.5]),
      bar([0, 39, 6.0], [6, 46, 5.5]),
      bar([0, 44, 6.0], [6, 41, 5.5]),
      bar([0, 46, 9.5]),
      bar([0, 39, 10.5]),
      bar([0, 46, 8.5, { gainMult: 0.82 }]),
      bar([0, 43, 5.5, { gainMult: 0.8 }], [6, 41, 5.5, { gainMult: 0.8 }]),
      bar([0, 46, 6.0, { gainMult: 0.82 }], [6, 48, 5.5, { gainMult: 0.82 }]),
      bar([0, 46, 10.5, { gainMult: 0.85 }]),
      bar([0, 39, 6.0], [6, 46, 5.5]),
      bar([0, 44, 6.0], [6, 41, 5.5]),
      bar([0, 46, 10.5]),
      bar([0, 39, 12.0, { gainMult: 0.96, extraMidis: [46] }]),
    ],
    violin: [
      bar([0, 79, 5.6], [5, 77, 2.6], [6, 79, 3.0], [9, 75, 4.6]),
      bar([0, 79, 4.2], [3, 84, 5.6, { gainMult: 1.04 }], [9, 79, 4.5]),
      bar([0, 80, 4.2], [3, 79, 4.0], [6, 77, 4.0], [9, 74, 4.5]),
      bar([0, 75, 6.0], [6, 72, 4.2], [9, 70, 4.8]),
      bar([0, 79, 5.4], [6, 79, 3.6], [9, 75, 4.6]),
      bar([0, 80, 4.8], [3, 84, 5.4, { gainMult: 1.05 }], [6, 82, 4.2], [9, 77, 4.4]),
      bar([0, 79, 4.2], [3, 77, 4.2], [6, 75, 4.2], [9, 74, 4.6]),
      bar([0, 75, 10.0]),
      // B-section hushed counter-sighs while Flute sings
      bar([6, 74, 5.8, { gainMult: 0.8 }]),
      bar([6, 72, 5.8, { gainMult: 0.8 }]),
      bar([3, 80, 4.6, { gainMult: 0.84 }], [9, 77, 4.6, { gainMult: 0.84 }]),
      bar([0, 77, 6.0, { gainMult: 0.85 }], [6, 74, 5.5]),
      // Radiant reprise
      bar([0, 79, 5.6, { gainMult: 1.04 }], [6, 80, 3.8], [9, 75, 4.6]),
      bar([0, 84, 5.6, { gainMult: 1.06 }], [6, 82, 4.4], [9, 77, 4.4]),
      bar([0, 79, 4.4], [3, 77, 4.4], [6, 74, 5.6]),
      bar([0, 75, 11.5, { gainMult: 0.94 }]),
    ],
    flute: [
      REST,
      bar([6, 84, 5.2, { gainMult: 0.78 }]),
      bar([3, 82, 5.2, { gainMult: 0.8 }]),
      bar([6, 79, 5.8, { gainMult: 0.78 }]),
      bar([9, 82, 4.8, { gainMult: 0.84 }]),
      bar([3, 84, 5.4, { gainMult: 0.86 }], [9, 80, 4.8]),
      bar([6, 82, 5.6, { gainMult: 0.84 }]),
      bar([3, 79, 7.5, { gainMult: 0.82 }]),
      // B-section singing flute lead
      bar([0, 74, 4.8, { gainMult: 0.96 }], [3, 82, 5.2, { gainMult: 0.98 }], [9, 79, 4.4]),
      bar([0, 77, 4.8, { gainMult: 0.95 }], [3, 75, 4.6], [9, 74, 4.8]),
      bar([0, 82, 5.0, { gainMult: 0.98 }], [6, 79, 5.0]),
      bar([0, 77, 6.0, { gainMult: 0.92 }], [6, 74, 5.8]),
      // Return
      bar([6, 84, 5.2, { gainMult: 0.9 }]),
      bar([3, 84, 5.4, { gainMult: 0.92 }], [9, 80, 4.8]),
      bar([6, 82, 5.6, { gainMult: 0.88 }]),
      bar([0, 79, 11.0, { gainMult: 0.84 }]),
    ],
    horn: [
      REST,
      REST,
      bar([0, 56, 9.5, { gainMult: 0.76 }]),
      bar([0, 58, 9.5, { gainMult: 0.76 }]),
      bar([0, 55, 9.5, { gainMult: 0.82 }]),
      bar([0, 56, 9.5, { gainMult: 0.84 }]),
      bar([0, 58, 10.0, { gainMult: 0.84 }]),
      bar([0, 55, 10.5, { gainMult: 0.8 }]),
      REST,
      REST,
      REST,
      bar([0, 58, 10.0, { gainMult: 0.76 }]),
      bar([0, 55, 10.0, { gainMult: 0.88 }]),
      bar([0, 56, 10.0, { gainMult: 0.9 }]),
      bar([0, 58, 10.0, { gainMult: 0.88 }]),
      bar([0, 51, 12.0, { gainMult: 0.82, extraMidis: [58] }]),
    ],
    harp: [
      bar([1, 63, 4.0], [4, 67, 4.0], [7, 70, 4.2], [10, 67, 4.0]),
      bar([1, 63, 4.0], [4, 72, 4.0], [7, 68, 4.2], [10, 70, 4.0]),
      bar([1, 68, 4.0], [4, 67, 4.0], [7, 72, 4.2], [10, 68, 4.0]),
      bar([1, 70, 4.2], [7, 67, 4.6]),
      bar([1, 63, 4.0], [4, 67, 4.0], [7, 70, 4.2], [10, 75, 4.0]),
      bar([1, 68, 4.0], [4, 72, 4.0], [7, 69, 4.2], [10, 70, 4.0]),
      bar([1, 70, 4.0], [4, 68, 4.0], [7, 62, 4.2], [10, 70, 4.0]),
      bar([1, 63, 4.6], [4, 67, 4.8], [7, 70, 5.6]),
      bar([0, 62, 5.2], [6, 70, 5.4]),
      bar([0, 67, 5.2], [6, 69, 5.4]),
      bar([0, 70, 5.2], [6, 72, 5.4]),
      bar([0, 68, 5.4], [6, 62, 5.8]),
      bar([1, 63, 4.2], [4, 67, 4.2], [7, 70, 4.4], [10, 75, 4.2]),
      bar([1, 68, 4.2], [4, 72, 4.2], [7, 77, 4.4], [10, 70, 4.2]),
      bar([1, 70, 4.2], [4, 68, 4.4], [7, 74, 4.8], [10, 70, 4.4]),
      bar([0, 63, 6.5], [3, 67, 6.8], [6, 70, 7.2], [9, 75, 8.2]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 3. Gymnopédie No. 1 — Erik Satie (12-step 3/4, Key of D Major / Gmaj7-Dmaj7)
// Iconic floating 3/4 Gmaj7 <-> Dmaj7 left-hand + wistful F#5-A5-G5-F#5-C#5 melody.
// -----------------------------------------------------------------------------
function satieBar(
  bass: number,
  chord: readonly number[],
  melody: readonly NoteSpec[] = []
): BarVoiceMap {
  const map: Record<number, PieceNoteEvent> = {
    0: { midi: bass, decayMult: 9.5, gainMult: 0.9 },
    4: { midi: chord[0], extraMidis: chord.slice(1), decayMult: 6.8, gainMult: 0.66 },
  };
  for (const [step, midi, decayMult, opts] of melody) {
    const existing = map[step];
    if (existing) {
      map[step] = {
        midi,
        decayMult: Math.max(decayMult ?? 5.5, existing.decayMult ?? 6.0),
        gainMult: Math.max(opts?.gainMult ?? 0.9, existing.gainMult ?? 0.66),
        extraMidis: [existing.midi, ...(existing.extraMidis ?? []), ...(opts?.extraMidis ?? [])],
      };
    } else {
      map[step] = { midi, decayMult: decayMult ?? 5.2, gainMult: opts?.gainMult ?? 0.88 };
    }
  }
  return map;
}

const GMAJ7 = [59, 62, 66] as const; // B3 D4 F#4
const DMAJ7 = [57, 61, 66] as const; // A3 C#4 F#4
const FSHM = [57, 61, 66] as const;  // A3 C#4 F#4
const BM7 = [57, 59, 62] as const;   // A3 B3 D4
const EM7 = [55, 59, 62] as const;   // G3 B3 D4
const A7 = [55, 61, 64] as const;    // G3 C#4 E4

const GYMNOPEDIE_DRIFT: PieceScore = {
  id: 'gymnopedie_drift',
  stepsPerBar: 12,
  key: { tonicMidi: 62, scaleSemitones: MAJOR_SCALE }, // D Major
  sections: ['I · Lent et Douloureux', 'II · First Theme', 'III · Modal Drift', 'IV · Stillness'],
  chordRoots: [3, 0, 3, 0, 3, 0, 3, 0, 2, 5, 1, 4, 3, 0, 3, 0],
  phraseGain: [
    0.86, 0.88, 0.92, 0.9,
    0.94, 0.96, 0.94, 0.9,
    0.85, 0.87, 0.9, 0.92,
    0.94, 0.96, 0.9, 0.85,
  ],
  metronome: [
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
  ],
  piano: [
    // Bars 0-1: unmistakable Satie Gmaj7 -> Dmaj7 introduction
    satieBar(43, GMAJ7),
    satieBar(38, DMAJ7),
    // Bars 2-7: iconic Gymnopédie No. 1 melody enters on beat 2 of bar 2!
    satieBar(43, GMAJ7, [[4, 78, 5.2], [8, 81, 5.0]]),                 // F#5 - A5
    satieBar(38, DMAJ7, [[0, 79, 5.0], [4, 78, 4.8], [8, 73, 5.0]]),   // G5 - F#5 - C#5
    satieBar(43, GMAJ7, [[0, 71, 5.2], [4, 73, 4.8], [8, 74, 5.0]]),   // B4 - C#5 - D5
    satieBar(38, DMAJ7, [[0, 69, 9.5]]),                               // A4 (dotted half)
    satieBar(43, GMAJ7, [[0, 66, 9.5]]),                               // F#4
    satieBar(38, DMAJ7, [[0, 66, 9.5]]),                               // F#4
    // Bars 8-11: Satie's melancholic F#m -> Bm -> Em -> A7 modal bridge
    satieBar(42, FSHM, [[4, 73, 5.2], [8, 76, 5.0]]),                  // C#5 - E5
    satieBar(47, BM7, [[0, 74, 5.2], [4, 73, 4.8], [8, 71, 5.0]]),     // D5 - C#5 - B4
    satieBar(40, EM7, [[0, 67, 5.6], [8, 69, 5.0]]),                   // G4 - A4
    satieBar(45, A7, [[0, 73, 9.0]]),                                  // C#5
    // Bars 12-15: serene return of opening theme -> dissolve
    satieBar(43, GMAJ7, [[4, 78, 5.2], [8, 81, 5.0]]),
    satieBar(38, DMAJ7, [[0, 79, 5.0], [4, 78, 4.8], [8, 73, 5.0]]),
    satieBar(43, GMAJ7, [[0, 71, 6.2], [8, 74, 5.2]]),
    satieBar(38, DMAJ7, [[0, 69, 11.5]]),
  ],
  voices: {
    cello: [
      bar([0, 43, 10.0]), bar([0, 38, 10.0]),
      bar([0, 43, 10.0]), bar([0, 38, 10.0]),
      bar([0, 43, 10.0]), bar([0, 38, 10.0]),
      bar([0, 43, 10.0]), bar([0, 38, 10.0]),
      bar([0, 42, 10.0, { gainMult: 0.85 }]),
      bar([0, 47, 10.0, { gainMult: 0.85 }]),
      bar([0, 40, 10.0, { gainMult: 0.88 }]),
      bar([0, 45, 10.0, { gainMult: 0.88 }]),
      bar([0, 43, 10.0]), bar([0, 38, 10.0]),
      bar([0, 43, 10.0]), bar([0, 38, 11.5]),
    ],
    violin: [
      REST,
      REST,
      bar([4, 78, 5.4], [8, 81, 5.2]),
      bar([0, 79, 5.2], [4, 78, 5.0], [8, 73, 5.2]),
      bar([0, 71, 5.2], [4, 73, 5.0], [8, 74, 5.2]),
      bar([0, 69, 9.8]),
      bar([0, 66, 9.5, { gainMult: 0.88 }]),
      bar([0, 66, 9.5, { gainMult: 0.84 }]),
      bar([4, 73, 5.4, { gainMult: 0.86 }], [8, 76, 5.2, { gainMult: 0.86 }]),
      bar([0, 74, 5.4, { gainMult: 0.86 }], [4, 73, 5.0], [8, 71, 5.2]),
      bar([0, 67, 6.2, { gainMult: 0.88 }], [8, 69, 5.2]),
      bar([0, 73, 9.2, { gainMult: 0.88 }]),
      bar([4, 78, 5.4], [8, 81, 5.4]),
      bar([0, 79, 5.2], [4, 78, 5.0], [8, 73, 5.2]),
      bar([0, 71, 6.5], [8, 74, 5.4]),
      bar([0, 69, 11.0, { gainMult: 0.88 }]),
    ],
    flute: [
      bar([8, 78, 5.8, { gainMult: 0.72 }]),
      REST,
      bar([8, 81, 5.6, { gainMult: 0.8 }]),
      bar([4, 78, 5.8, { gainMult: 0.78 }]),
      bar([8, 74, 5.6, { gainMult: 0.78 }]),
      bar([4, 81, 6.8, { gainMult: 0.82 }]),
      bar([4, 78, 6.8, { gainMult: 0.78 }]),
      bar([8, 73, 6.2, { gainMult: 0.76 }]),
      bar([4, 85, 5.8, { gainMult: 0.9 }], [8, 88, 5.4, { gainMult: 0.88 }]),
      bar([0, 86, 5.8, { gainMult: 0.9 }], [8, 83, 5.4, { gainMult: 0.86 }]),
      bar([4, 79, 6.4, { gainMult: 0.88 }]),
      bar([4, 85, 7.0, { gainMult: 0.86 }]),
      REST,
      bar([8, 85, 5.6, { gainMult: 0.8 }]),
      bar([4, 78, 6.5, { gainMult: 0.78 }]),
      bar([0, 81, 10.5, { gainMult: 0.76 }]),
    ],
    horn: [
      bar([4, 59, 7.2, { gainMult: 0.72, extraMidis: [66] }]),
      bar([4, 57, 7.2, { gainMult: 0.72, extraMidis: [61] }]),
      bar([4, 59, 7.2, { gainMult: 0.74, extraMidis: [66] }]),
      bar([4, 57, 7.2, { gainMult: 0.74, extraMidis: [61] }]),
      bar([4, 59, 7.2, { gainMult: 0.76, extraMidis: [66] }]),
      bar([4, 57, 7.2, { gainMult: 0.76, extraMidis: [61] }]),
      bar([4, 59, 7.2, { gainMult: 0.74, extraMidis: [66] }]),
      bar([4, 57, 7.2, { gainMult: 0.72, extraMidis: [61] }]),
      REST,
      REST,
      REST,
      REST,
      bar([4, 59, 7.4, { gainMult: 0.76, extraMidis: [66] }]),
      bar([4, 57, 7.4, { gainMult: 0.76, extraMidis: [61] }]),
      bar([4, 59, 7.6, { gainMult: 0.72, extraMidis: [66] }]),
      bar([0, 50, 11.0, { gainMult: 0.7, extraMidis: [57] }]),
    ],
    harp: repeatBars([
      bar([4, 66, 5.0, { gainMult: 0.8 }], [8, 71, 4.8, { gainMult: 0.72 }]),
      bar([4, 61, 5.0, { gainMult: 0.8 }], [8, 66, 4.8, { gainMult: 0.72 }]),
      bar([4, 66, 5.0, { gainMult: 0.82 }], [8, 74, 5.0, { gainMult: 0.74 }]),
      bar([4, 61, 5.4, { gainMult: 0.78 }]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 4. Canon in D — Johann Pachelbel (16-step 4/4, Key of D Major)
// Authentic 8-chord ground bass (D-A | Bm-F#m | G-D | G-A) with progressive
// half-note, quarter-note, and running eighth-note Baroque canon variations!
// -----------------------------------------------------------------------------
function canonPianoBar(
  b1: number, c1: readonly number[],
  b2: number, c2: readonly number[],
  melody: readonly NoteSpec[]
): BarVoiceMap {
  const map: Record<number, PieceNoteEvent> = {
    0: { midi: b1, extraMidis: c1, decayMult: 7.0, gainMult: 0.82 },
    4: { midi: c1[0], extraMidis: c1.slice(1), decayMult: 4.0, gainMult: 0.56 },
    8: { midi: b2, extraMidis: c2, decayMult: 7.0, gainMult: 0.82 },
    12: { midi: c2[0], extraMidis: c2.slice(1), decayMult: 4.0, gainMult: 0.56 },
  };
  for (const [step, midi, decayMult, opts] of melody) {
    const existing = map[step];
    if (existing) {
      map[step] = {
        midi,
        decayMult: Math.max(decayMult ?? 4.0, existing.decayMult ?? 4.0),
        gainMult: Math.max(opts?.gainMult ?? 0.9, existing.gainMult ?? 0.6),
        extraMidis: [existing.midi, ...(existing.extraMidis ?? [])],
      };
    } else {
      map[step] = { midi, decayMult: decayMult ?? 2.8, gainMult: opts?.gainMult ?? 0.86 };
    }
  }
  return map;
}

const D_TRI = [57, 62, 66] as const;   // A3 D4 F#4
const A_TRI = [57, 61, 64] as const;   // A3 C#4 E4
const BM_TRI = [59, 62, 66] as const;  // B3 D4 F#4
const FSM_TRI = [57, 61, 66] as const; // A3 C#4 F#4
const G_TRI = [55, 59, 62] as const;   // G3 B3 D4

const BRANDENBURG_DIALOGUE: PieceScore = {
  id: 'brandenburg_dialogue',
  stepsPerBar: 16,
  key: { tonicMidi: 62, scaleSemitones: MAJOR_SCALE }, // D Major
  sections: ['I · Ground & Theme', 'II · Quarter Canon', 'III · Eighth Flow', 'IV · Radiant Tutti'],
  chordRoots: [0, 5, 3, 3, 0, 5, 3, 3, 0, 5, 3, 3, 0, 5, 3, 0],
  phraseGain: [
    0.9, 0.92, 0.95, 0.96,
    0.96, 0.98, 1.0, 1.0,
    0.98, 1.01, 1.03, 1.04,
    1.04, 1.06, 1.08, 0.98,
  ],
  metronome: Array(16).fill(METRO_4_4),
  piano: [
    // Bars 0-3: Iconic descending half-note theme F#5-E5 | D5-C#5 | B4-A4 | B4-C#5
    canonPianoBar(50, D_TRI, 45, A_TRI, [[0, 78, 7.2], [8, 76, 7.2]]),
    canonPianoBar(47, BM_TRI, 42, FSM_TRI, [[0, 74, 7.2], [8, 73, 7.2]]),
    canonPianoBar(43, G_TRI, 38, D_TRI, [[0, 71, 7.2], [8, 69, 7.2]]),
    canonPianoBar(43, G_TRI, 45, A_TRI, [[0, 71, 7.2], [8, 73, 7.2]]),
    // Bars 4-7: Quarter-note variation
    canonPianoBar(50, D_TRI, 45, A_TRI, [[0, 74, 3.8], [4, 78, 3.8], [8, 81, 3.8], [12, 79, 3.8]]),
    canonPianoBar(47, BM_TRI, 42, FSM_TRI, [[0, 78, 3.8], [4, 74, 3.8], [8, 78, 3.8], [12, 76, 3.8]]),
    canonPianoBar(43, G_TRI, 38, D_TRI, [[0, 74, 3.8], [4, 71, 3.8], [8, 74, 3.8], [12, 81, 3.8]]),
    canonPianoBar(43, G_TRI, 45, A_TRI, [[0, 79, 3.8], [4, 83, 3.8], [8, 81, 3.8], [12, 79, 3.8]]),
    // Bars 8-11: Famous running eighth-note variation!
    canonPianoBar(50, D_TRI, 45, A_TRI, [
      [0, 78, 2.2], [2, 76, 2.2], [4, 78, 2.2], [6, 74, 2.2],
      [8, 76, 2.2], [10, 69, 2.2], [12, 71, 2.2], [14, 73, 2.2],
    ]),
    canonPianoBar(47, BM_TRI, 42, FSM_TRI, [
      [0, 74, 2.2], [2, 71, 2.2], [4, 73, 2.2], [6, 74, 2.2],
      [8, 73, 2.2], [10, 69, 2.2], [12, 71, 2.2], [14, 73, 2.2],
    ]),
    canonPianoBar(43, G_TRI, 38, D_TRI, [
      [0, 71, 2.2], [2, 74, 2.2], [4, 79, 2.2], [6, 78, 2.2],
      [8, 76, 2.2], [10, 78, 2.2], [12, 74, 2.2], [14, 76, 2.2],
    ]),
    canonPianoBar(43, G_TRI, 45, A_TRI, [
      [0, 79, 2.2], [2, 78, 2.2], [4, 76, 2.2], [6, 74, 2.2],
      [8, 73, 2.2], [10, 71, 2.2], [12, 73, 2.2], [14, 76, 2.2],
    ]),
    // Bars 12-15: Grand joyful return & D Major climax
    canonPianoBar(50, D_TRI, 45, A_TRI, [[0, 78, 4.0], [4, 81, 4.0], [8, 76, 4.0], [12, 79, 4.0]]),
    canonPianoBar(47, BM_TRI, 42, FSM_TRI, [[0, 74, 4.0], [4, 78, 4.0], [8, 73, 4.0], [12, 76, 4.0]]),
    canonPianoBar(43, G_TRI, 38, D_TRI, [[0, 71, 4.0], [4, 74, 4.0], [8, 69, 4.0], [12, 74, 4.0]]),
    canonPianoBar(43, G_TRI, 45, A_TRI, [[0, 79, 4.0], [4, 76, 4.0], [8, 74, 9.5, { extraMidis: [62, 66, 69] }]]),
  ],
  voices: {
    cello: repeatBars([
      bar([0, 50, 7.2], [8, 45, 7.2]), // D3 -> A2
      bar([0, 47, 7.2], [8, 42, 7.2]), // B2 -> F#2
      bar([0, 43, 7.2], [8, 38, 7.2]), // G2 -> D2
      bar([0, 43, 7.2], [8, 45, 7.2]), // G2 -> A2
    ]),
    violin: [
      // Bars 0-3: Iconic half-note canon subject
      bar([0, 78, 7.2], [8, 76, 7.2]),
      bar([0, 74, 7.2], [8, 73, 7.2]),
      bar([0, 71, 7.2], [8, 69, 7.2]),
      bar([0, 71, 7.2], [8, 73, 7.2]),
      // Bars 4-7: Quarter-note variation
      bar([0, 74, 3.8], [4, 78, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      bar([0, 78, 3.8], [4, 74, 3.8], [8, 78, 3.8], [12, 76, 3.8]),
      bar([0, 74, 3.8], [4, 71, 3.8], [8, 74, 3.8], [12, 81, 3.8]),
      bar([0, 79, 3.8], [4, 83, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      // Bars 8-11: Famous eighth-note running passages
      bar([0, 78, 2.1], [2, 76, 2.1], [4, 78, 2.1], [6, 74, 2.1], [8, 76, 2.1], [10, 69, 2.1], [12, 71, 2.1], [14, 73, 2.1]),
      bar([0, 74, 2.1], [2, 71, 2.1], [4, 73, 2.1], [6, 74, 2.1], [8, 73, 2.1], [10, 69, 2.1], [12, 71, 2.1], [14, 73, 2.1]),
      bar([0, 71, 2.1], [2, 74, 2.1], [4, 79, 2.1], [6, 78, 2.1], [8, 76, 2.1], [10, 78, 2.1], [12, 74, 2.1], [14, 76, 2.1]),
      bar([0, 79, 2.1], [2, 78, 2.1], [4, 76, 2.1], [6, 74, 2.1], [8, 73, 2.1], [10, 71, 2.1], [12, 73, 2.1], [14, 76, 2.1]),
      // Bars 12-15: Soaring Baroque climax
      bar([0, 81, 3.8], [4, 78, 3.8], [8, 76, 3.8], [12, 73, 3.8]),
      bar([0, 74, 3.8], [4, 78, 3.8], [8, 81, 3.8], [12, 76, 3.8]),
      bar([0, 79, 3.8], [4, 83, 3.8], [8, 81, 3.8], [12, 78, 3.8]),
      bar([0, 79, 3.8], [4, 76, 3.8], [8, 74, 10.5]),
    ],
    flute: [
      // True canon imitation trailing Violin!
      REST,
      bar([0, 78, 7.2, { gainMult: 0.9 }], [8, 76, 7.2, { gainMult: 0.9 }]),
      bar([0, 74, 7.2, { gainMult: 0.9 }], [8, 73, 7.2, { gainMult: 0.9 }]),
      bar([0, 71, 7.2, { gainMult: 0.9 }], [8, 69, 7.2, { gainMult: 0.9 }]),
      bar([0, 71, 7.2], [8, 73, 7.2]),
      bar([0, 74, 3.8], [4, 78, 3.8], [8, 81, 3.8], [12, 79, 3.8]),
      bar([0, 78, 3.8], [4, 74, 3.8], [8, 78, 3.8], [12, 76, 3.8]),
      bar([0, 74, 3.8], [4, 71, 3.8], [8, 74, 3.8], [12, 81, 3.8]),
      // Counterpoint above eighth-note Violin
      bar([0, 86, 6.5], [8, 85, 6.5]),
      bar([0, 83, 6.5], [8, 81, 6.5]),
      bar([0, 79, 6.5], [8, 78, 6.5]),
      bar([0, 79, 6.5], [8, 81, 6.5]),
      // Radiant upper canon climax
      bar([0, 86, 3.8], [4, 81, 3.8], [8, 85, 3.8], [12, 81, 3.8]),
      bar([0, 83, 3.8], [4, 86, 3.8], [8, 81, 3.8], [12, 85, 3.8]),
      bar([0, 83, 3.8], [4, 86, 3.8], [8, 86, 3.8], [12, 81, 3.8]),
      bar([0, 83, 3.8], [4, 85, 3.8], [8, 86, 10.5]),
    ],
    horn: [
      bar([0, 57, 7.0, { gainMult: 0.8 }], [8, 57, 7.0, { gainMult: 0.78 }]),
      bar([0, 59, 7.0, { gainMult: 0.8 }], [8, 57, 7.0, { gainMult: 0.78 }]),
      bar([0, 55, 7.0, { gainMult: 0.8 }], [8, 57, 7.0, { gainMult: 0.78 }]),
      bar([0, 55, 7.0, { gainMult: 0.82 }], [8, 57, 7.0, { gainMult: 0.82 }]),
      bar([0, 62, 7.0, { gainMult: 0.84 }], [8, 61, 7.0, { gainMult: 0.82 }]),
      bar([0, 59, 7.0, { gainMult: 0.84 }], [8, 57, 7.0, { gainMult: 0.82 }]),
      bar([0, 55, 7.0, { gainMult: 0.84 }], [8, 54, 7.0, { gainMult: 0.82 }]),
      bar([0, 55, 7.0, { gainMult: 0.86 }], [8, 57, 7.0, { gainMult: 0.86 }]),
      REST,
      REST,
      bar([0, 55, 7.5, { gainMult: 0.8 }], [8, 57, 7.5, { gainMult: 0.8 }]),
      bar([0, 55, 7.5, { gainMult: 0.84 }], [8, 57, 7.5, { gainMult: 0.86 }]),
      bar([0, 62, 7.2, { gainMult: 0.92 }], [8, 61, 7.2, { gainMult: 0.9 }]),
      bar([0, 59, 7.2, { gainMult: 0.92 }], [8, 57, 7.2, { gainMult: 0.9 }]),
      bar([0, 55, 7.2, { gainMult: 0.94 }], [8, 57, 7.2, { gainMult: 0.92 }]),
      bar([0, 55, 6.5, { gainMult: 0.94 }], [8, 62, 11.0, { gainMult: 0.96 }]),
    ],
    harp: repeatBars([
      bar([2, 66, 2.8], [6, 74, 2.8], [10, 64, 2.8], [14, 73, 2.8]),
      bar([2, 62, 2.8], [6, 71, 2.8], [10, 66, 2.8], [14, 73, 2.8]),
      bar([2, 62, 2.8], [6, 71, 2.8], [10, 66, 2.8], [14, 74, 2.8]),
      bar([2, 62, 2.8], [6, 71, 2.8], [10, 64, 2.8], [14, 73, 2.8]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 5. Swan Lake Waltz — P.I. Tchaikovsky (12-step 3/4, Key of A Major, Op. 20 No. 2)
// Sweeping Russian 3/4 ballet waltz in A Major with soaring strings & harp flourishes.
// -----------------------------------------------------------------------------
function waltzPianoBar(
  bass: number,
  chord: readonly number[],
  melody: readonly NoteSpec[]
): BarVoiceMap {
  const map: Record<number, PieceNoteEvent> = {
    0: { midi: bass, decayMult: 4.5, gainMult: 0.92 },
    4: { midi: chord[0], extraMidis: chord.slice(1), decayMult: 2.4, gainMult: 0.58 },
    8: { midi: chord[0], extraMidis: chord.slice(1), decayMult: 2.2, gainMult: 0.52 },
  };
  for (const [step, midi, decayMult, opts] of melody) {
    const existing = map[step];
    if (existing) {
      map[step] = {
        midi,
        decayMult: Math.max(decayMult ?? 4.8, existing.decayMult ?? 2.4),
        gainMult: Math.max(opts?.gainMult ?? 0.94, existing.gainMult ?? 0.6),
        extraMidis: [existing.midi, ...(existing.extraMidis ?? [])],
      };
    } else {
      map[step] = { midi, decayMult: decayMult ?? 3.6, gainMult: opts?.gainMult ?? 0.9 };
    }
  }
  return map;
}

const A_W = [57, 61, 64] as const;   // A3 C#4 E4
const E7_W = [56, 62, 64] as const;  // G#3 D4 E4
const D_W = [57, 62, 66] as const;   // A3 D4 F#4
const BM_W = [59, 62, 66] as const;  // B3 D4 F#4
const FSM_W = [57, 61, 66] as const; // A3 C#4 F#4

const VALSE_TRISTE: PieceScore = {
  id: 'valse_triste',
  stepsPerBar: 12,
  key: { tonicMidi: 57, scaleSemitones: MAJOR_SCALE }, // A Major
  sections: ['I · Valse A Major', 'II · Pas de Deux', 'III · Lyrical Trio', 'IV · Grand Finale'],
  chordRoots: [0, 3, 0, 4, 4, 4, 0, 0, 3, 0, 1, 4, 0, 3, 4, 0],
  phraseGain: [
    0.92, 0.96, 1.0, 0.95,
    0.97, 1.01, 1.03, 0.98,
    0.88, 0.91, 0.94, 0.96,
    1.02, 1.06, 1.08, 0.96,
  ],
  metronome: Array(16).fill(METRO_3_4),
  piano: [
    // Bars 0-3: Iconic Swan Lake Waltz opening phrase (A Major)
    waltzPianoBar(45, A_W, [[0, 76, 8.5]]),                            // E5 (sweeping dotted half)
    waltzPianoBar(50, D_W, [[0, 78, 3.8], [4, 76, 3.6], [8, 74, 3.8]]),// F#5 - E5 - D5
    waltzPianoBar(45, A_W, [[0, 73, 6.2], [8, 69, 3.6]]),              // C#5 - A4
    waltzPianoBar(40, E7_W, [[0, 71, 8.8]]),                           // B4
    // Bars 4-7: Ascending romantic answer
    waltzPianoBar(40, E7_W, [[0, 76, 8.2]]),                           // E5
    waltzPianoBar(40, E7_W, [[0, 80, 3.8], [4, 78, 3.6], [8, 76, 3.8]]),// G#5 - F#5 - E5
    waltzPianoBar(45, A_W, [[0, 74, 5.8], [8, 71, 3.6]]),              // D5 - B4
    waltzPianoBar(45, A_W, [[0, 73, 8.8]]),                            // C#5
    // Bars 8-11: Trio (soaring D Major -> A -> Bm -> E7)
    waltzPianoBar(50, D_W, [[0, 81, 4.0], [4, 80, 3.6], [8, 78, 3.8]]),// A5 - G#5 - F#5
    waltzPianoBar(42, FSM_W, [[0, 76, 4.0], [4, 74, 3.6], [8, 73, 3.8]]),// E5 - D5 - C#5
    waltzPianoBar(47, BM_W, [[0, 71, 4.0], [4, 73, 3.6], [8, 74, 3.8]]), // B4 - C#5 - D5
    waltzPianoBar(40, E7_W, [[0, 76, 8.6]]),                           // E5
    // Bars 12-15: Grand climactic Swan Lake reprise
    waltzPianoBar(45, A_W, [[0, 81, 6.0], [8, 83, 3.8]]),              // A5 - B5
    waltzPianoBar(50, D_W, [[0, 81, 4.0], [4, 78, 3.8], [8, 74, 3.8]]),// A5 - F#5 - D5
    waltzPianoBar(40, E7_W, [[0, 76, 5.8], [8, 71, 3.8]]),             // E5 - B4
    bar([0, 45, 11.5, { gainMult: 0.98, extraMidis: [57, 61, 64, 69, 73] }]),
  ],
  voices: {
    cello: [
      bar([0, 45, 5.2], [4, 52, 2.8, { gainMult: 0.65 }], [8, 52, 2.4, { gainMult: 0.58 }]),
      bar([0, 50, 5.2], [4, 57, 2.8, { gainMult: 0.65 }], [8, 57, 2.4, { gainMult: 0.58 }]),
      bar([0, 45, 5.2], [4, 52, 2.8, { gainMult: 0.65 }], [8, 52, 2.4, { gainMult: 0.58 }]),
      bar([0, 40, 5.2], [4, 47, 2.8, { gainMult: 0.65 }], [8, 47, 2.4, { gainMult: 0.58 }]),
      bar([0, 40, 5.2], [4, 47, 2.8, { gainMult: 0.65 }], [8, 47, 2.4, { gainMult: 0.58 }]),
      bar([0, 44, 5.2], [4, 52, 2.8, { gainMult: 0.65 }], [8, 52, 2.4, { gainMult: 0.58 }]),
      bar([0, 45, 5.2], [4, 52, 2.8, { gainMult: 0.65 }], [8, 52, 2.4, { gainMult: 0.58 }]),
      bar([0, 45, 8.8]),
      bar([0, 50, 5.2], [4, 57, 2.8, { gainMult: 0.62 }], [8, 57, 2.4, { gainMult: 0.55 }]),
      bar([0, 42, 5.2], [4, 49, 2.8, { gainMult: 0.62 }], [8, 49, 2.4, { gainMult: 0.55 }]),
      bar([0, 47, 5.2], [4, 54, 2.8, { gainMult: 0.62 }], [8, 54, 2.4, { gainMult: 0.55 }]),
      bar([0, 40, 8.8]),
      bar([0, 45, 5.5], [4, 52, 2.8, { gainMult: 0.68 }], [8, 52, 2.4, { gainMult: 0.6 }]),
      bar([0, 50, 5.5], [4, 57, 2.8, { gainMult: 0.68 }], [8, 57, 2.4, { gainMult: 0.6 }]),
      bar([0, 40, 5.5], [4, 47, 2.8, { gainMult: 0.68 }], [8, 47, 2.4, { gainMult: 0.6 }]),
      bar([0, 45, 11.5, { gainMult: 1.02 }]),
    ],
    violin: [
      bar([0, 76, 8.5]),
      bar([0, 78, 3.8], [4, 76, 3.6], [8, 74, 3.8]),
      bar([0, 73, 6.2], [8, 69, 3.6]),
      bar([0, 71, 8.8]),
      bar([0, 76, 8.2]),
      bar([0, 80, 3.8, { gainMult: 1.04 }], [4, 78, 3.6], [8, 76, 3.8]),
      bar([0, 74, 5.8], [8, 71, 3.6]),
      bar([0, 73, 8.8]),
      bar([0, 74, 6.2, { gainMult: 0.84 }]),
      bar([0, 73, 6.2, { gainMult: 0.84 }]),
      bar([0, 71, 4.0, { gainMult: 0.86 }], [4, 73, 3.8], [8, 74, 3.8]),
      bar([0, 76, 8.4, { gainMult: 0.88 }]),
      bar([0, 81, 6.2, { gainMult: 1.06 }], [8, 83, 3.8]),
      bar([0, 81, 4.0, { gainMult: 1.06 }], [4, 78, 3.8], [8, 74, 3.8]),
      bar([0, 76, 6.0, { gainMult: 1.04 }], [8, 71, 3.8]),
      bar([0, 73, 11.0, { gainMult: 0.98 }]),
    ],
    flute: [
      bar([4, 81, 4.2, { gainMult: 0.8 }]),
      bar([8, 78, 4.0, { gainMult: 0.82 }]),
      bar([4, 76, 4.2, { gainMult: 0.8 }]),
      bar([4, 80, 5.0, { gainMult: 0.8 }]),
      bar([4, 80, 4.2, { gainMult: 0.84 }]),
      bar([0, 80, 4.0, { gainMult: 0.88 }], [4, 83, 4.0], [8, 80, 4.0]),
      bar([4, 76, 4.6, { gainMult: 0.86 }]),
      bar([4, 81, 5.4, { gainMult: 0.86 }]),
      // Trio lead
      bar([0, 81, 4.2, { gainMult: 1.0 }], [4, 80, 3.8], [8, 78, 4.0]),
      bar([0, 76, 4.2, { gainMult: 0.98 }], [4, 74, 3.8], [8, 73, 4.0]),
      bar([0, 71, 4.2, { gainMult: 0.98 }], [4, 73, 3.8], [8, 74, 4.0]),
      bar([0, 76, 8.6, { gainMult: 0.96 }]),
      // Grand finale
      bar([0, 81, 6.0, { gainMult: 0.98 }], [8, 83, 3.8]),
      bar([0, 86, 4.2, { gainMult: 1.0 }], [4, 81, 3.8], [8, 78, 3.8]),
      bar([0, 80, 6.0, { gainMult: 0.98 }], [8, 76, 3.8]),
      bar([0, 81, 11.0, { gainMult: 0.94 }]),
    ],
    horn: [
      bar([4, 57, 3.2, { gainMult: 0.78 }], [8, 57, 2.8, { gainMult: 0.72 }]),
      bar([4, 57, 3.2, { gainMult: 0.78 }], [8, 57, 2.8, { gainMult: 0.72 }]),
      bar([4, 57, 3.2, { gainMult: 0.78 }], [8, 57, 2.8, { gainMult: 0.72 }]),
      bar([0, 56, 7.6, { gainMult: 0.82 }]),
      bar([4, 56, 3.2, { gainMult: 0.82 }], [8, 59, 2.8, { gainMult: 0.76 }]),
      bar([4, 56, 3.2, { gainMult: 0.82 }], [8, 59, 2.8, { gainMult: 0.76 }]),
      bar([4, 57, 3.2, { gainMult: 0.82 }], [8, 61, 2.8, { gainMult: 0.76 }]),
      bar([0, 57, 8.2, { gainMult: 0.84 }]),
      REST,
      REST,
      bar([0, 59, 8.2, { gainMult: 0.78 }]),
      bar([0, 56, 8.2, { gainMult: 0.82 }]),
      bar([0, 61, 5.8, { gainMult: 0.92 }], [8, 64, 3.8]),
      bar([0, 62, 5.8, { gainMult: 0.94 }], [8, 57, 3.8]),
      bar([0, 59, 6.2, { gainMult: 0.94 }], [8, 56, 3.8]),
      bar([0, 57, 11.0, { gainMult: 0.9 }]),
    ],
    harp: repeatBars([
      bar([4, 64, 3.2], [8, 69, 3.2]),
      bar([4, 66, 3.2], [8, 74, 3.2]),
      bar([4, 64, 3.2], [8, 73, 3.2]),
      // Sweeping ballet harp glissando every 4th bar
      bar([0, 64, 3.4], [2, 68, 3.4], [4, 71, 3.6], [6, 76, 3.6], [8, 80, 4.2]),
    ]),
  },
};

// -----------------------------------------------------------------------------
// 6. Moonlight Sonata, Mvt. I — L. van Beethoven (12-step 12/8, Key of C# Minor)
// Authentic hypnotic triplet ostinato + profound octave bass + iconic dotted melody.
// -----------------------------------------------------------------------------
function moonlightBar(
  bass: number,
  t1: number, t2: number, t3: number,
  t4?: number, t5?: number, t6?: number,
  melody: readonly NoteSpec[] = []
): BarVoiceMap {
  const a1 = t1, a2 = t2, a3 = t3;
  const b1 = t4 ?? t1, b2 = t5 ?? t2, b3 = t6 ?? t3;
  const map: Record<number, PieceNoteEvent> = {
    0: { midi: a1, extraMidis: [bass, bass + 12], decayMult: 7.5, gainMult: 0.92 },
    1: { midi: a2, decayMult: 3.4, gainMult: 0.72 },
    2: { midi: a3, decayMult: 3.4, gainMult: 0.74 },
    3: { midi: a1, decayMult: 3.4, gainMult: 0.7 },
    4: { midi: a2, decayMult: 3.4, gainMult: 0.72 },
    5: { midi: a3, decayMult: 3.4, gainMult: 0.74 },
    6: { midi: b1, decayMult: 3.4, gainMult: 0.72 },
    7: { midi: b2, decayMult: 3.4, gainMult: 0.72 },
    8: { midi: b3, decayMult: 3.4, gainMult: 0.74 },
    9: { midi: b1, decayMult: 3.4, gainMult: 0.7 },
    10: { midi: b2, decayMult: 3.4, gainMult: 0.72 },
    11: { midi: b3, decayMult: 3.4, gainMult: 0.74 },
  };
  for (const [step, midi, decayMult, opts] of melody) {
    const existing = map[step];
    if (existing) {
      map[step] = {
        midi,
        decayMult: Math.max(decayMult ?? 5.0, existing.decayMult ?? 3.4),
        gainMult: Math.max(opts?.gainMult ?? 0.96, existing.gainMult ?? 0.74),
        extraMidis: [existing.midi, ...(existing.extraMidis ?? [])],
      };
    } else {
      map[step] = { midi, decayMult: decayMult ?? 4.2, gainMult: opts?.gainMult ?? 0.92 };
    }
  }
  return map;
}

const GLASSWORKS_PULSE: PieceScore = {
  id: 'glassworks_pulse',
  stepsPerBar: 12,
  key: { tonicMidi: 61, scaleSemitones: MINOR_SCALE }, // C# Minor
  sections: ['I · Adagio Sostenuto', 'II · Haunting Theme', 'III · E Major Glow', 'IV · C#m Coda'],
  chordRoots: [0, 6, 5, 4, 0, 4, 5, 4, 2, 6, 2, 4, 0, 5, 4, 0],
  phraseGain: [
    0.84, 0.87, 0.9, 0.92,
    0.94, 0.97, 1.0, 0.96,
    0.9, 0.94, 0.98, 0.95,
    1.0, 1.04, 1.02, 0.88,
  ],
  metronome: [
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_12_8, METRO_12_8, METRO_12_8, METRO_12_8,
  ],
  piano: [
    // Bars 0-3: Exact Beethoven Op. 27 No. 2 opening 4 bars!
    moonlightBar(37, 56, 61, 64),                              // C#m (G#3-C#4-E4)
    moonlightBar(35, 56, 61, 64),                              // C#m/B
    moonlightBar(33, 57, 61, 64, 57, 62, 66),                  // A -> D/F# (Neapolitan!)
    moonlightBar(32, 56, 60, 66, 56, 61, 64, [[9, 68, 2.8], [11, 68, 2.2]]), // G#7 -> pickup G#4-G#4!
    // Bars 4-7: Iconic haunting dotted-rhythm melody enters!
    moonlightBar(37, 56, 61, 64, undefined, undefined, undefined, [[0, 68, 8.2], [9, 68, 2.8], [11, 68, 2.2]]),
    moonlightBar(32, 56, 60, 63, undefined, undefined, undefined, [[0, 68, 8.2], [9, 68, 2.8], [11, 68, 2.2]]),
    moonlightBar(33, 57, 61, 64, undefined, undefined, undefined, [[0, 69, 6.2], [6, 69, 5.5]]),
    moonlightBar(32, 56, 60, 63, undefined, undefined, undefined, [[0, 68, 5.5], [6, 66, 3.2], [9, 64, 3.2]]),
    // Bars 8-11: Luminous E Major central solace
    moonlightBar(40, 59, 64, 68, undefined, undefined, undefined, [[0, 71, 6.8], [9, 71, 2.8], [11, 71, 2.2]]),
    moonlightBar(35, 59, 63, 66, undefined, undefined, undefined, [[0, 73, 6.2], [6, 71, 5.5]]),
    moonlightBar(40, 59, 64, 68, undefined, undefined, undefined, [[0, 69, 5.8], [6, 68, 5.5]]),
    moonlightBar(32, 56, 60, 63, undefined, undefined, undefined, [[0, 66, 6.2], [6, 63, 5.6], [11, 68, 2.4]]),
    // Bars 12-15: Return to C# minor & deep serene cadence
    moonlightBar(37, 56, 61, 64, undefined, undefined, undefined, [[0, 68, 8.0], [9, 68, 2.8], [11, 68, 2.2]]),
    moonlightBar(33, 57, 61, 64, 57, 62, 66, [[0, 69, 6.0], [6, 66, 5.5]]),
    moonlightBar(32, 56, 60, 66, 56, 60, 63, [[0, 68, 5.6], [6, 63, 5.8]]),
    bar(
      [0, 37, 12.0, { gainMult: 0.94, extraMidis: [49, 56, 61, 64] }],
      [6, 56, 6.2, { gainMult: 0.65 }],
      [8, 61, 6.2, { gainMult: 0.68 }]
    ),
  ],
  voices: {
    cello: [
      bar([0, 37, 11.0]), // C#2
      bar([0, 35, 11.0]), // B1
      bar([0, 33, 5.8], [6, 42, 5.8]), // A1 -> F#2
      bar([0, 44, 11.0]), // G#2
      bar([0, 37, 11.0]),
      bar([0, 44, 11.0]),
      bar([0, 45, 11.0]),
      bar([0, 44, 11.0]),
      bar([0, 40, 11.0, { gainMult: 0.88 }]),
      bar([0, 47, 11.0, { gainMult: 0.88 }]),
      bar([0, 40, 11.0, { gainMult: 0.88 }]),
      bar([0, 44, 11.0, { gainMult: 0.88 }]),
      bar([0, 37, 11.0]),
      bar([0, 45, 5.8], [6, 42, 5.8]),
      bar([0, 44, 11.0]),
      bar([0, 37, 12.0, { gainMult: 0.98, extraMidis: [44] }]),
    ],
    violin: [
      REST,
      REST,
      bar([6, 69, 5.8, { gainMult: 0.78 }]),
      bar([0, 68, 7.5, { gainMult: 0.82 }], [9, 68, 2.8], [11, 68, 2.2]),
      bar([0, 68, 8.2], [9, 68, 2.8], [11, 68, 2.2]),
      bar([0, 68, 8.2], [9, 68, 2.8], [11, 68, 2.2]),
      bar([0, 69, 6.2], [6, 69, 5.8]),
      bar([0, 68, 5.6], [6, 66, 3.4], [9, 64, 3.4]),
      bar([0, 71, 6.8], [9, 71, 2.8], [11, 71, 2.2]),
      bar([0, 73, 6.2], [6, 71, 5.6]),
      bar([0, 69, 5.8], [6, 68, 5.6]),
      bar([0, 66, 6.2], [6, 63, 5.6]),
      bar([0, 68, 8.2, { gainMult: 1.02 }], [9, 68, 2.8], [11, 68, 2.2]),
      bar([0, 69, 6.2, { gainMult: 1.04 }], [6, 66, 5.6]),
      bar([0, 68, 5.8], [6, 63, 5.8]),
      bar([0, 64, 11.5, { gainMult: 0.92 }]),
    ],
    flute: [
      REST,
      REST,
      REST,
      bar([6, 76, 6.0, { gainMult: 0.76 }]),
      bar([0, 80, 7.8, { gainMult: 0.82 }]),
      bar([0, 75, 7.8, { gainMult: 0.8 }]),
      bar([0, 81, 6.4, { gainMult: 0.84 }], [6, 76, 5.8]),
      bar([0, 80, 6.8, { gainMult: 0.82 }]),
      bar([0, 83, 6.8, { gainMult: 0.92 }]),
      bar([0, 85, 6.2, { gainMult: 0.94 }], [6, 83, 5.8]),
      bar([0, 81, 6.2, { gainMult: 0.92 }], [6, 80, 5.8]),
      bar([0, 78, 7.5, { gainMult: 0.88 }]),
      bar([0, 80, 8.0, { gainMult: 0.9 }]),
      bar([0, 81, 6.2, { gainMult: 0.92 }], [6, 78, 5.8]),
      bar([0, 80, 6.0, { gainMult: 0.88 }], [6, 75, 5.8]),
      bar([0, 76, 11.5, { gainMult: 0.84 }]),
    ],
    horn: [
      REST,
      REST,
      REST,
      bar([0, 56, 10.0, { gainMult: 0.72 }]),
      bar([0, 52, 10.5, { gainMult: 0.78 }]),
      bar([0, 51, 10.5, { gainMult: 0.78 }]),
      bar([0, 52, 10.5, { gainMult: 0.8 }]),
      bar([0, 56, 10.5, { gainMult: 0.78 }]),
      REST,
      REST,
      bar([0, 59, 10.5, { gainMult: 0.76 }]),
      bar([0, 56, 10.5, { gainMult: 0.78 }]),
      bar([0, 52, 10.5, { gainMult: 0.84 }]),
      bar([0, 54, 10.5, { gainMult: 0.84 }]),
      bar([0, 56, 10.5, { gainMult: 0.86 }]),
      bar([0, 49, 12.0, { gainMult: 0.82, extraMidis: [56] }]),
    ],
    harp: [
      bar([0, 64, 4.2], [6, 61, 4.2]),
      bar([0, 64, 4.2], [6, 59, 4.2]),
      bar([0, 64, 4.2], [6, 66, 4.2]),
      bar([0, 66, 4.2], [6, 64, 4.2]),
      bar([2, 64, 3.8], [5, 68, 3.8], [8, 64, 3.8], [11, 61, 3.8]),
      bar([2, 63, 3.8], [5, 68, 3.8], [8, 63, 3.8], [11, 60, 3.8]),
      bar([2, 64, 3.8], [5, 69, 3.8], [8, 64, 3.8], [11, 61, 3.8]),
      bar([2, 63, 3.8], [5, 68, 3.8], [8, 63, 4.2]),
      bar([0, 64, 4.6], [4, 68, 4.6], [8, 71, 4.8]),
      bar([0, 63, 4.6], [4, 66, 4.6], [8, 71, 4.8]),
      bar([0, 64, 4.6], [4, 68, 4.6], [8, 76, 4.8]),
      bar([0, 63, 4.8], [6, 68, 5.2]),
      bar([2, 64, 4.0], [5, 68, 4.0], [8, 73, 4.2], [11, 68, 4.0]),
      bar([2, 64, 4.0], [5, 69, 4.0], [8, 66, 4.2], [11, 62, 4.0]),
      bar([2, 66, 4.0], [5, 68, 4.2], [8, 63, 4.8]),
      bar([0, 61, 6.5], [3, 64, 6.8], [6, 68, 7.5], [9, 73, 8.5]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 7. Morning Mood — Edvard Grieg · Peer Gynt (12-step 6/8, Key of E Major)
// Iconic pentatonic sunrise motif (B-G#-F#-E-F#-G#) passed between Flute, Piano, Strings.
// -----------------------------------------------------------------------------
const PASTORAL_HORIZON: PieceScore = {
  id: 'pastoral_horizon',
  stepsPerBar: 12,
  key: { tonicMidi: 64, scaleSemitones: MAJOR_SCALE }, // E Major
  sections: ['I · First Light', 'II · Flute Dawn', 'III · Golden Crest', 'IV · Sunlit Valley'],
  chordRoots: [0, 0, 5, 0, 0, 0, 5, 0, 2, 4, 2, 4, 0, 3, 4, 0],
  phraseGain: [
    0.86, 0.9, 0.94, 0.92,
    0.95, 0.98, 1.0, 0.96,
    0.92, 0.96, 1.0, 0.98,
    1.02, 1.06, 1.05, 0.94,
  ],
  metronome: [
    METRO_6_8, METRO_6_8, METRO_6_8, METRO_6_8,
    METRO_6_8, METRO_6_8, METRO_6_8, METRO_6_8,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_6_8, METRO_6_8, METRO_6_8, METRO_6_8,
  ],
  piano: [
    // Bars 0-3: Exact iconic Grieg Morning Mood opening in E Major!
    bar([0, 71, 2.8, { extraMidis: [52, 59] }], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 2.8, { extraMidis: [52, 59] }], [8, 66, 2.6], [10, 68, 2.6]),
    bar([0, 71, 2.8, { extraMidis: [52, 59] }], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 2.8, { extraMidis: [52, 59] }], [8, 66, 2.0], [9, 68, 1.8], [10, 66, 2.0], [11, 68, 2.0]),
    bar([0, 71, 2.8, { extraMidis: [49, 56] }], [2, 68, 2.6], [4, 71, 2.6], [6, 73, 2.8, { extraMidis: [49, 56] }], [8, 68, 2.6], [10, 73, 2.6]),
    bar([0, 71, 2.8, { extraMidis: [52, 59] }], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 7.5, { extraMidis: [52, 59] }]),
    // Bars 4-7: Luminous octave-higher answer
    bar([0, 83, 2.8, { extraMidis: [52, 59, 64] }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 2.8, { extraMidis: [52, 59] }], [8, 78, 2.6], [10, 80, 2.6]),
    bar([0, 83, 2.8, { extraMidis: [52, 59, 64] }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 2.8, { extraMidis: [52, 59] }], [8, 78, 2.0], [9, 80, 1.8], [10, 78, 2.0], [11, 80, 2.0]),
    bar([0, 83, 2.8, { extraMidis: [49, 56, 61] }], [2, 80, 2.6], [4, 83, 2.6], [6, 85, 2.8, { extraMidis: [49, 56] }], [8, 80, 2.6], [10, 85, 2.6]),
    bar([0, 83, 2.8, { extraMidis: [52, 59] }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 7.5, { extraMidis: [52, 59] }]),
    // Bars 8-11: Sunlit G# Major / B Major modulation
    bar([0, 75, 2.8, { extraMidis: [56, 60] }], [2, 72, 2.6], [4, 70, 2.6], [6, 68, 2.8, { extraMidis: [56, 60] }], [8, 70, 2.6], [10, 72, 2.6]),
    bar([0, 78, 2.8, { extraMidis: [59, 63] }], [2, 75, 2.6], [4, 73, 2.6], [6, 71, 2.8, { extraMidis: [59, 63] }], [8, 73, 2.6], [10, 75, 2.6]),
    bar([0, 78, 2.8, { extraMidis: [54, 59] }], [2, 75, 2.6], [4, 78, 2.6], [6, 80, 2.8, { extraMidis: [56, 59] }], [8, 75, 2.6], [10, 80, 2.6]),
    bar([0, 78, 3.0, { extraMidis: [59, 63] }], [2, 75, 2.8], [4, 73, 2.8], [6, 71, 7.2, { extraMidis: [59, 63] }]),
    // Bars 12-15: Golden full-sunrise E Major reprise
    bar([0, 71, 2.8, { extraMidis: [52, 59, 64] }], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 2.8, { extraMidis: [52, 59] }], [8, 66, 2.6], [10, 68, 2.6]),
    bar([0, 73, 2.8, { extraMidis: [45, 57, 61] }], [2, 69, 2.6], [4, 68, 2.6], [6, 69, 2.8, { extraMidis: [45, 57] }], [8, 73, 2.6], [10, 76, 2.6]),
    bar([0, 75, 2.8, { extraMidis: [47, 59, 63] }], [2, 71, 2.6], [4, 69, 2.6], [6, 71, 2.8, { extraMidis: [47, 59] }], [8, 75, 2.6], [10, 78, 2.6]),
    bar([0, 76, 11.5, { gainMult: 0.96, extraMidis: [40, 52, 59, 64, 68] }]),
  ],
  voices: {
    cello: [
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 49, 10.5]),
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 49, 10.5]),
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 44, 10.5, { gainMult: 0.84 }]),
      bar([0, 47, 10.5, { gainMult: 0.86 }]),
      bar([0, 42, 6.0, { gainMult: 0.86 }], [6, 44, 6.0, { gainMult: 0.86 }]),
      bar([0, 47, 10.5, { gainMult: 0.88 }]),
      bar([0, 40, 10.5, { extraMidis: [47] }]),
      bar([0, 45, 10.5]),
      bar([0, 47, 10.5]),
      bar([0, 40, 12.0, { gainMult: 0.98, extraMidis: [47] }]),
    ],
    violin: [
      bar([0, 64, 6.2, { gainMult: 0.78 }], [6, 68, 6.2, { gainMult: 0.78 }]),
      bar([0, 64, 6.2, { gainMult: 0.8 }], [6, 68, 6.2, { gainMult: 0.8 }]),
      bar([0, 68, 6.2, { gainMult: 0.82 }], [6, 73, 6.2, { gainMult: 0.82 }]),
      bar([0, 71, 5.5, { gainMult: 0.82 }], [6, 68, 6.8, { gainMult: 0.82 }]),
      // Violin takes lyrical call-and-response in A'
      bar([0, 71, 2.8], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 2.8], [8, 66, 2.6], [10, 68, 2.6]),
      bar([0, 71, 2.8], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 2.8], [8, 66, 2.4], [10, 68, 2.4]),
      bar([0, 71, 2.8], [2, 68, 2.6], [4, 71, 2.6], [6, 73, 2.8], [8, 68, 2.6], [10, 73, 2.6]),
      bar([0, 71, 2.8], [2, 68, 2.6], [4, 66, 2.6], [6, 64, 7.5]),
      // Golden Crest modulation
      bar([0, 75, 3.0], [2, 72, 2.8], [4, 70, 2.8], [6, 68, 5.8]),
      bar([0, 78, 3.0], [2, 75, 2.8], [4, 73, 2.8], [6, 71, 5.8]),
      bar([0, 78, 3.0], [4, 80, 4.2], [8, 75, 4.2]),
      bar([0, 78, 4.6], [6, 71, 7.0]),
      // Sunrise return
      bar([0, 83, 2.8, { gainMult: 1.04 }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 2.8], [8, 78, 2.6], [10, 80, 2.6]),
      bar([0, 85, 3.2, { gainMult: 1.06 }], [4, 81, 3.2], [8, 85, 4.2]),
      bar([0, 83, 3.2, { gainMult: 1.06 }], [4, 78, 3.2], [8, 83, 4.2]),
      bar([0, 80, 11.5, { gainMult: 0.96 }]),
    ],
    flute: [
      // Iconic Flute solo opening!
      bar([0, 83, 2.8, { gainMult: 0.98 }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 2.8], [8, 78, 2.6], [10, 80, 2.6]),
      bar([0, 83, 2.8, { gainMult: 0.98 }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 2.8], [8, 78, 2.2], [10, 80, 2.2]),
      bar([0, 83, 2.8, { gainMult: 1.0 }], [2, 80, 2.6], [4, 83, 2.6], [6, 85, 2.8], [8, 80, 2.6], [10, 85, 2.6]),
      bar([0, 83, 2.8, { gainMult: 0.98 }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 7.5]),
      // Echoes high above Violin in A'
      bar([6, 83, 5.8, { gainMult: 0.84 }]),
      bar([6, 80, 5.8, { gainMult: 0.84 }]),
      bar([6, 85, 5.8, { gainMult: 0.86 }]),
      bar([6, 83, 6.8, { gainMult: 0.84 }]),
      // Soars in Golden Crest
      bar([0, 87, 3.0, { gainMult: 0.94 }], [2, 84, 2.8], [4, 82, 2.8], [6, 80, 5.8]),
      bar([0, 90, 3.0, { gainMult: 0.96 }], [2, 87, 2.8], [4, 85, 2.8], [6, 83, 5.8]),
      bar([6, 87, 6.0, { gainMult: 0.94 }]),
      bar([6, 83, 6.8, { gainMult: 0.92 }]),
      // Radiant unison sunrise
      bar([0, 83, 2.8, { gainMult: 0.98 }], [2, 80, 2.6], [4, 78, 2.6], [6, 76, 2.8], [8, 78, 2.6], [10, 80, 2.6]),
      bar([0, 85, 4.2, { gainMult: 1.0 }], [6, 81, 5.6]),
      bar([0, 83, 4.2, { gainMult: 1.0 }], [6, 78, 5.6]),
      bar([0, 88, 11.5, { gainMult: 0.94 }]),
    ],
    horn: [
      REST,
      REST,
      bar([0, 56, 10.0, { gainMult: 0.78 }]),
      bar([0, 59, 10.0, { gainMult: 0.8 }]),
      bar([0, 59, 10.0, { gainMult: 0.84 }]),
      bar([0, 56, 10.0, { gainMult: 0.84 }]),
      bar([0, 61, 10.0, { gainMult: 0.86 }]),
      bar([0, 59, 10.0, { gainMult: 0.84 }]),
      bar([0, 56, 10.0, { gainMult: 0.82 }]),
      bar([0, 59, 10.0, { gainMult: 0.86 }]),
      bar([0, 54, 6.0, { gainMult: 0.86 }], [6, 56, 6.0, { gainMult: 0.86 }]),
      bar([0, 59, 10.0, { gainMult: 0.88 }]),
      bar([0, 59, 10.5, { gainMult: 0.94, extraMidis: [64] }]),
      bar([0, 57, 10.5, { gainMult: 0.94 }]),
      bar([0, 59, 10.5, { gainMult: 0.96 }]),
      bar([0, 52, 12.0, { gainMult: 0.92, extraMidis: [59] }]),
    ],
    harp: [
      bar([0, 64, 4.4], [6, 71, 4.6]),
      bar([0, 68, 4.4], [6, 71, 4.6]),
      bar([0, 68, 4.4], [6, 73, 4.6]),
      bar([0, 64, 4.6], [6, 76, 5.4]),
      bar([0, 64, 4.2], [3, 68, 4.2], [6, 71, 4.4], [9, 76, 4.4]),
      bar([0, 64, 4.2], [3, 68, 4.2], [6, 71, 4.4], [9, 76, 4.4]),
      bar([0, 61, 4.2], [3, 68, 4.2], [6, 73, 4.4], [9, 76, 4.4]),
      bar([0, 64, 4.4], [3, 68, 4.4], [6, 76, 5.8]),
      bar([0, 68, 4.6], [6, 75, 4.8]),
      bar([0, 71, 4.6], [6, 78, 4.8]),
      bar([0, 71, 4.6], [6, 75, 4.8]),
      bar([0, 66, 4.6], [6, 71, 5.2]),
      bar([0, 64, 4.4], [3, 68, 4.4], [6, 71, 4.6], [9, 76, 4.6]),
      bar([0, 69, 4.4], [3, 73, 4.4], [6, 76, 4.6], [9, 81, 4.6]),
      bar([0, 71, 4.4], [3, 75, 4.4], [6, 78, 4.6], [9, 83, 4.6]),
      bar([0, 64, 6.2], [3, 68, 6.6], [6, 71, 7.2], [9, 76, 8.5]),
    ],
  },
};

// -----------------------------------------------------------------------------
// 8. Clair de Lune — Claude Debussy · Suite Bergamasque (12-step 9/8, Key of Db Major)
// Iconic hushed moonlit thirds/sixths (F5+Ab5 -> Db5+F5 -> C5+Eb5 -> Bb4+Db5)
// blooming into flowing Un poco mosso Db9 arpeggios and a luminous DbMaj9 coda.
// -----------------------------------------------------------------------------
const MIDNIGHT_FANTASIA: PieceScore = {
  id: 'midnight_fantasia',
  stepsPerBar: 12,
  key: { tonicMidi: 61, scaleSemitones: MAJOR_SCALE }, // Db Major
  sections: ['I · Andante Très Expressif', 'II · Descending Sighs', 'III · Un Poco Mosso', 'IV · Moonlight Coda'],
  chordRoots: [0, 2, 3, 4, 3, 2, 1, 0, 0, 3, 5, 4, 0, 3, 4, 0],
  phraseGain: [
    0.84, 0.87, 0.9, 0.88,
    0.92, 0.95, 0.93, 0.88,
    0.92, 0.97, 1.01, 0.96,
    0.95, 0.98, 0.92, 0.84,
  ],
  metronome: [
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
    METRO_SILENT, METRO_SILENT, METRO_SILENT, METRO_SILENT,
    METRO_3_4, METRO_3_4, METRO_3_4, METRO_3_4,
  ],
  piano: [
    // Bars 0-3: Exact iconic Debussy Clair de Lune opening in Db Major!
    bar(
      [0, 49, 10.5, { gainMult: 0.78, extraMidis: [56] }],              // soft Db3+Ab3
      [4, 77, 5.2, { gainMult: 0.86, extraMidis: [80] }],               // F5 + Ab5!
      [8, 73, 5.6, { gainMult: 0.84, extraMidis: [77] }]                // Db5 + F5!
    ),
    bar(
      [0, 72, 4.8, { gainMult: 0.86, extraMidis: [41, 48, 75] }],       // C5+Eb5 over F2+C3
      [4, 73, 4.6, { gainMult: 0.84, extraMidis: [77] }],               // Db5+F5
      [8, 72, 4.8, { gainMult: 0.82, extraMidis: [75] }]                // C5+Eb5
    ),
    bar(
      [0, 70, 4.8, { gainMult: 0.86, extraMidis: [42, 49, 73] }],       // Bb4+Db5 over Gb2+Db3
      [4, 72, 4.6, { gainMult: 0.84, extraMidis: [75] }],               // C5+Eb5
      [8, 70, 4.8, { gainMult: 0.82, extraMidis: [73] }]                // Bb4+Db5
    ),
    bar(
      [0, 68, 4.8, { gainMult: 0.86, extraMidis: [44, 51, 72] }],       // Ab4+C5 over Ab2+Eb3
      [4, 70, 4.6, { gainMult: 0.84, extraMidis: [73] }],               // Bb4+Db5
      [8, 68, 5.2, { gainMult: 0.82, extraMidis: [72] }]                // Ab4+C5
    ),
    // Bars 4-7: Descending moonlight sighs into warm Db cadence
    bar(
      [0, 66, 5.0, { gainMult: 0.88, extraMidis: [42, 49, 70] }],       // Gb4+Bb4
      [4, 68, 4.6, { gainMult: 0.86, extraMidis: [72] }],               // Ab4+C5
      [8, 66, 5.0, { gainMult: 0.84, extraMidis: [70] }]                // Gb4+Bb4
    ),
    bar(
      [0, 65, 5.2, { gainMult: 0.88, extraMidis: [41, 48, 68] }],       // F4+Ab4
      [4, 66, 4.6, { gainMult: 0.86, extraMidis: [70] }],               // Gb4+Bb4
      [8, 65, 5.0, { gainMult: 0.84, extraMidis: [68] }]                // F4+Ab4
    ),
    bar(
      [0, 63, 5.2, { gainMult: 0.88, extraMidis: [39, 46, 66] }],       // Eb4+Gb4
      [4, 65, 4.8, { gainMult: 0.86, extraMidis: [68] }],               // F4+Ab4
      [8, 63, 5.2, { gainMult: 0.84, extraMidis: [66] }]                // Eb4+Gb4
    ),
    bar(
      [0, 61, 10.5, { gainMult: 0.9, extraMidis: [37, 44, 49, 65] }]    // DbMaj warm repose
    ),
    // Bars 8-11: Flowing Un poco mosso impressionist arpeggios (DbMaj9 -> GbMaj7 -> Bbm9 -> Ab9)
    bar(
      [0, 37, 8.0, { gainMult: 0.9 }], [2, 49, 4.2], [4, 56, 4.2],
      [6, 65, 4.4], [8, 68, 4.6], [10, 73, 5.0, { extraMidis: [77] }]
    ),
    bar(
      [0, 42, 8.0, { gainMult: 0.9 }], [2, 54, 4.2], [4, 61, 4.2],
      [6, 66, 4.4], [8, 70, 4.6], [10, 75, 5.0, { extraMidis: [78] }]
    ),
    bar(
      [0, 46, 8.0, { gainMult: 0.92 }], [2, 53, 4.2], [4, 61, 4.2],
      [6, 65, 4.4], [8, 70, 4.6], [10, 77, 5.2, { extraMidis: [80] }]
    ),
    bar(
      [0, 44, 8.0, { gainMult: 0.9 }], [2, 51, 4.2], [4, 56, 4.2],
      [6, 63, 4.4], [8, 68, 4.6], [10, 72, 5.0, { extraMidis: [75] }]
    ),
    // Bars 12-15: Luminous moonlit reprise & DbMaj9 dissolve
    bar(
      [0, 49, 10.5, { gainMult: 0.84, extraMidis: [56] }],
      [4, 77, 5.4, { gainMult: 0.92, extraMidis: [80] }],
      [8, 73, 5.8, { gainMult: 0.9, extraMidis: [77] }]
    ),
    bar(
      [0, 72, 5.0, { gainMult: 0.9, extraMidis: [42, 49, 75] }],
      [4, 73, 5.0, { gainMult: 0.88, extraMidis: [77] }],
      [8, 70, 5.4, { gainMult: 0.86, extraMidis: [73] }]
    ),
    bar(
      [0, 68, 5.4, { gainMult: 0.88, extraMidis: [44, 51, 72] }],
      [4, 70, 5.2, { gainMult: 0.86, extraMidis: [73] }],
      [8, 68, 6.0, { gainMult: 0.82, extraMidis: [72] }]
    ),
    bar(
      [0, 37, 12.0, { gainMult: 0.88, extraMidis: [44, 49, 56, 65, 72, 75] }] // Shimmering DbMaj9
    ),
  ],
  voices: {
    cello: [
      bar([0, 37, 11.0, { gainMult: 0.82 }]), // Db2
      bar([0, 41, 11.0, { gainMult: 0.82 }]), // F2
      bar([0, 42, 11.0, { gainMult: 0.84 }]), // Gb2
      bar([0, 44, 11.0, { gainMult: 0.84 }]), // Ab2
      bar([0, 42, 11.0, { gainMult: 0.86 }]), // Gb2
      bar([0, 41, 11.0, { gainMult: 0.86 }]), // F2
      bar([0, 39, 11.0, { gainMult: 0.86 }]), // Eb2
      bar([0, 37, 11.0, { gainMult: 0.88 }]), // Db2
      bar([0, 37, 10.5, { gainMult: 0.9 }]),
      bar([0, 42, 10.5, { gainMult: 0.92 }]),
      bar([0, 46, 10.5, { gainMult: 0.92 }]),
      bar([0, 44, 10.5, { gainMult: 0.9 }]),
      bar([0, 37, 11.0, { gainMult: 0.86 }]),
      bar([0, 42, 11.0, { gainMult: 0.86 }]),
      bar([0, 44, 11.0, { gainMult: 0.84 }]),
      bar([0, 37, 12.0, { gainMult: 0.88, extraMidis: [44] }]),
    ],
    violin: [
      bar([4, 77, 5.4, { gainMult: 0.84 }], [8, 73, 5.6, { gainMult: 0.82 }]),
      bar([0, 72, 5.0, { gainMult: 0.84 }], [4, 73, 4.8], [8, 72, 5.0]),
      bar([0, 70, 5.0, { gainMult: 0.84 }], [4, 72, 4.8], [8, 70, 5.0]),
      bar([0, 68, 5.2, { gainMult: 0.84 }], [4, 70, 4.8], [8, 68, 5.4]),
      bar([0, 66, 5.2, { gainMult: 0.86 }], [4, 68, 4.8], [8, 66, 5.2]),
      bar([0, 65, 5.2, { gainMult: 0.86 }], [4, 66, 4.8], [8, 65, 5.2]),
      bar([0, 63, 5.4, { gainMult: 0.86 }], [4, 65, 4.8], [8, 63, 5.4]),
      bar([0, 65, 10.5, { gainMult: 0.84 }]),
      // Un poco mosso soaring cantabile
      bar([4, 77, 5.6, { gainMult: 0.94 }], [8, 80, 5.6, { gainMult: 0.96 }]),
      bar([0, 78, 5.6, { gainMult: 0.96 }], [8, 75, 5.2]),
      bar([0, 77, 5.6, { gainMult: 0.98 }], [4, 80, 5.4, { gainMult: 1.0 }], [8, 82, 5.2]),
      bar([0, 80, 6.2, { gainMult: 0.94 }], [8, 75, 5.6]),
      // Reprise
      bar([4, 77, 5.6, { gainMult: 0.9 }], [8, 73, 5.8, { gainMult: 0.88 }]),
      bar([0, 72, 5.2, { gainMult: 0.88 }], [4, 73, 5.0], [8, 70, 5.4]),
      bar([0, 68, 5.6, { gainMult: 0.84 }], [8, 68, 5.8]),
      bar([0, 65, 12.0, { gainMult: 0.82 }]),
    ],
    flute: [
      bar([4, 80, 5.6, { gainMult: 0.78 }], [8, 77, 5.8, { gainMult: 0.76 }]),
      bar([0, 75, 5.2, { gainMult: 0.78 }], [8, 75, 5.2, { gainMult: 0.76 }]),
      bar([4, 75, 5.4, { gainMult: 0.78 }]),
      bar([4, 73, 5.6, { gainMult: 0.76 }]),
      REST,
      bar([4, 70, 5.6, { gainMult: 0.78 }]),
      bar([4, 68, 5.6, { gainMult: 0.78 }]),
      bar([0, 73, 9.8, { gainMult: 0.78 }]),
      // Crystalline moonlit flute solo above arpeggios
      bar([0, 80, 5.4, { gainMult: 0.94 }], [6, 85, 5.8, { gainMult: 0.96 }]),
      bar([0, 82, 5.4, { gainMult: 0.94 }], [6, 80, 5.8, { gainMult: 0.92 }]),
      bar([0, 85, 5.6, { gainMult: 0.96 }], [6, 82, 5.8, { gainMult: 0.94 }]),
      bar([0, 80, 6.4, { gainMult: 0.9 }], [8, 77, 5.6, { gainMult: 0.86 }]),
      // Reprise
      bar([4, 80, 5.8, { gainMult: 0.84 }], [8, 77, 5.8, { gainMult: 0.82 }]),
      bar([0, 75, 5.4, { gainMult: 0.82 }], [8, 73, 5.6, { gainMult: 0.8 }]),
      bar([0, 72, 6.0, { gainMult: 0.78 }], [8, 72, 6.0, { gainMult: 0.76 }]),
      bar([0, 75, 12.0, { gainMult: 0.78 }]),
    ],
    horn: [
      REST,
      REST,
      bar([0, 54, 10.0, { gainMult: 0.7 }]),
      bar([0, 56, 10.0, { gainMult: 0.7 }]),
      bar([0, 54, 10.0, { gainMult: 0.74 }]),
      bar([0, 53, 10.0, { gainMult: 0.74 }]),
      bar([0, 51, 10.0, { gainMult: 0.74 }]),
      bar([0, 49, 10.5, { gainMult: 0.72 }]),
      bar([0, 56, 10.5, { gainMult: 0.8 }]),
      bar([0, 54, 10.5, { gainMult: 0.82 }]),
      bar([0, 58, 10.5, { gainMult: 0.84 }]),
      bar([0, 56, 10.5, { gainMult: 0.8 }]),
      REST,
      bar([0, 54, 10.5, { gainMult: 0.74 }]),
      bar([0, 56, 10.5, { gainMult: 0.72 }]),
      bar([0, 49, 12.0, { gainMult: 0.72, extraMidis: [56] }]),
    ],
    harp: [
      bar([4, 65, 5.2], [8, 68, 5.4]),
      bar([0, 60, 5.0], [4, 65, 5.0], [8, 68, 5.2]),
      bar([0, 61, 5.0], [4, 66, 5.0], [8, 70, 5.2]),
      bar([0, 63, 5.0], [4, 68, 5.0], [8, 72, 5.2]),
      bar([0, 61, 4.8], [6, 66, 5.0]),
      bar([0, 60, 4.8], [6, 65, 5.0]),
      bar([0, 58, 4.8], [6, 63, 5.0]),
      bar([0, 61, 5.4], [4, 65, 5.8], [8, 68, 6.2]),
      // Flowing water-light harp cascades
      bar([0, 61, 4.0], [2, 65, 4.0], [4, 68, 4.2], [6, 73, 4.4], [8, 77, 4.6], [10, 80, 4.8]),
      bar([0, 61, 4.0], [2, 66, 4.0], [4, 70, 4.2], [6, 73, 4.4], [8, 78, 4.6], [10, 82, 4.8]),
      bar([0, 61, 4.0], [2, 65, 4.0], [4, 70, 4.2], [6, 73, 4.4], [8, 77, 4.6], [10, 80, 4.8]),
      bar([0, 63, 4.0], [2, 68, 4.0], [4, 72, 4.2], [6, 75, 4.4], [8, 80, 4.8]),
      // Moonlit coda glints
      bar([4, 68, 5.4], [8, 73, 5.6]),
      bar([4, 70, 5.4], [8, 75, 5.6]),
      bar([4, 68, 5.8], [8, 72, 6.2]),
      bar([0, 61, 6.5], [3, 65, 7.0], [6, 68, 7.6], [9, 75, 9.0]),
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

export function getPieceKeySignature(pieceId: PieceId): PieceKeySignature {
  return getPieceScore(pieceId).key;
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
