#!/usr/bin/env python3
"""
Render synchronized multi-track orchestral audio stems for Opus (Branch 3: Layered Stems).

Uses local libfluidsynth.so.3 + /usr/share/sounds/sf2/TimGM6mb.sf2 to synthesize 6 tightly
phase-locked stereo looping stems per piece for all 8 public-domain classical masterpieces:
  - base.ogg   : Warm Chamber Piano bed (always audible when sound is on)
  - cello.ogg  : Lush Cello & Contrabass / low strings layer
  - violin.ogg : Singing Solo Violin & orchestral strings melody/counter-line
  - flute.ogg  : Airy Concert Flute & woodwind filigree
  - horn.ogg   : Warm French Horn chords & swells
  - harp.ogg   : Shimmering Orchestral Harp & Celesta sparkles

Each stem is rendered with a 5-second reverb/release tail wrapped seamlessly across the
loop boundary and encoded via ffmpeg (libvorbis) to exact sample-locked .ogg files.
"""

from __future__ import annotations

import array
import ctypes
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

SF2_PATH = "/usr/share/sounds/sf2/TimGM6mb.sf2"
SAMPLE_RATE = 32000  # Warm 16 kHz bandwidth, compact mobile bundle, exact Ogg Vorbis looping
VORBIS_QUALITY = "0"  # Lush stereo VBR (~38-48 kbps -> ~5.5-6.2 MB total across 48 stems)
TAIL_SEC = 5.5
STEM_NAMES = ("base", "cello", "violin", "flute", "horn", "harp")

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "stems"


# ---------------------------------------------------------------------------
# FluidSynth ctypes wrapper
# ---------------------------------------------------------------------------
class FluidSynthRenderer:
    def __init__(self, sf2_path: str = SF2_PATH, sample_rate: int = SAMPLE_RATE) -> None:
        self.lib = ctypes.CDLL("libfluidsynth.so.3")
        self._bind()
        self.sf2_path = sf2_path
        self.sample_rate = sample_rate

    def _bind(self) -> None:
        L = self.lib
        L.new_fluid_settings.restype = ctypes.c_void_p
        L.delete_fluid_settings.argtypes = [ctypes.c_void_p]
        L.fluid_settings_setnum.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_double]
        L.fluid_settings_setint.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
        L.new_fluid_synth.argtypes = [ctypes.c_void_p]
        L.new_fluid_synth.restype = ctypes.c_void_p
        L.delete_fluid_synth.argtypes = [ctypes.c_void_p]
        L.fluid_synth_sfload.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
        L.fluid_synth_sfload.restype = ctypes.c_int
        L.fluid_synth_program_change.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
        L.fluid_synth_noteon.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
        L.fluid_synth_noteoff.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
        L.fluid_synth_cc.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
        L.fluid_synth_write_float.argtypes = [
            ctypes.c_void_p,
            ctypes.c_int,
            ctypes.c_void_p,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_void_p,
            ctypes.c_int,
            ctypes.c_int,
        ]
        L.fluid_synth_set_reverb_on.argtypes = [ctypes.c_void_p, ctypes.c_int]
        L.fluid_synth_set_reverb.argtypes = [
            ctypes.c_void_p,
            ctypes.c_double,
            ctypes.c_double,
            ctypes.c_double,
            ctypes.c_double,
        ]
        L.fluid_synth_set_chorus_on.argtypes = [ctypes.c_void_p, ctypes.c_int]

    def render_events(
        self,
        channel_configs: Dict[int, Tuple[int, int, int, int]],
        # ch -> (program, pan[0-127], reverb_send[0-127], volume[0-127])
        events: List[Tuple[float, int, str, int, int]],
        # (time_sec, ch, 'on'|'off'|'cc', a, b)
        loop_samples: int,
        target_peak: float = 0.78,
    ) -> Tuple[array.array, array.array]:
        L = self.lib
        settings = L.new_fluid_settings()
        L.fluid_settings_setnum(settings, b"synth.sample-rate", float(self.sample_rate))
        L.fluid_settings_setnum(settings, b"synth.gain", 0.72)
        L.fluid_settings_setint(settings, b"synth.polyphony", 128)
        synth = L.new_fluid_synth(settings)
        sfid = L.fluid_synth_sfload(synth, self.sf2_path.encode("utf-8"), 1)
        if sfid < 0:
            raise RuntimeError(f"Failed to load SoundFont: {self.sf2_path}")

        # Warm intimate concert hall reverb built into stems; chorus disabled for clean loop wrapping
        L.fluid_synth_set_reverb_on(synth, 1)
        L.fluid_synth_set_reverb(synth, 0.62, 0.45, 0.85, 0.34)
        L.fluid_synth_set_chorus_on(synth, 0)

        for ch, (prog, pan, rev, vol) in channel_configs.items():
            L.fluid_synth_program_change(synth, ch, prog)
            L.fluid_synth_cc(synth, ch, 10, max(0, min(127, pan)))
            L.fluid_synth_cc(synth, ch, 91, max(0, min(127, rev)))
            L.fluid_synth_cc(synth, ch, 7, max(0, min(127, vol)))
            L.fluid_synth_cc(synth, ch, 11, 118)

        # Convert event times to exact sample offsets within [0, loop_samples + tail)
        tail_samples = int(round(TAIL_SEC * self.sample_rate))
        total_samples = loop_samples + tail_samples

        # Sort events cleanly: off/cc before on at identical sample
        order_rank = {"off": 0, "cc": 1, "on": 2}
        sample_events: List[Tuple[int, int, int, str, int, int]] = []
        for t_sec, ch, kind, a, b in events:
            s_idx = int(round(t_sec * self.sample_rate))
            if s_idx < 0:
                s_idx = 0
            if s_idx > total_samples - 64:
                s_idx = total_samples - 64
            sample_events.append((s_idx, order_rank.get(kind, 1), ch, kind, a, b))

        # Ensure sustain pedal is released right at loop end so tail decays naturally
        for ch in channel_configs:
            sample_events.append((loop_samples - 16, 1, ch, "cc", 64, 0))

        sample_events.sort(key=lambda e: (e[0], e[1]))

        out_l = array.array("f", [0.0]) * total_samples
        out_r = array.array("f", [0.0]) * total_samples

        pos = 0
        ev_idx = 0
        n_ev = len(sample_events)
        chunk_max = 4096
        buf_l = (ctypes.c_float * chunk_max)()
        buf_r = (ctypes.c_float * chunk_max)()

        while pos < total_samples:
            while ev_idx < n_ev and sample_events[ev_idx][0] <= pos:
                _, _, ch, kind, a, b = sample_events[ev_idx]
                if kind == "on":
                    L.fluid_synth_noteon(synth, ch, a, b)
                elif kind == "off":
                    L.fluid_synth_noteoff(synth, ch, a)
                elif kind == "cc":
                    L.fluid_synth_cc(synth, ch, a, b)
                ev_idx += 1

            next_ev = sample_events[ev_idx][0] if ev_idx < n_ev else total_samples
            step = min(chunk_max, next_ev - pos, total_samples - pos)
            if step <= 0:
                step = min(chunk_max, total_samples - pos)
            L.fluid_synth_write_float(synth, step, buf_l, 0, 1, buf_r, 0, 1)
            for i in range(step):
                out_l[pos + i] = buf_l[i]
                out_r[pos + i] = buf_r[i]
            pos += step

        L.delete_fluid_synth(synth)
        L.delete_fluid_settings(settings)

        # Seamless loop wrap-around: fold [loop_samples .. total_samples) back into [0 .. tail)
        loop_l = out_l[:loop_samples]
        loop_r = out_r[:loop_samples]
        fade_tail = min(tail_samples, loop_samples)
        for i in range(fade_tail):
            # Smooth fade-out at very end of tail so there's zero truncation step
            t_fade = 1.0
            if i > fade_tail - 2048:
                t_fade = (fade_tail - i) / 2048.0
            loop_l[i] += out_l[loop_samples + i] * t_fade
            loop_r[i] += out_r[loop_samples + i] * t_fade

        # Gentle DC blocker / warm 1-pole highpass (~24 Hz)
        hp_a = 0.995
        xl_prev = 0.0
        yl_prev = 0.0
        xr_prev = 0.0
        yr_prev = 0.0
        for i in range(loop_samples):
            xl = loop_l[i]
            yl = hp_a * (yl_prev + xl - xl_prev)
            xl_prev, yl_prev = xl, yl
            loop_l[i] = yl

            xr = loop_r[i]
            yr = hp_a * (yr_prev + xr - xr_prev)
            xr_prev, yr_prev = xr, yr
            loop_r[i] = yr

        # Micro-crossfade (4 ms) right at the seam [loop_samples-xfade .. loop_samples) to eliminate any click
        xfade = min(int(0.004 * self.sample_rate), loop_samples // 16)
        if xfade > 8:
            # Blend end tail slightly toward start sample continuity
            end_l = loop_l[loop_samples - 1]
            start_l = loop_l[0]
            end_r = loop_r[loop_samples - 1]
            start_r = loop_r[0]
            diff_l = start_l - end_l
            diff_r = start_r - end_r
            for i in range(xfade):
                w = 0.5 * (1.0 - math.cos(math.pi * (i + 1) / xfade))
                idx = loop_samples - xfade + i
                loop_l[idx] += diff_l * w * 0.5
                loop_r[idx] += diff_r * w * 0.5
                loop_l[i] -= diff_l * (1.0 - w) * 0.5
                loop_r[i] -= diff_r * (1.0 - w) * 0.5

        # Gentle soft-limiting & normalization to balanced target_peak
        peak = 0.0
        for i in range(loop_samples):
            al = abs(loop_l[i])
            ar = abs(loop_r[i])
            if al > peak:
                peak = al
            if ar > peak:
                peak = ar

        if peak > 1e-5:
            scale = target_peak / peak
            # Cap gain boost on very quiet stems so room noise isn't amplified
            scale = min(scale, 4.5)
            for i in range(loop_samples):
                # Warm tanh soft ceiling to keep peaks silky
                vl = loop_l[i] * scale
                vr = loop_r[i] * scale
                if abs(vl) > 0.88:
                    vl = 0.88 * math.tanh(vl / 0.88)
                if abs(vr) > 0.88:
                    vr = 0.88 * math.tanh(vr / 0.88)
                loop_l[i] = vl
                loop_r[i] = vr

        return loop_l, loop_r


def encode_ogg(
    left: array.array,
    right: array.array,
    out_path: Path,
    sample_rate: int = SAMPLE_RATE,
) -> int:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    n = len(left)
    with tempfile.TemporaryDirectory() as td:
        wav_path = Path(td) / "stem.wav"
        pcm = bytearray(n * 4)
        for i in range(n):
            li = max(-32767, min(32767, int(round(left[i] * 32767.0))))
            ri = max(-32767, min(32767, int(round(right[i] * 32767.0))))
            struct.pack_into("<hh", pcm, i * 4, li, ri)
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(pcm)

        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(wav_path),
                "-c:a",
                "libvorbis",
                "-q:a",
                VORBIS_QUALITY,
                str(out_path),
            ],
            check=True,
        )

    probe = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=duration_ts",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(out_path),
        ]
    ).decode().strip()
    return int(probe)


# ---------------------------------------------------------------------------
# Musical Helpers
# ---------------------------------------------------------------------------
NOTE_OFFSETS = {
    "Cb": -1, "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "Fb": 4,
    "E#": 5, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9,
    "A#": 10, "Bb": 10, "B": 11, "B#": 12,
}


def n(name: str) -> int:
    """Convert pitch name like 'C4', 'F#5', 'Bb3' to MIDI note number."""
    if len(name) >= 3 and name[1] in ("#", "b"):
        pc = name[:2]
        octv = int(name[2:])
    else:
        pc = name[0]
        octv = int(name[1:])
    return (octv + 1) * 12 + NOTE_OFFSETS[pc]


class StemBuilder:
    def __init__(self, sec_per_beat: float, loop_sec: float) -> None:
        self.spb = sec_per_beat
        self.loop_sec = loop_sec
        self.events: Dict[str, List[Tuple[float, int, str, int, int]]] = {
            name: [] for name in STEM_NAMES
        }

    def note(
        self,
        stem: str,
        ch: int,
        beat: float,
        dur_beats: float,
        midi: int,
        vel: int,
        micro_sec: float = 0.0,
    ) -> None:
        t0 = beat * self.spb + micro_sec
        t1 = (beat + max(0.06, dur_beats)) * self.spb + micro_sec
        if t0 < 0.0:
            t0 = 0.0
        # Notes starting cleanly inside the loop; note-off allowed slightly into tail for natural release
        if t0 >= self.loop_sec - 0.01:
            return
        t1 = min(t1, self.loop_sec + 1.5)
        vel = max(1, min(127, int(vel)))
        midi = max(21, min(108, int(midi)))
        self.events[stem].append((t0, ch, "on", midi, vel))
        self.events[stem].append((t1, ch, "off", midi, 0))

    def chord(
        self,
        stem: str,
        ch: int,
        beat: float,
        dur_beats: float,
        midis: Sequence[int],
        vel: int,
        roll_sec: float = 0.0,
    ) -> None:
        for idx, m in enumerate(midis):
            self.note(stem, ch, beat, dur_beats, m, vel, micro_sec=idx * roll_sec)

    def pedal(self, stem: str, ch: int, beat: float, down: bool) -> None:
        t = max(0.0, beat * self.spb)
        if t < self.loop_sec - 0.01:
            self.events[stem].append((t, ch, "cc", 64, 127 if down else 0))


# Channel presets per stem: (program, pan, reverb_send, volume)
# Stereo orchestral seating: Violin left, Flute center-left, Harp left-center, Piano center, Horn right-center, Cello right
STEM_CHANNELS: Dict[str, Dict[int, Tuple[int, int, int, int]]] = {
    "base": {
        0: (0, 64, 58, 114),   # Acoustic Grand Piano (center)
    },
    "cello": {
        0: (42, 86, 62, 112),  # Solo/Section Cello (right)
        1: (43, 92, 54, 90),   # Contrabass sub-octave warmth
        2: (49, 78, 72, 76),   # Slow Strings warm low cushion
    },
    "violin": {
        0: (40, 36, 68, 110),  # Singing Violin (left)
        1: (48, 44, 74, 82),   # Ensemble Strings warmth doubling
    },
    "flute": {
        0: (73, 50, 74, 108),  # Concert Flute (center-left)
        1: (71, 56, 68, 78),   # Warm Clarinet woodwind harmony
    },
    "horn": {
        0: (60, 82, 76, 104),  # French Horns (right-center)
    },
    "harp": {
        0: (46, 44, 74, 110),  # Orchestral Harp (left-center)
        1: (8, 52, 78, 86),    # Celesta crystalline upper sparkles
    },
}

# Balanced peak targets per stem so full-orchestra mix stays plush and never clips
STEM_PEAKS: Dict[str, float] = {
    "base": 0.72,
    "cello": 0.74,
    "violin": 0.72,
    "flute": 0.68,
    "horn": 0.68,
    "harp": 0.70,
}


@dataclass
class PieceSpec:
    id: str
    title: str
    composer: str
    meter: str
    bars: int
    beats_per_bar: float
    bpm: float


# ---------------------------------------------------------------------------
# 1. Prelude in C Major — J.S. Bach (BWV 846) — 8 bars, 4/4, 80 BPM (24.0s)
# ---------------------------------------------------------------------------
def build_bach_prelude() -> Tuple[PieceSpec, StemBuilder]:
    spec = PieceSpec("morning_prelude", "Prelude in C Major", "J.S. Bach · BWV 846", "4/4", 8, 4.0, 80.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # Iconic BWV 846 opening harmonic sequence, resolving smoothly on bar 8 (Dm7 -> G7) into bar 1 (C)
    chords = [
        # (n0, n1, n2, n3, n4) in authentic Bach arpeggio voicing
        [n("C4"), n("E4"), n("G4"), n("C5"), n("E5")],   # Bar 0: C
        [n("C4"), n("D4"), n("A4"), n("D5"), n("F5")],   # Bar 1: Dm7/C
        [n("B3"), n("D4"), n("G4"), n("D5"), n("F5")],   # Bar 2: G7/B
        [n("C4"), n("E4"), n("G4"), n("C5"), n("E5")],   # Bar 3: C
        [n("C4"), n("E4"), n("A4"), n("E5"), n("A5")],   # Bar 4: Am/C
        [n("C4"), n("D4"), n("F#4"), n("A4"), n("D5")],  # Bar 5: D7/C
        [n("B3"), n("D4"), n("G4"), n("D5"), n("G5")],   # Bar 6: G/B
        [n("B3"), n("D4"), n("G4"), n("B4"), n("F5")],   # Bar 7: G7/B -> resolves to C!
    ]
    bass_roots = [n("C3"), n("C3"), n("B2"), n("C3"), n("C3"), n("C3"), n("B2"), n("G2")]

    # Piano (base): authentic 16th-note BWV 846 broken-chord pattern with gentle phrasing
    pattern = [0, 1, 2, 3, 4, 2, 3, 4]
    for bar_i, ch_notes in enumerate(chords):
        b0 = bar_i * 4.0
        b.pedal("base", 0, b0, True)
        for half in (0, 1):
            for step_i, idx in enumerate(pattern):
                beat = b0 + half * 2.0 + step_i * 0.25
                vel = 74 if step_i == 0 else (66 if step_i == 1 else (62 if step_i == 4 else 56))
                dur = 1.85 if step_i < 2 else 0.75
                b.note("base", 0, beat, dur, ch_notes[idx], vel)
        b.pedal("base", 0, b0 + 3.85, False)

    # Cello + Contrabass: lush sustained bass foundation
    for bar_i, root in enumerate(bass_roots):
        b0 = bar_i * 4.0
        b.note("cello", 0, b0, 3.85, root, 76)
        b.note("cello", 1, b0, 3.85, root - 12, 66)
        b.note("cello", 2, b0, 3.85, chords[bar_i][1] - 12, 54)

    # Violin: Gounod-style soaring lyrical melody over BWV 846
    violin_melody = [
        (0.0, 3.8, "E5", 76),
        (4.0, 3.8, "F5", 78),
        (8.0, 3.8, "G5", 80),
        (12.0, 2.0, "E5", 76), (14.0, 1.8, "C5", 72),
        (16.0, 3.0, "A5", 84), (19.0, 0.9, "G5", 76),
        (20.0, 3.0, "F#5", 80), (23.0, 0.9, "A5", 76),
        (24.0, 3.8, "G5", 82),
        (28.0, 2.0, "F5", 78), (30.0, 1.8, "D5", 74),
    ]
    for bt, dur, pitch, vel in violin_melody:
        b.note("violin", 0, bt, dur, n(pitch), vel)
        b.note("violin", 1, bt, dur, n(pitch) - 12, vel - 22)

    # Flute: delicate upper-register Baroque counterpoint
    flute_notes = [
        (1.5, 1.5, "G5", 62), (3.0, 1.0, "C6", 66),
        (5.5, 2.2, "A5", 64),
        (9.5, 1.5, "B5", 66), (11.0, 1.0, "D6", 68),
        (13.5, 2.2, "G5", 62),
        (17.5, 1.5, "C6", 70), (19.0, 1.0, "B5", 66),
        (21.5, 2.2, "A5", 66),
        (25.5, 1.5, "B5", 68), (27.0, 1.0, "D6", 70),
        (29.5, 2.2, "B5", 64),
    ]
    for bt, dur, pitch, vel in flute_notes:
        b.note("flute", 0, bt, dur, n(pitch), vel)
        b.note("flute", 1, bt, dur, n(pitch) - 12, vel - 16)

    # French Horn: noble warm sustained fifths on phrase anchors
    horn_chords = [
        (0.0, 3.8, ["C4", "G4"], 66),
        (8.0, 3.8, ["D4", "G4"], 68),
        (12.0, 3.8, ["C4", "G4"], 66),
        (16.0, 3.8, ["C4", "A4"], 70),
        (20.0, 3.8, ["D4", "A4"], 70),
        (24.0, 3.8, ["D4", "G4"], 72),
        (28.0, 3.8, ["D4", "F4"], 68),
    ]
    for bt, dur, pitches, vel in horn_chords:
        b.chord("horn", 0, bt, dur, [n(p) for p in pitches], vel)

    # Harp + Celesta: sparkling crystalline highlights on offbeats
    for bar_i, ch_notes in enumerate(chords):
        b0 = bar_i * 4.0
        b.chord("harp", 0, b0 + 0.5, 2.0, [ch_notes[2], ch_notes[3], ch_notes[4]], 62, roll_sec=0.045)
        b.note("harp", 0, b0 + 2.5, 1.6, ch_notes[4] + 12, 58)
        b.note("harp", 1, b0 + 3.0, 1.4, ch_notes[3] + 12, 54)

    return spec, b


# ---------------------------------------------------------------------------
# 2. Gymnopédie No. 1 — Erik Satie — 12 bars, 3/4, 72 BPM (30.0s)
# ---------------------------------------------------------------------------
def build_satie_gymnopedie() -> Tuple[PieceSpec, StemBuilder]:
    spec = PieceSpec("gymnopedie_drift", "Gymnopédie No. 1", "Erik Satie", "3/4", 12, 3.0, 72.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # Authentic Gymnopédie No. 1 3/4 progression:
    # Bars 0-1: Gmaj7 - Dmaj7 iconic intro vamp
    # Bars 2-9: Iconic A melody over Gmaj7-Dmaj7-Gmaj7-Dmaj7-Gmaj7-Dmaj7-Gmaj7-Dmaj7
    # Bars 10-11: Serene Em7 - A7sus4 cadence returning smoothly to Gmaj7
    accomp = [
        ("G2", ["B3", "D4", "F#4"]),  # 0: Gmaj7
        ("D2", ["A3", "C#4", "F#4"]), # 1: Dmaj7
        ("G2", ["B3", "D4", "F#4"]),  # 2
        ("D2", ["A3", "C#4", "F#4"]), # 3
        ("G2", ["B3", "D4", "F#4"]),  # 4
        ("D2", ["A3", "C#4", "F#4"]), # 5
        ("G2", ["B3", "D4", "F#4"]),  # 6
        ("D2", ["A3", "C#4", "F#4"]), # 7
        ("F#2", ["A3", "C#4", "F#4"]),# 8: F#m7
        ("B2", ["A3", "D4", "F#4"]),  # 9: Bm7
        ("E2", ["G3", "B3", "D4"]),   # 10: Em7
        ("A2", ["G3", "B3", "D4", "E4"]),  # 11: A9sus4 -> Gmaj7
    ]

    for bar_i, (bass, chord_p) in enumerate(accomp):
        b0 = bar_i * 3.0
        b.pedal("base", 0, b0, True)
        b.note("base", 0, b0, 2.85, n(bass), 62)
        b.chord("base", 0, b0 + 1.0, 1.9, [n(p) for p in chord_p], 56, roll_sec=0.025)
        b.pedal("base", 0, b0 + 2.88, False)

    # Iconic Gymnopédie No. 1 melody (played gently on Piano RH + Violin)
    # Bar 2: rest - F#5 - A5 | Bar 3: G5 - F#5 - C#5 | Bar 4: B4 - C#5 - D5 | Bar 5: A4 (3 beats)
    # Bar 6: F#4 (3 beats) | Bar 7: F#4 (3 beats) | Bar 8: rest - F#5 - A5 | Bar 9: G5 - F#5 - C#5
    # Bar 10: B4 - C#5 - D5 | Bar 11: E5 - D5 - B4
    melody = [
        (7.0, 1.0, "F#5", 70), (8.0, 1.0, "A5", 74),
        (9.0, 1.0, "G5", 72), (10.0, 1.0, "F#5", 68), (11.0, 1.0, "C#5", 66),
        (12.0, 1.0, "B4", 66), (13.0, 1.0, "C#5", 68), (14.0, 1.0, "D5", 70),
        (15.0, 2.9, "A4", 66),
        (18.0, 2.9, "F#4", 62),
        (21.0, 2.8, "A4", 64),
        (25.0, 1.0, "F#5", 72), (26.0, 1.0, "A5", 76),
        (27.0, 1.0, "G5", 74), (28.0, 1.0, "F#5", 70), (29.0, 1.0, "C#5", 68),
        (30.0, 1.0, "B4", 68), (31.0, 1.0, "C#5", 70), (32.0, 1.0, "D5", 72),
        (33.0, 2.0, "E5", 70), (35.0, 0.95, "D5", 64),
    ]
    for bt, dur, pitch, vel in melody:
        b.note("base", 0, bt, dur, n(pitch), vel - 4)
        b.note("violin", 0, bt, dur + 0.15, n(pitch), vel)
        b.note("violin", 1, bt, dur + 0.2, n(pitch) - 12, vel - 24)

    # Cello: deep resonant 3-beat breathing bass
    for bar_i, (bass, chord_p) in enumerate(accomp):
        b0 = bar_i * 3.0
        b.note("cello", 0, b0, 2.9, n(bass) + 12, 72)
        b.note("cello", 1, b0, 2.9, n(bass), 62)
        b.note("cello", 2, b0 + 0.5, 2.4, n(chord_p[0]), 50)

    # Flute: floating Impressionist echoes & airy upper sighs
    flute_phrases = [
        (1.0, 2.0, "F#5", 54), (4.0, 2.0, "A5", 56),
        (15.5, 2.2, "C#5", 56), (18.5, 2.4, "D5", 58),
        (21.5, 2.4, "C#5", 56), (33.0, 2.8, "B5", 58),
    ]
    for bt, dur, pitch, vel in flute_phrases:
        b.note("flute", 0, bt, dur, n(pitch), vel)
        b.note("flute", 1, bt, dur, n(pitch) - 12, vel - 14)

    # Horn: warm velvety major-7th pads on alternating bars
    for bar_i in (0, 2, 4, 6, 8, 10):
        b0 = bar_i * 3.0
        chord_p = accomp[bar_i][1]
        b.chord("horn", 0, b0, 5.6, [n(chord_p[0]), n(chord_p[2])], 56)

    # Harp + Celesta: translucent rolled chords on beat 2
    for bar_i, (_, chord_p) in enumerate(accomp):
        b0 = bar_i * 3.0
        b.chord("harp", 0, b0 + 1.0, 2.0, [n(p) for p in chord_p], 58, roll_sec=0.055)
        if bar_i % 2 == 1:
            b.note("harp", 1, b0 + 2.0, 1.5, n(chord_p[-1]) + 12, 48)

    return spec, b


# ---------------------------------------------------------------------------
# 3. Nocturne, Op. 9 No. 2 — Frédéric Chopin — 8 bars, 12/8, 68 BPM (28.235s)
# ---------------------------------------------------------------------------
def build_chopin_nocturne() -> Tuple[PieceSpec, StemBuilder]:
    # 12/8 = 4 dotted-quarter beats per bar at 68 BPM -> 1 beat = 3 eighth notes (1/3 beat each)
    spec = PieceSpec("nocturne_velvet", "Nocturne, Op. 9 No. 2", "Frédéric Chopin", "12/8", 8, 4.0, 68.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # Authentic Chopin Op. 9 No. 2 Eb major harmonic progression (4 beats/bar, 3 eighths/beat)
    # Each beat: (bass_note, [mid_chord])
    beats_harm = [
        # Bar 0: Eb - G7/D - Cm - Cm/Bb
        ("Eb2", ["G3", "Bb3", "Eb4"]), ("D2", ["G3", "B3", "F4"]),
        ("C2", ["G3", "C4", "Eb4"]), ("Bb2", ["G3", "C4", "Eb4"]),
        # Bar 1: Ab - Abm - Eb - Eb
        ("Ab2", ["C4", "Eb4", "Ab4"]), ("Ab2", ["Cb4", "Eb4", "Ab4"]),
        ("Eb2", ["G3", "Bb3", "Eb4"]), ("Eb2", ["G3", "Bb3", "Eb4"]),
        # Bar 2: Fm7 - Bb7 - Eb - G7/D
        ("F2", ["Ab3", "C4", "Eb4"]), ("Bb2", ["Ab3", "D4", "F4"]),
        ("Eb2", ["G3", "Bb3", "Eb4"]), ("D2", ["G3", "B3", "F4"]),
        # Bar 3: Cm - Fm7 - Bb7 - Bb7
        ("C2", ["G3", "C4", "Eb4"]), ("F2", ["Ab3", "C4", "Eb4"]),
        ("Bb2", ["Ab3", "D4", "F4"]), ("Bb2", ["F3", "Ab3", "D4"]),
        # Bar 4: Eb - G7/D - Cm - Gm/Bb
        ("Eb2", ["G3", "Bb3", "Eb4"]), ("D2", ["G3", "B3", "F4"]),
        ("C2", ["G3", "C4", "Eb4"]), ("Bb2", ["G3", "Bb3", "D4"]),
        # Bar 5: Ab - Fm7 - Bb7 - Eb
        ("Ab2", ["C4", "Eb4", "Ab4"]), ("F2", ["Ab3", "C4", "Eb4"]),
        ("Bb2", ["Ab3", "D4", "F4"]), ("Eb2", ["G3", "Bb3", "Eb4"]),
        # Bar 6: Ab - Fm7 - Eb/Bb - Bb7
        ("Ab2", ["C4", "Eb4", "Ab4"]), ("F2", ["Ab3", "C4", "Eb4"]),
        ("Bb2", ["G3", "Bb3", "Eb4"]), ("Bb2", ["Ab3", "D4", "F4"]),
        # Bar 7: Eb - Ab/Eb - Eb - Bb7 (turnaround)
        ("Eb2", ["G3", "Bb3", "Eb4"]), ("Eb2", ["Ab3", "C4", "Eb4"]),
        ("Eb2", ["G3", "Bb3", "Eb4"]), ("Bb2", ["Ab3", "D4", "F4"]),
    ]

    for beat_i, (bass, ch_p) in enumerate(beats_harm):
        b.pedal("base", 0, beat_i, True)
        b.note("base", 0, beat_i, 0.9, n(bass), 64)
        b.chord("base", 0, beat_i + 1.0 / 3.0, 0.35, [n(p) for p in ch_p], 54)
        b.chord("base", 0, beat_i + 2.0 / 3.0, 0.35, [n(p) for p in ch_p], 50)
        b.pedal("base", 0, beat_i + 0.94, False)

    # Iconic lyrical Chopin Op. 9 No. 2 melody in Eb Major
    e = 1.0 / 3.0
    melody = [
        # Bar 0
        (0.0, 1.0, "G5", 76), (1.0, 2 * e, "F5", 72), (1.0 + 2 * e, e, "G5", 74),
        (2.0, 2 * e, "F5", 70), (2.0 + 2 * e, e, "Eb5", 68), (3.0, 1.0, "Bb4", 66),
        # Bar 1
        (4.0, 1.0, "G5", 78), (5.0, 2 * e, "C5", 70), (5.0 + 2 * e, e, "C6", 82),
        (6.0, 1.0, "Bb5", 78), (7.0, 2 * e, "Ab5", 74), (7.0 + 2 * e, e, "G5", 72),
        # Bar 2
        (8.0, 1.0, "F5", 74), (9.0, 2 * e, "G5", 76), (9.0 + 2 * e, e, "D5", 70),
        (10.0, 1.0, "Eb5", 74), (11.0, 1.0, "C5", 68),
        # Bar 3
        (12.0, 1.0, "Bb4", 68), (13.0, 1.0, "Ab4", 66),
        (14.0, 1.0, "G4", 66), (15.0, 2 * e, "F4", 64), (15.0 + 2 * e, e, "Bb4", 70),
        # Bar 4
        (16.0, 1.0, "G5", 80), (17.0, 2 * e, "F5", 74), (17.0 + 2 * e, e, "G5", 76),
        (18.0, 1.0, "Eb5", 74), (19.0, 1.0, "D5", 72),
        # Bar 5
        (20.0, 1.0, "C5", 74), (21.0, 2 * e, "C6", 84), (21.0 + 2 * e, e, "Bb5", 80),
        (22.0, 1.0, "Ab5", 76), (23.0, 1.0, "G5", 74),
        # Bar 6
        (24.0, 1.0, "Ab5", 78), (25.0, 2 * e, "G5", 76), (25.0 + 2 * e, e, "F5", 74),
        (26.0, 1.0, "Eb5", 76), (27.0, 2 * e, "D5", 74), (27.0 + 2 * e, e, "F5", 76),
        # Bar 7
        (28.0, 2.5, "Eb5", 76), (31.0, 2 * e, "D5", 68), (31.0 + 2 * e, e, "Bb4", 70),
    ]
    for bt, dur, pitch, vel in melody:
        b.note("base", 0, bt, dur + 0.08, n(pitch), vel)
        b.note("violin", 0, bt, dur + 0.12, n(pitch), vel)
        b.note("violin", 1, bt, dur + 0.15, n(pitch) - 12, vel - 24)

    # Cello: warm Romantic bass + lush tenor harmonic glue
    for bar_i in range(8):
        b0 = bar_i * 4.0
        bass0 = beats_harm[bar_i * 4][0]
        bass2 = beats_harm[bar_i * 4 + 2][0]
        b.note("cello", 0, b0, 1.95, n(bass0) + 12, 74)
        b.note("cello", 1, b0, 1.95, n(bass0), 62)
        b.note("cello", 0, b0 + 2.0, 1.95, n(bass2) + 12, 72)
        b.note("cello", 1, b0 + 2.0, 1.95, n(bass2), 60)
        b.note("cello", 2, b0, 3.85, n(beats_harm[bar_i * 4][1][0]), 52)

    # Flute: tender Romantic answering counter-melody
    flute_line = [
        (2.0, 1.8, "Bb5", 60), (6.0, 1.8, "Eb6", 62),
        (10.0, 1.8, "G5", 60), (14.0, 1.8, "F5", 58),
        (18.0, 1.8, "G5", 62), (22.0, 1.8, "F5", 62),
        (26.0, 1.8, "G5", 64), (29.0, 2.4, "G5", 60),
    ]
    for bt, dur, pitch, vel in flute_line:
        b.note("flute", 0, bt, dur, n(pitch), vel)
        b.note("flute", 1, bt, dur, n(pitch) - 12, vel - 14)

    # Horn: lush soft Eb-major brass cushions
    horn_pads = [
        (0.0, 3.8, ["Eb4", "Bb4"], 60),
        (4.0, 3.8, ["Eb4", "Ab4"], 62),
        (8.0, 3.8, ["F4", "Bb4"], 60),
        (12.0, 3.8, ["D4", "Bb4"], 60),
        (16.0, 3.8, ["Eb4", "Bb4"], 64),
        (20.0, 3.8, ["Eb4", "Ab4"], 64),
        (24.0, 3.8, ["F4", "Bb4"], 66),
        (28.0, 3.8, ["Eb4", "G4"], 62),
    ]
    for bt, dur, ps, vel in horn_pads:
        b.chord("horn", 0, bt, dur, [n(p) for p in ps], vel)

    # Harp + Celesta: gentle 12/8 flowing broken chords
    for bar_i in range(8):
        b0 = bar_i * 4.0
        ch0 = beats_harm[bar_i * 4][1]
        ch2 = beats_harm[bar_i * 4 + 2][1]
        b.chord("harp", 0, b0, 1.8, [n(p) + 12 for p in ch0], 56, roll_sec=0.06)
        b.chord("harp", 0, b0 + 2.0, 1.8, [n(p) + 12 for p in ch2], 54, roll_sec=0.06)
        b.note("harp", 1, b0 + 3.0, 1.2, n(ch2[-1]) + 12, 48)

    return spec, b


# ---------------------------------------------------------------------------
# 4. Canon in D — Johann Pachelbel — 8 bars, 4/4, 76 BPM (25.263s)
# ---------------------------------------------------------------------------
def build_pachelbel_canon() -> Tuple[PieceSpec, StemBuilder]:
    spec = PieceSpec("brandenburg_dialogue", "Canon in D", "Johann Pachelbel", "4/4", 8, 4.0, 76.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # 8-chord ground bass repeated twice (half note per chord -> 4 bars per cycle, 8 bars total)
    ground = [
        ("D3", ["D4", "F#4", "A4"]),
        ("A2", ["C#4", "E4", "A4"]),
        ("B2", ["D4", "F#4", "B4"]),
        ("F#2", ["C#4", "F#4", "A4"]),
        ("G2", ["D4", "G4", "B4"]),
        ("D2", ["D4", "F#4", "A4"]),
        ("G2", ["D4", "G4", "B4"]),
        ("A2", ["C#4", "E4", "A4"]),
    ]

    # Piano (base): warm Baroque continuo arpeggios over the iconic 8-chord progression (×2)
    for cyc in (0, 1):
        for ch_i, (bass, triad) in enumerate(ground):
            bt = cyc * 16.0 + ch_i * 2.0
            b.pedal("base", 0, bt, True)
            b.note("base", 0, bt, 1.9, n(bass), 70)
            arp = [n(triad[0]), n(triad[1]), n(triad[2]), n(triad[1])]
            for k, m in enumerate(arp):
                b.note("base", 0, bt + k * 0.5, 0.75, m, 60 if k == 0 else 54)
            b.pedal("base", 0, bt + 1.9, False)

    # Cello + Contrabass: the legendary Pachelbel ground bass
    for cyc in (0, 1):
        for ch_i, (bass, triad) in enumerate(ground):
            bt = cyc * 16.0 + ch_i * 2.0
            b.note("cello", 0, bt, 1.92, n(bass), 80)
            b.note("cello", 1, bt, 1.92, n(bass) - 12, 68)
            b.note("cello", 2, bt, 1.92, n(triad[0]), 54)

    # Violin: Cycle 1 = iconic singing half-note theme; Cycle 2 = iconic flowing eighth-note variation!
    violin_c1 = [
        (0.0, 1.95, "F#5"), (2.0, 1.95, "E5"), (4.0, 1.95, "D5"), (6.0, 1.95, "C#5"),
        (8.0, 1.95, "B4"), (10.0, 1.95, "A4"), (12.0, 1.95, "B4"), (14.0, 1.95, "C#5"),
    ]
    for bt, dur, p in violin_c1:
        b.note("violin", 0, bt, dur, n(p), 78)
        b.note("violin", 1, bt, dur, n(p) - 12, 56)

    violin_c2_eighths = [
        # Bar 4 (D - A)
        "D5", "F#5", "A5", "G5", "F#5", "D5", "F#5", "E5",
        # Bar 5 (Bm - F#m)
        "D5", "B4", "D5", "A5", "G5", "B5", "A5", "G5",
        # Bar 6 (G - D)
        "F#5", "D5", "E5", "C#6", "D6", "F#5", "A5", "A4",
        # Bar 7 (G - A)
        "B4", "G4", "A4", "F#4", "D4", "D5", "D5", "C#5",
    ]
    for i, p in enumerate(violin_c2_eighths):
        bt = 16.0 + i * 0.5
        vel = 80 if i % 4 == 0 else 72
        b.note("violin", 0, bt, 0.52, n(p), vel)
        if i % 2 == 0:
            b.note("violin", 1, bt, 0.95, n(p) - 12, 54)

    # Flute: True 2-bar canonic imitation! Follows Violin 4 beats later (wraps cleanly at loop!)
    canon_theme = [
        ("F#5", 2.0), ("E5", 2.0), ("D5", 2.0), ("C#5", 2.0),
        ("B4", 2.0), ("A4", 2.0), ("B4", 2.0), ("C#5", 2.0),
        ("D5", 1.0), ("C#5", 1.0), ("B4", 1.0), ("A4", 1.0),
        ("G4", 1.0), ("F#4", 1.0), ("G4", 1.0), ("E4", 1.0),
        ("D5", 2.0), ("F#5", 2.0), ("G5", 2.0), ("E5", 2.0),
    ]
    # Place Flute echoing softly in high octave/unison
    t_cur = 0.0
    for p, dur in canon_theme:
        if t_cur < 32.0:
            b.note("flute", 0, t_cur, dur * 0.96, n(p), 66)
            b.note("flute", 1, t_cur, dur * 0.96, n(p) - 12, 52)
        t_cur += dur

    # Horn: noble Baroque brass chords on each chord root/fifth
    for cyc in (0, 1):
        for ch_i, (_, triad) in enumerate(ground):
            bt = cyc * 16.0 + ch_i * 2.0
            b.chord("horn", 0, bt, 1.9, [n(triad[0]), n(triad[2])], 64 if cyc == 0 else 70)

    # Harp + Celesta: sparkling Baroque broken chords
    for cyc in (0, 1):
        for ch_i, (_, triad) in enumerate(ground):
            bt = cyc * 16.0 + ch_i * 2.0
            b.chord("harp", 0, bt + 0.25, 1.6, [n(p) for p in triad], 60, roll_sec=0.04)
            b.note("harp", 1, bt + 1.0, 1.1, n(triad[2]) + 12, 52)

    return spec, b


# ---------------------------------------------------------------------------
# 5. Swan Lake Waltz — P.I. Tchaikovsky — 16 bars, 3/4, 96 BPM (30.0s)
# ---------------------------------------------------------------------------
def build_tchaikovsky_waltz() -> Tuple[PieceSpec, StemBuilder]:
    spec = PieceSpec("valse_triste", "Swan Lake Waltz", "P.I. Tchaikovsky", "3/4", 16, 3.0, 96.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # Classic sweeping A Major Swan Lake Valse harmony (16 bars)
    waltz_bars = [
        ("A2", ["E3", "A3", "C#4"]),  # 0: A
        ("A2", ["E3", "A3", "C#4"]),  # 1: A
        ("E2", ["E3", "G#3", "B3"]),  # 2: E7
        ("E2", ["D3", "G#3", "B3"]),  # 3: E7
        ("A2", ["E3", "A3", "C#4"]),  # 4: A
        ("F#2", ["F#3", "A3", "C#4"]),# 5: F#m
        ("B2", ["F#3", "B3", "D4"]),  # 6: Bm
        ("E2", ["D3", "G#3", "B3"]),  # 7: E7
        ("A2", ["E3", "A3", "C#4"]),  # 8: A
        ("D2", ["F#3", "A3", "D4"]),  # 9: D
        ("B2", ["F#3", "B3", "D4"]),  # 10: Bm
        ("E2", ["E3", "G#3", "B3"]),  # 11: E
        ("C#2", ["E3", "A3", "C#4"]), # 12: A/C#
        ("D2", ["F#3", "A3", "D4"]),  # 13: D
        ("E2", ["E3", "G#3", "B3", "D4"]),  # 14: E7
        ("A2", ["E3", "A3", "C#4"]),  # 15: A
    ]

    # Piano (base): graceful Viennese waltz oom-pah-pah + singing top line
    for bar_i, (bass, ch_p) in enumerate(waltz_bars):
        b0 = bar_i * 3.0
        b.pedal("base", 0, b0, True)
        b.note("base", 0, b0, 1.0, n(bass), 72)
        b.chord("base", 0, b0 + 1.0, 0.75, [n(p) for p in ch_p], 58)
        b.chord("base", 0, b0 + 2.0, 0.75, [n(p) for p in ch_p], 54)
        b.pedal("base", 0, b0 + 2.85, False)

    # Sweeping Tchaikovsky Swan Lake Waltz iconic melody in A Major
    melody = [
        # Bars 0-3
        (0.0, 2.0, "E5", 78), (2.0, 1.0, "F#5", 74),
        (3.0, 1.5, "E5", 76), (4.5, 0.5, "C#5", 72), (5.0, 1.0, "A4", 72),
        (6.0, 2.0, "B4", 74), (8.0, 1.0, "C#5", 76),
        (9.0, 2.0, "D5", 78), (11.0, 1.0, "B4", 72),
        # Bars 4-7
        (12.0, 2.0, "C#5", 78), (14.0, 1.0, "E5", 80),
        (15.0, 2.0, "A5", 84), (17.0, 1.0, "F#5", 78),
        (18.0, 1.5, "D5", 76), (19.5, 0.5, "E5", 76), (20.0, 1.0, "F#5", 78),
        (21.0, 2.8, "E5", 80),
        # Bars 8-11: soaring high romantic phrase
        (24.0, 2.0, "A5", 86), (26.0, 1.0, "G#5", 80),
        (27.0, 2.0, "F#5", 82), (29.0, 1.0, "D5", 76),
        (30.0, 1.5, "F#5", 80), (31.5, 0.5, "E5", 76), (32.0, 1.0, "D5", 76),
        (33.0, 2.5, "B4", 76),
        # Bars 12-15: triumphant waltz cadence
        (36.0, 1.0, "C#5", 76), (37.0, 1.0, "E5", 80), (38.0, 1.0, "A5", 84),
        (39.0, 2.0, "F#5", 82), (41.0, 1.0, "D5", 76),
        (42.0, 1.5, "E5", 80), (43.5, 0.5, "D5", 76), (44.0, 1.0, "B4", 74),
        (45.0, 2.8, "A4", 76),
    ]
    for bt, dur, pitch, vel in melody:
        b.note("base", 0, bt, dur, n(pitch), vel - 6)
        b.note("violin", 0, bt, dur + 0.1, n(pitch), vel)
        b.note("violin", 1, bt, dur + 0.12, n(pitch) - 12, vel - 20)

    # Cello + Contrabass: rich waltz bass + sweeping bar-end counter-arches
    for bar_i, (bass, ch_p) in enumerate(waltz_bars):
        b0 = bar_i * 3.0
        b.note("cello", 0, b0, 2.85, n(bass) + 12, 76)
        b.note("cello", 1, b0, 1.8, n(bass), 68)
        b.note("cello", 2, b0 + 1.0, 1.8, n(ch_p[1]), 54)

    # Flute: sparkling Russian-ballet high filigree
    for bar_i, (_, ch_p) in enumerate(waltz_bars):
        b0 = bar_i * 3.0
        if bar_i % 2 == 0:
            b.note("flute", 0, b0 + 1.0, 1.0, n(ch_p[-1]) + 12, 62)
            b.note("flute", 0, b0 + 2.0, 1.0, n(ch_p[1]) + 12, 60)
        else:
            b.note("flute", 0, b0, 2.2, n(ch_p[-1]) + 12, 64)
            b.note("flute", 1, b0, 2.2, n(ch_p[0]) + 12, 52)

    # French Horn: heroic Romantic waltz chords on beat 1-2 & phrase swells
    for bar_i, (_, ch_p) in enumerate(waltz_bars):
        b0 = bar_i * 3.0
        if bar_i % 2 == 0:
            b.chord("horn", 0, b0, 2.6, [n(ch_p[0]), n(ch_p[-1])], 68)
        else:
            b.chord("horn", 0, b0 + 1.0, 1.6, [n(ch_p[1]), n(ch_p[-1])], 62)

    # Harp + Celesta: fairy-tale ballet harp rolls & sparkle
    for bar_i, (_, ch_p) in enumerate(waltz_bars):
        b0 = bar_i * 3.0
        b.chord("harp", 0, b0, 2.4, [n(p) + 12 for p in ch_p], 62, roll_sec=0.04)
        if bar_i % 4 in (1, 3):
            b.note("harp", 1, b0 + 2.0, 1.2, n(ch_p[-1]) + 24, 52)

    return spec, b


# ---------------------------------------------------------------------------
# 6. Moonlight Sonata, Mvt. I — L. van Beethoven — 8 bars, 12/8, 62 BPM (30.968s)
# ---------------------------------------------------------------------------
def build_beethoven_moonlight() -> Tuple[PieceSpec, StemBuilder]:
    # 12/8 = 4 triplet beats per bar at 62 BPM
    spec = PieceSpec("glassworks_pulse", "Moonlight Sonata, Mvt. I", "L. van Beethoven", "12/8", 8, 4.0, 62.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # Authentic Beethoven Op. 27 No. 2 Mvt. I opening in C# Minor (8 bars, looping seamlessly via G#7 -> C#m)
    bars_moon = [
        # (bass_octave_low, [4 triplet chords of 3 notes each])
        ("C#2", [["G#3", "C#4", "E4"]] * 4),                                   # Bar 0: C#m
        ("B1",  [["G#3", "C#4", "E4"]] * 4),                                   # Bar 1: C#m/B
        ("A1",  [["A3", "C#4", "E4"], ["A3", "C#4", "E4"], ["A3", "D4", "F#4"], ["A3", "D4", "F#4"]]),  # Bar 2: A -> D/A (Neapolitan!)
        ("G#1", [["G#3", "C4", "F#4"], ["G#3", "C#4", "E4"], ["G#3", "C#4", "D#4"], ["F#3", "C4", "D#4"]]), # Bar 3: G#7 sus/res
        ("C#2", [["E3", "G#3", "C#4"]] * 4),                                   # Bar 4: C#m (melody enters!)
        ("G#1", [["G#3", "D#4", "F#4"]] * 4),                                  # Bar 5: G#7
        ("C#2", [["G#3", "C#4", "E4"], ["G#3", "C#4", "E4"], ["A3", "C#4", "F#4"], ["A3", "C#4", "F#4"]]), # Bar 6: C#m -> F#m
        ("G#1", [["G#3", "C#4", "E4"], ["G#3", "C#4", "E4"], ["G#3", "C4", "D#4"], ["G#3", "C4", "D#4"]]), # Bar 7: Cad 6/4 -> G#7 -> C#m!
    ]

    e = 1.0 / 3.0
    for bar_i, (bass, trip_list) in enumerate(bars_moon):
        b0 = bar_i * 4.0
        b.pedal("base", 0, b0, True)
        # Deep solemn Beethoven octave bass
        b.note("base", 0, b0, 3.85, n(bass), 68)
        b.note("base", 0, b0, 3.85, n(bass) + 12, 64)
        for beat_i, triad in enumerate(trip_list):
            if beat_i == 2 and bar_i in (2, 3, 6, 7):
                b.pedal("base", 0, b0 + 1.95, False)
                b.pedal("base", 0, b0 + 2.0, True)
            for k, p in enumerate(triad):
                bt = b0 + beat_i + k * e
                vel = 52 if k == 0 else (56 if k == 1 else 58)
                b.note("base", 0, bt, 0.72, n(p), vel)
        b.pedal("base", 0, b0 + 3.9, False)

    # Iconic solemn dotted-rhythm Moonlight melody (enters gently bar 4, echoes bar 0)
    moon_melody = [
        # Bar 4: dotted-quarter G#4 + triplet G#4
        (16.0, 2.7, "G#4", 70), (18.75, 0.25, "G#4", 66), (19.0, 0.95, "G#4", 72),
        # Bar 5: G#4 -> A4 -> G#4
        (20.0, 2.7, "G#4", 74), (22.75, 0.25, "G#4", 68), (23.0, 0.95, "G#4", 74),
        # Bar 6: A4 -> A4 -> F#4
        (24.0, 2.0, "A4", 76), (26.0, 1.95, "A4", 74),
        # Bar 7: G#4 -> F#4 -> G#4 -> D#4
        (28.0, 1.0, "G#4", 74), (29.0, 1.0, "F#4", 70), (30.0, 1.0, "G#4", 72), (31.0, 0.95, "D#4", 66),
    ]
    for bt, dur, p, vel in moon_melody:
        b.note("base", 0, bt, dur, n(p) + 12, vel)

    # Violin: sings the solemn nocturne line across all 8 bars (gentle whisper bars 0-3, full bars 4-7)
    violin_moon = [
        (0.0, 3.8, "E5", 58),
        (4.0, 3.8, "E5", 56),
        (8.0, 2.0, "E5", 62), (10.0, 1.9, "F#5", 64),
        (12.0, 2.0, "E5", 60), (14.0, 1.9, "D#5", 58),
        (16.0, 2.7, "G#5", 72), (18.75, 0.25, "G#5", 66), (19.0, 0.95, "G#5", 72),
        (20.0, 2.7, "G#5", 74), (22.75, 0.25, "G#5", 68), (23.0, 0.95, "G#5", 74),
        (24.0, 2.0, "A5", 76), (26.0, 1.95, "A5", 74),
        (28.0, 1.0, "G#5", 74), (29.0, 1.0, "F#5", 70), (30.0, 1.0, "G#5", 72), (31.0, 0.95, "D#5", 66),
    ]
    for bt, dur, p, vel in violin_moon:
        b.note("violin", 0, bt, dur, n(p), vel)
        b.note("violin", 1, bt, dur, n(p) - 12, vel - 20)

    # Cello + Contrabass: solemn dark pedal foundation
    for bar_i, (bass, trip_list) in enumerate(bars_moon):
        b0 = bar_i * 4.0
        b.note("cello", 0, b0, 3.9, n(bass) + 12, 76)
        b.note("cello", 1, b0, 3.9, n(bass), 66)
        b.note("cello", 2, b0, 3.9, n(trip_list[0][0]), 54)

    # Flute: pale moonlit upper-register counter-sighs
    flute_moon = [
        (2.0, 1.9, "G#5", 52), (6.0, 1.9, "G#5", 52),
        (10.0, 1.9, "A5", 56), (14.0, 1.9, "G#5", 54),
        (18.0, 1.9, "C#6", 58), (22.0, 1.9, "B5", 58),
        (26.0, 1.9, "C#6", 60), (30.0, 1.9, "B5", 56),
    ]
    for bt, dur, p, vel in flute_moon:
        b.note("flute", 0, bt, dur, n(p), vel)
        b.note("flute", 1, bt, dur, n(p) - 12, vel - 14)

    # Horn: dark velvety C# minor nocturnal chords
    horn_moon = [
        (0.0, 3.85, ["C#4", "G#4"], 58),
        (4.0, 3.85, ["B3", "G#4"], 56),
        (8.0, 3.85, ["A3", "E4"], 60),
        (12.0, 3.85, ["G#3", "D#4"], 58),
        (16.0, 3.85, ["C#4", "G#4"], 62),
        (20.0, 3.85, ["G#3", "F#4"], 62),
        (24.0, 3.85, ["A3", "F#4"], 64),
        (28.0, 3.85, ["G#3", "D#4"], 60),
    ]
    for bt, dur, ps, vel in horn_moon:
        b.chord("horn", 0, bt, dur, [n(p) for p in ps], vel)

    # Harp + Celesta: sparse moonlit harmonics
    for bar_i, (_, trip_list) in enumerate(bars_moon):
        b0 = bar_i * 4.0
        b.chord("harp", 0, b0, 2.2, [n(p) + 12 for p in trip_list[0]], 54, roll_sec=0.06)
        b.note("harp", 1, b0 + 2.0, 1.8, n(trip_list[2][-1]) + 12, 48)

    return spec, b


# ---------------------------------------------------------------------------
# 7. Morning Mood — Edvard Grieg — 12 bars, 6/8, 84 BPM (25.714s)
# ---------------------------------------------------------------------------
def build_grieg_morning() -> Tuple[PieceSpec, StemBuilder]:
    # 6/8 pastoral: 3 quarter-pulse equivalents per bar at 84 BPM -> 2.143s/bar (dotted-quarter = 56 BPM!)
    spec = PieceSpec("pastoral_horizon", "Morning Mood", "Edvard Grieg", "6/8", 12, 3.0, 84.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    # 1 bar = 3.0 beats = 6 eighth notes (each eighth = 0.5 beat!)
    # Authentic Grieg Morning Mood sunrise progression in E Major (12 bars)
    grieg_harm = [
        ("E2", ["E3", "G#3", "B3"]),    # 0: E
        ("E2", ["E3", "G#3", "B3"]),    # 1: E
        ("E2", ["E3", "G#3", "B3"]),    # 2: E -> C#m
        ("B2", ["F#3", "B3", "D#4"]),   # 3: B7
        ("E2", ["E3", "G#3", "B3"]),    # 4: E
        ("E2", ["E3", "G#3", "B3"]),    # 5: E
        ("G#2", ["G#3", "B3", "D#4"]),  # 6: G#m
        ("C#2", ["G#3", "C#4", "E4"]),  # 7: C#m
        ("A2", ["E3", "A3", "C#4"]),    # 8: A
        ("F#2", ["F#3", "A3", "C#4"]),  # 9: F#m7
        ("B2", ["F#3", "B3", "D#4"]),   # 10: B7
        ("E2", ["E3", "G#3", "B3"]),    # 11: E (luminous sunrise resolution!)
    ]

    # Piano (base): warm sunlit pastoral 6/8 rolling accompaniment + iconic melody
    for bar_i, (bass, ch_p) in enumerate(grieg_harm):
        b0 = bar_i * 3.0
        b.pedal("base", 0, b0, True)
        b.note("base", 0, b0, 2.85, n(bass), 64)
        b.note("base", 0, b0 + 0.5, 1.2, n(ch_p[0]), 54)
        b.note("base", 0, b0 + 1.0, 1.2, n(ch_p[1]), 56)
        b.note("base", 0, b0 + 1.5, 1.2, n(ch_p[2]), 58)
        b.note("base", 0, b0 + 2.0, 1.0, n(ch_p[1]), 54)
        b.note("base", 0, b0 + 2.5, 0.8, n(ch_p[0]), 52)
        b.pedal("base", 0, b0 + 2.88, False)

    # Iconic Grieg Morning Mood pentatonic sunrise theme!
    # B4-G#4-F#4-E4-F#4-G#4 | B4-G#4-F#4-E4-F#4-G#4 | B4-G#4-B4-C#5-G#4-C#5 | B4-G#4-F#4-E4
    theme_bars = [
        # Bar 0 (Flute/Piano)
        [(0.0, 0.5, "B4"), (0.5, 0.5, "G#4"), (1.0, 0.5, "F#4"), (1.5, 0.5, "E4"), (2.0, 0.5, "F#4"), (2.5, 0.5, "G#4")],
        # Bar 1
        [(0.0, 0.5, "B4"), (0.5, 0.5, "G#4"), (1.0, 0.5, "F#4"), (1.5, 0.5, "E4"), (2.0, 0.25, "F#4"), (2.25, 0.25, "G#4"), (2.5, 0.25, "F#4"), (2.75, 0.25, "G#4")],
        # Bar 2
        [(0.0, 0.5, "B4"), (0.5, 0.5, "G#4"), (1.0, 0.5, "B4"), (1.5, 0.5, "C#5"), (2.0, 0.5, "G#4"), (2.5, 0.5, "C#5")],
        # Bar 3
        [(0.0, 0.5, "B4"), (0.5, 0.5, "G#4"), (1.0, 0.5, "F#4"), (1.5, 1.4, "E4")],
        # Bar 4 (octave brighter sunrise answer!)
        [(0.0, 0.5, "B5"), (0.5, 0.5, "G#5"), (1.0, 0.5, "F#5"), (1.5, 0.5, "E5"), (2.0, 0.5, "F#5"), (2.5, 0.5, "G#5")],
        # Bar 5
        [(0.0, 0.5, "B5"), (0.5, 0.5, "G#5"), (1.0, 0.5, "F#5"), (1.5, 0.5, "E5"), (2.0, 0.5, "F#5"), (2.5, 0.5, "G#5")],
        # Bar 6 (warm G#m lift)
        [(0.0, 0.5, "D#5"), (0.5, 0.5, "B4"), (1.0, 0.5, "A#4"), (1.5, 0.5, "G#4"), (2.0, 0.5, "B4"), (2.5, 0.5, "D#5")],
        # Bar 7 (C#m)
        [(0.0, 0.5, "E5"), (0.5, 0.5, "C#5"), (1.0, 0.5, "B4"), (1.5, 0.5, "G#4"), (2.0, 0.5, "C#5"), (2.5, 0.5, "E5")],
        # Bar 8 (A major glow)
        [(0.0, 0.5, "E5"), (0.5, 0.5, "C#5"), (1.0, 0.5, "B4"), (1.5, 0.5, "A4"), (2.0, 0.5, "B4"), (2.5, 0.5, "C#5")],
        # Bar 9 (F#m7)
        [(0.0, 0.5, "F#5"), (0.5, 0.5, "E5"), (1.0, 0.5, "C#5"), (1.5, 1.4, "A4")],
        # Bar 10 (B7 swell)
        [(0.0, 0.5, "B4"), (0.5, 0.5, "D#5"), (1.0, 0.5, "F#5"), (1.5, 0.5, "A5"), (2.0, 0.5, "G#5"), (2.5, 0.5, "F#5")],
        # Bar 11 (E major serene resolution)
        [(0.0, 2.8, "E5")],
    ]

    for bar_i, notes in enumerate(theme_bars):
        b0 = bar_i * 3.0
        for off, dur, p in notes:
            vel = 74 if off == 0.0 else 66
            b.note("base", 0, b0 + off, dur + 0.05, n(p), vel - 4)
            # Flute leads bars 0-3 and 8-11; Violin answers bars 4-11
            if bar_i < 4 or bar_i >= 8:
                b.note("flute", 0, b0 + off, dur + 0.08, n(p) + (12 if bar_i < 4 else 0), vel + 2)
                b.note("flute", 1, b0 + off, dur + 0.08, n(p), vel - 16)
            if bar_i >= 2:
                b.note("violin", 0, b0 + off, dur + 0.12, n(p), vel)
                b.note("violin", 1, b0 + off, dur + 0.15, n(p) - 12, vel - 22)

    # Cello + Contrabass: open-fifth pastoral drones
    for bar_i, (bass, ch_p) in enumerate(grieg_harm):
        b0 = bar_i * 3.0
        b.note("cello", 0, b0, 2.9, n(bass) + 12, 74)
        b.note("cello", 1, b0, 2.9, n(bass), 62)
        b.note("cello", 2, b0, 2.9, n(ch_p[2]), 52)

    # Horn: golden Alpine sunrise swells
    for bar_i, (_, ch_p) in enumerate(grieg_harm):
        if bar_i in (0, 2, 4, 6, 8, 10, 11):
            b0 = bar_i * 3.0
            b.chord("horn", 0, b0, 2.85, [n(ch_p[0]), n(ch_p[2])], 64 if bar_i < 8 else 72)

    # Harp + Celesta: sunlit morning dewdrop arpeggios
    for bar_i, (_, ch_p) in enumerate(grieg_harm):
        b0 = bar_i * 3.0
        b.chord("harp", 0, b0, 2.4, [n(p) + 12 for p in ch_p], 60, roll_sec=0.05)
        b.note("harp", 1, b0 + 1.5, 1.4, n(ch_p[2]) + 12, 52)

    return spec, b


# ---------------------------------------------------------------------------
# 8. Clair de Lune — Claude Debussy — 12 bars, 9/8, 66 BPM (32.727s)
# ---------------------------------------------------------------------------
def build_debussy_clair_de_lune() -> Tuple[PieceSpec, StemBuilder]:
    # 9/8 = 3 dotted-quarter beats per bar at 66 BPM -> 2.727s/bar -> 12 bars = 32.727s
    spec = PieceSpec("midnight_fantasia", "Clair de Lune", "Claude Debussy", "9/8", 12, 3.0, 66.0)
    spb = 60.0 / spec.bpm
    b = StemBuilder(spb, spec.bars * spec.beats_per_bar * spb)

    e = 1.0 / 3.0  # one eighth note in 9/8

    # Authentic opening of Debussy's Clair de Lune in Db Major (bars 0-7) + dreamy cadence (bars 8-11)
    # Piano right-hand iconic parallel thirds & floating moonlit phrases
    clair_rh = [
        # Bar 0: rest -> F5+Ab5 -> Db5+F5
        (1.0, 1.0, ["F5", "Ab5"], 62), (2.0, 1.0, ["Db5", "F5"], 60),
        # Bar 1: C5+Eb5 (tied) -> Db5+F5 -> C5+Eb5
        (3.0, 1.0 + e, ["C5", "Eb5"], 58), (4.0 + e, e, ["Db5", "F5"], 60), (4.0 + 2 * e, 1.0 + e, ["C5", "Eb5"], 56),
        # Bar 2: Bb4+Db5 -> C5+Eb5 -> Bb4+Db5 -> Ab4+C5
        (6.0, 2 * e, ["Bb4", "Db5"], 58), (6.0 + 2 * e, e, ["C5", "Eb5"], 60),
        (7.0, 2 * e, ["Bb4", "Db5"], 58), (7.0 + 2 * e, 1.0 + e, ["Ab4", "C5"], 56),
        # Bar 3: Bb4+Db5 -> Ab4+C5 -> Gb4+Bb4 -> F4+Ab4
        (9.0, 1.0, ["Bb4", "Db5"], 60), (10.0, 1.0, ["Gb4", "Bb4"], 58), (11.0, 1.0, ["F4", "Ab4"], 56),
        # Bar 4: Gb4+Bb4 -> F4+Ab4 -> Eb4+Gb4
        (12.0, 1.5, ["Gb4", "Bb4"], 60), (13.5, 0.5, ["F4", "Ab4"], 58), (14.0, 1.0, ["Eb4", "Gb4"], 56),
        # Bar 5: F4+Ab4 -> Eb4+Gb4 -> Db4+F4
        (15.0, 1.5, ["F4", "Ab4"], 60), (16.5, 0.5, ["Eb4", "Gb4"], 58), (17.0, 1.0, ["Db4", "F4"], 56),
        # Bar 6: Luminous rising arch (Ab5 -> Gb5 -> F5)
        (18.0, 1.0, ["F5", "Ab5"], 68), (19.0, 1.0, ["Eb5", "Gb5"], 66), (20.0, 1.0, ["Db5", "F5"], 64),
        # Bar 7: C5+Eb5 -> Db5+F5 -> Bb4+Db5
        (21.0, 1.0, ["C5", "Eb5"], 64), (22.0, 1.0, ["Db5", "F5"], 66), (23.0, 1.0, ["Bb4", "Db5"], 62),
        # Bar 8: Lush GbMaj7 bloom
        (24.0, 1.5, ["Db5", "F5", "Bb5"], 68), (25.5, 1.5, ["C5", "Eb5", "Ab5"], 66),
        # Bar 9: Fm7 -> Bbm7
        (27.0, 1.5, ["C5", "Eb5", "Ab5"], 64), (28.5, 1.5, ["Bb4", "Db5", "F5"], 62),
        # Bar 10: Ebm9 -> Ab13
        (30.0, 1.5, ["Bb4", "Db5", "F5"], 62), (31.5, 1.5, ["C5", "Eb5", "Gb5"], 60),
        # Bar 11: Serene DbMaj9 resolution into bar 0
        (33.0, 2.85, ["Db5", "Eb5", "F5", "Ab5"], 58),
    ]

    # Left-hand warm Debussy nocturnal chords per bar
    clair_lh = [
        ("Db3", ["F3", "Ab3"]),       # 0: Db
        ("Ab2", ["Eb3", "Ab3"]),      # 1: Ab/Db feel
        ("Bb2", ["Db3", "F3"]),       # 2: Bbm7
        ("Gb2", ["Bb2", "Db3"]),      # 3: GbMaj7
        ("Eb2", ["Gb2", "Bb2"]),      # 4: Ebm7
        ("Ab2", ["C3", "Eb3"]),       # 5: Ab7
        ("Db2", ["Ab2", "Db3", "F3"]),# 6: Db
        ("Bb2", ["F3", "Ab3", "Db4"]),# 7: Bbm7
        ("Gb2", ["Db3", "F3", "Bb3"]),# 8: GbMaj7
        ("F2",  ["C3", "Eb3", "Ab3"]),# 9: Fm7
        ("Eb2", ["Bb2", "Db3", "Gb3"]),# 10: Ebm9
        ("Db2", ["Ab2", "Db3", "F3"]),# 11: Db
    ]

    for bar_i, (bass, ch_p) in enumerate(clair_lh):
        b0 = bar_i * 3.0
        b.pedal("base", 0, b0, True)
        b.note("base", 0, b0, 2.85, n(bass), 58)
        for k, p in enumerate(ch_p):
            b.note("base", 0, b0 + (k + 1) * e, 2.2, n(p), 52)
        b.pedal("base", 0, b0 + 2.88, False)

    for bt, dur, ps, vel in clair_rh:
        b.chord("base", 0, bt, dur + 0.1, [n(p) for p in ps], vel, roll_sec=0.025)

    # Cello + Contrabass: velvety Impressionist pedal tones
    for bar_i, (bass, ch_p) in enumerate(clair_lh):
        b0 = bar_i * 3.0
        b.note("cello", 0, b0, 2.9, n(bass), 70)
        b.note("cello", 1, b0, 2.9, n(bass) - 12 if n(bass) >= 40 else n(bass), 60)
        b.note("cello", 2, b0, 2.9, n(ch_p[0]), 50)

    # Violin: silky muted Impressionist top voice singing the Clair de Lune line
    for bt, dur, ps, vel in clair_rh:
        top = ps[-1]
        b.note("violin", 0, bt, dur + 0.2, n(top), vel + 2)
        b.note("violin", 1, bt, dur + 0.25, n(ps[0]), vel - 20)

    # Flute: misty Debussy solo flute sighs
    flute_clair = [
        (1.0, 2.0, "Ab5", 54), (4.0, 2.0, "Eb5", 52),
        (7.0, 2.0, "Db5", 54), (10.0, 2.0, "Bb4", 52),
        (13.0, 2.0, "Bb5", 54), (16.0, 2.0, "Ab5", 54),
        (18.0, 2.5, "Ab5", 60), (21.0, 2.5, "F5", 58),
        (24.0, 2.5, "Bb5", 62), (27.0, 2.5, "Ab5", 60),
        (30.0, 2.5, "Gb5", 58), (33.0, 2.8, "F5", 56),
    ]
    for bt, dur, p, vel in flute_clair:
        b.note("flute", 0, bt, dur, n(p), vel)
        b.note("flute", 1, bt, dur, n(p) - 12, vel - 14)

    # Horn: distant warm moonlit swells
    for bar_i in (0, 2, 4, 6, 8, 10):
        b0 = bar_i * 3.0
        ch_p = clair_lh[bar_i][1]
        b.chord("horn", 0, b0, 5.5, [n(ch_p[0]) + 12, n(ch_p[-1]) + 12], 54)

    # Harp + Celesta: iconic Debussy shimmering moonlit arpeggios
    for bar_i, (_, ch_p) in enumerate(clair_lh):
        b0 = bar_i * 3.0
        arp_notes = [n(p) + 12 for p in ch_p] + [n(ch_p[0]) + 24]
        b.chord("harp", 0, b0 + 0.5, 2.3, arp_notes, 58, roll_sec=0.065)
        b.note("harp", 1, b0 + 2.0, 1.5, arp_notes[-1], 48)

    return spec, b


PIECE_BUILDERS = [
    build_bach_prelude,
    build_satie_gymnopedie,
    build_chopin_nocturne,
    build_pachelbel_canon,
    build_tchaikovsky_waltz,
    build_beethoven_moonlight,
    build_grieg_morning,
    build_debussy_clair_de_lune,
]


def main() -> None:
    if not os.path.exists(SF2_PATH):
        print(f"ERROR: SoundFont not found at {SF2_PATH}", file=sys.stderr)
        sys.exit(1)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    renderer = FluidSynthRenderer(SF2_PATH, SAMPLE_RATE)

    manifest: Dict[str, object] = {
        "engine": "layered-stems",
        "format": "ogg",
        "codec": "libvorbis",
        "sampleRate": SAMPLE_RATE,
        "stems": list(STEM_NAMES),
        "pieces": {},
    }
    pieces_manifest: Dict[str, object] = {}

    total_bytes = 0
    for builder in PIECE_BUILDERS:
        spec, score = builder()
        duration_sec = spec.bars * spec.beats_per_bar * (60.0 / spec.bpm)
        loop_samples = int(round(duration_sec * SAMPLE_RATE))
        exact_duration = loop_samples / float(SAMPLE_RATE)

        piece_dir = OUT_DIR / spec.id
        piece_dir.mkdir(parents=True, exist_ok=True)

        stem_urls: Dict[str, str] = {}
        decoded_lengths: List[int] = []

        print(f"Rendering {spec.id} ({spec.title} — {spec.composer}) [{spec.bars} bars, {spec.meter}, {spec.bpm} BPM, {exact_duration:.3f}s]...")
        for stem_name in STEM_NAMES:
            ch_cfg = STEM_CHANNELS[stem_name]
            evs = score.events[stem_name]
            left, right = renderer.render_events(
                ch_cfg,
                evs,
                loop_samples,
                target_peak=STEM_PEAKS[stem_name],
            )
            out_file = piece_dir / f"{stem_name}.ogg"
            ts_len = encode_ogg(left, right, out_file, SAMPLE_RATE)
            decoded_lengths.append(ts_len)
            sz = out_file.stat().st_size
            total_bytes += sz
            stem_urls[stem_name] = f"stems/{spec.id}/{stem_name}.ogg"

        if len(set(decoded_lengths)) != 1 or decoded_lengths[0] != loop_samples:
            raise RuntimeError(
                f"Sample length mismatch for {spec.id}: expected {loop_samples}, got {decoded_lengths}"
            )

        pieces_manifest[spec.id] = {
            "id": spec.id,
            "title": spec.title,
            "composer": spec.composer,
            "meter": spec.meter,
            "bars": spec.bars,
            "bpm": spec.bpm,
            "durationSec": round(exact_duration, 6),
            "samples": loop_samples,
            "stems": stem_urls,
        }
        print(f"  -> 6 stems locked at {loop_samples} samples ({exact_duration:.3f}s)")

    manifest["pieces"] = pieces_manifest
    manifest_path = OUT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(f"\nDone! Rendered {len(PIECE_BUILDERS) * len(STEM_NAMES)} stems.")
    print(f"Total stem size: {total_bytes / (1024 * 1024):.2f} MB ({total_bytes:,} bytes)")
    print(f"Manifest written to: {manifest_path}")


if __name__ == "__main__":
    main()
