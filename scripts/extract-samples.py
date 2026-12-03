#!/usr/bin/env python3
"""
Extract clean, pitch-accurate orchestral instrument samples from TimGM6mb.sf2.

Parses SoundFont 2 (RIFF sfbk) chunks directly (phdr/pbag/pgen/inst/ibag/igen/shdr/sdta),
computes exact SF2 native MIDI pitch & loop regions, renders seamlessly unrolled
44.1 kHz PCM with cubic interpolation + SF2 filter/decay shaping, trims leading
silence, normalizes to -3 dBFS, and encodes lightweight .mp3 files via ffmpeg
alongside public/samples/manifest.json.
"""

from __future__ import annotations

import json
import math
import struct
import subprocess
import tempfile
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SF2_PATH = Path("/usr/share/sounds/sf2/TimGM6mb.sf2")
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "samples"
OUT_SR = 44100
TARGET_PEAK = 10.0 ** (-3.0 / 20.0)  # -3 dBFS (~0.7079)

# SF2 Generator IDs
GEN_MOD_LFO_TO_PITCH = 5
GEN_INITIAL_FILTER_FC = 8
GEN_MOD_ENV_TO_FILTER_FC = 11
GEN_DELAY_MOD_LFO = 21
GEN_FREQ_MOD_LFO = 22
GEN_DECAY_MOD_ENV = 28
GEN_SUSTAIN_MOD_ENV = 29
GEN_ATTACK_VOL_ENV = 34
GEN_DECAY_VOL_ENV = 36
GEN_SUSTAIN_VOL_ENV = 37
GEN_INSTRUMENT = 41
GEN_KEY_RANGE = 43
GEN_COARSE_TUNE = 51
GEN_FINE_TUNE = 52
GEN_SAMPLE_ID = 53
GEN_SAMPLE_MODES = 54
GEN_OVERRIDING_ROOT_KEY = 58


@dataclass
class SF2SampleHeader:
    name: str
    start: int
    end: int
    loop_start: int
    loop_end: int
    sample_rate: int
    original_pitch: int
    pitch_correction: int
    sample_link: int
    sample_type: int


@dataclass
class SF2Zone:
    inst_id: int
    inst_name: str
    key_lo: int
    key_hi: int
    sample: SF2SampleHeader
    gens: Dict[int, int]
    preset_gens: Dict[int, int]

    @property
    def root_key(self) -> int:
        ov = self.gens.get(GEN_OVERRIDING_ROOT_KEY, -1)
        if ov is not None and 0 <= ov <= 127:
            return ov
        return self.sample.original_pitch

    @property
    def native_midi(self) -> float:
        coarse = self.gens.get(GEN_COARSE_TUNE, 0) + self.preset_gens.get(GEN_COARSE_TUNE, 0)
        fine = self.gens.get(GEN_FINE_TUNE, 0) + self.preset_gens.get(GEN_FINE_TUNE, 0)
        corr = self.sample.pitch_correction
        return self.root_key - coarse - (fine + corr) / 100.0


@dataclass
class ExtractSpec:
    instrument: str
    filename: str
    gm_program: int
    target_midi: int
    duration_sec: float
    is_looping: bool
    preferred_inst_substring: Optional[str] = None
    decay_tau_sec: Optional[float] = None
    max_cutoff_hz: float = 9500.0
    min_cutoff_hz: Optional[float] = None
    vibrato_cents: float = 0.0
    vibrato_hz: float = 5.0
    vibrato_delay_sec: float = 0.35
    fade_in_ms: float = 2.0
    fade_out_ms: float = 220.0
    verify_pitch: bool = True


EXTRACT_SPECS: List[ExtractSpec] = [
    # Piano (GM 0) — 3 registers (C3, C4, C5)
    ExtractSpec("piano", "piano_c3.mp3", 0, 48, 2.45, False, decay_tau_sec=1.15, max_cutoff_hz=3200.0, min_cutoff_hz=680.0, fade_in_ms=1.0, fade_out_ms=260.0),
    ExtractSpec("piano", "piano_c4.mp3", 0, 60, 2.35, False, decay_tau_sec=1.00, max_cutoff_hz=3800.0, min_cutoff_hz=820.0, fade_in_ms=1.0, fade_out_ms=240.0),
    ExtractSpec("piano", "piano_c5.mp3", 0, 72, 2.00, False, decay_tau_sec=0.80, max_cutoff_hz=4600.0, min_cutoff_hz=1100.0, fade_in_ms=1.0, fade_out_ms=220.0),

    # Cello (GM 42) — 2 registers (C3, D4)
    ExtractSpec("cello", "cello_c3.mp3", 42, 48, 2.40, True, max_cutoff_hz=2600.0, min_cutoff_hz=1300.0, vibrato_cents=7.0, vibrato_hz=4.9, vibrato_delay_sec=0.35, fade_in_ms=12.0, fade_out_ms=260.0),
    ExtractSpec("cello", "cello_d4.mp3", 42, 62, 2.40, True, max_cutoff_hz=3100.0, min_cutoff_hz=1650.0, vibrato_cents=8.0, vibrato_hz=5.1, vibrato_delay_sec=0.32, fade_in_ms=12.0, fade_out_ms=260.0),

    # Violin (GM 48 Strings CLP0 — 1.2s–2.0s real acoustic bowed string loops instead of GM 40's 31-sample single-cycle buzz)
    ExtractSpec("violin", "violin_g4.mp3", 48, 67, 2.30, True, preferred_inst_substring="Strings CLP0", max_cutoff_hz=3600.0, min_cutoff_hz=2400.0, vibrato_cents=4.5, vibrato_hz=5.1, vibrato_delay_sec=0.35, fade_in_ms=26.0, fade_out_ms=260.0),
    ExtractSpec("violin", "violin_e5.mp3", 48, 76, 2.30, True, preferred_inst_substring="Strings CLP0", max_cutoff_hz=4000.0, min_cutoff_hz=2700.0, vibrato_cents=4.5, vibrato_hz=5.2, vibrato_delay_sec=0.32, fade_in_ms=26.0, fade_out_ms=260.0),

    # Pizzicato Strings (GM 45) — 2 registers (C4, C5)
    ExtractSpec("pizzicato", "pizzicato_c4.mp3", 45, 60, 0.72, False, decay_tau_sec=0.22, max_cutoff_hz=3800.0, min_cutoff_hz=900.0, fade_in_ms=0.8, fade_out_ms=120.0),
    ExtractSpec("pizzicato", "pizzicato_c5.mp3", 45, 72, 0.62, False, decay_tau_sec=0.18, max_cutoff_hz=4500.0, min_cutoff_hz=1200.0, fade_in_ms=0.8, fade_out_ms=100.0),

    # Contrabass (GM 43) — 2 registers (D2, C3)
    ExtractSpec("contrabass", "contrabass_d2.mp3", 43, 38, 2.40, True, max_cutoff_hz=1600.0, min_cutoff_hz=820.0, vibrato_cents=4.0, vibrato_hz=4.4, vibrato_delay_sec=0.45, fade_in_ms=16.0, fade_out_ms=260.0),
    ExtractSpec("contrabass", "contrabass_c3.mp3", 43, 48, 2.40, True, max_cutoff_hz=1900.0, min_cutoff_hz=960.0, vibrato_cents=5.0, vibrato_hz=4.5, vibrato_delay_sec=0.42, fade_in_ms=14.0, fade_out_ms=260.0),

    # Flute (GM 73) — 2 registers (C5, G5)
    ExtractSpec("flute", "flute_c5.mp3", 73, 72, 2.30, True, max_cutoff_hz=6200.0, min_cutoff_hz=4800.0, vibrato_cents=5.0, vibrato_hz=5.1, vibrato_delay_sec=0.38, fade_in_ms=10.0, fade_out_ms=240.0),
    ExtractSpec("flute", "flute_g5.mp3", 73, 79, 2.30, True, max_cutoff_hz=7000.0, min_cutoff_hz=5400.0, vibrato_cents=5.0, vibrato_hz=5.2, vibrato_delay_sec=0.36, fade_in_ms=10.0, fade_out_ms=240.0),

    # Clarinet (GM 71) — 2 registers (C4, C5)
    ExtractSpec("clarinet", "clarinet_c4.mp3", 71, 60, 2.30, True, max_cutoff_hz=2600.0, min_cutoff_hz=1450.0, vibrato_cents=4.0, vibrato_hz=4.8, vibrato_delay_sec=0.45, fade_in_ms=10.0, fade_out_ms=240.0),
    ExtractSpec("clarinet", "clarinet_c5.mp3", 71, 72, 2.30, True, max_cutoff_hz=3200.0, min_cutoff_hz=1850.0, vibrato_cents=4.0, vibrato_hz=4.9, vibrato_delay_sec=0.42, fade_in_ms=10.0, fade_out_ms=240.0),

    # French Horn (GM 60, Inst 'French Horns1' with rich 0.45s acoustic loops) — 2 registers (F3, C4)
    ExtractSpec("horn", "horn_f3.mp3", 60, 53, 2.40, True, preferred_inst_substring="French Horns1", max_cutoff_hz=2800.0, min_cutoff_hz=1600.0, fade_in_ms=14.0, fade_out_ms=260.0),
    ExtractSpec("horn", "horn_c4.mp3", 60, 60, 2.40, True, preferred_inst_substring="French Horns1", max_cutoff_hz=3200.0, min_cutoff_hz=1900.0, fade_in_ms=14.0, fade_out_ms=260.0),

    # Orchestral Harp (GM 46) — 2 registers (C4, C5)
    ExtractSpec("harp", "harp_c4.mp3", 46, 60, 2.00, False, decay_tau_sec=0.72, max_cutoff_hz=4800.0, min_cutoff_hz=1350.0, fade_in_ms=1.0, fade_out_ms=220.0),
    ExtractSpec("harp", "harp_c5.mp3", 46, 72, 1.80, False, decay_tau_sec=0.60, max_cutoff_hz=5600.0, min_cutoff_hz=1750.0, fade_in_ms=1.0, fade_out_ms=200.0),

    # Celesta (GM 8) — 2 registers (C5, C6)
    ExtractSpec("celesta", "celesta_c5.mp3", 8, 72, 1.80, False, decay_tau_sec=0.62, max_cutoff_hz=6800.0, min_cutoff_hz=2400.0, fade_in_ms=0.8, fade_out_ms=200.0),
    ExtractSpec("celesta", "celesta_c6.mp3", 8, 84, 1.50, False, decay_tau_sec=0.48, max_cutoff_hz=7800.0, min_cutoff_hz=3000.0, fade_in_ms=0.8, fade_out_ms=180.0),

    # Timpani (GM 47) — 1 zone (C3)
    ExtractSpec("timpani", "timpani_c3.mp3", 47, 48, 1.45, False, decay_tau_sec=0.46, max_cutoff_hz=1800.0, min_cutoff_hz=420.0, fade_in_ms=0.5, fade_out_ms=220.0, verify_pitch=False),

    # Woodblock (GM 115) — 1 zone (C5)
    ExtractSpec("woodblock", "woodblock_c5.mp3", 115, 72, 0.18, False, max_cutoff_hz=4200.0, min_cutoff_hz=2200.0, fade_in_ms=0.5, fade_out_ms=30.0, verify_pitch=False),
]


def parse_riff_chunks(buf: bytes, start: int, end: int) -> Dict[str, object]:
    pos = start
    chunks: Dict[str, object] = {}
    while pos + 8 <= end:
        cid = buf[pos : pos + 4].decode("ascii", "replace")
        size = struct.unpack_from("<I", buf, pos + 4)[0]
        cstart = pos + 8
        cend = cstart + size
        if cid == "LIST":
            ltype = buf[cstart : cstart + 4].decode("ascii", "replace")
            chunks[f"LIST:{ltype}"] = parse_riff_chunks(buf, cstart + 4, cend)
        else:
            chunks[cid] = (cstart, cend)
        pos = cend + (size % 2)
    return chunks


def read_records(buf: bytes, bounds: Tuple[int, int], fmt: str) -> List[tuple]:
    s, e = bounds
    sz = struct.calcsize(fmt)
    return [struct.unpack_from(fmt, buf, pos) for pos in range(s, e, sz)]


class SF2Reader:
    def __init__(self, path: Path):
        self.data = path.read_bytes()
        if self.data[:4] != b"RIFF" or self.data[8:12] != b"sfbk":
            raise ValueError(f"Not a valid SoundFont 2 file: {path}")

        root = parse_riff_chunks(self.data, 12, len(self.data))
        pdta = root["LIST:pdta"]
        sdta = root["LIST:sdta"]
        assert isinstance(pdta, dict) and isinstance(sdta, dict)
        self.smpl_start, self.smpl_end = sdta["smpl"]  # type: ignore[misc]

        self.phdrs = read_records(self.data, pdta["phdr"], "<20sHHHIII")  # type: ignore[arg-type]
        self.pbags = read_records(self.data, pdta["pbag"], "<HH")  # type: ignore[arg-type]
        self.pgens = read_records(self.data, pdta["pgen"], "<Hh")  # type: ignore[arg-type]
        self.insts = read_records(self.data, pdta["inst"], "<20sH")  # type: ignore[arg-type]
        self.ibags = read_records(self.data, pdta["ibag"], "<HH")  # type: ignore[arg-type]
        self.igens = read_records(self.data, pdta["igen"], "<Hh")  # type: ignore[arg-type]
        raw_shdrs = read_records(self.data, pdta["shdr"], "<20sIIIIIBbHH")  # type: ignore[arg-type]
        self.shdrs: List[SF2SampleHeader] = [
            SF2SampleHeader(
                name=r[0].split(b"\x00", 1)[0].decode("ascii", "replace"),
                start=r[1],
                end=r[2],
                loop_start=r[3],
                loop_end=r[4],
                sample_rate=r[5],
                original_pitch=r[6],
                pitch_correction=r[7],
                sample_link=r[8],
                sample_type=r[9],
            )
            for r in raw_shdrs
        ]

    def get_zones_for_preset(self, program: int, bank: int = 0) -> List[SF2Zone]:
        zones: List[SF2Zone] = []
        for i in range(len(self.phdrs) - 1):
            _, preset, pbank, pbag_idx, *_ = self.phdrs[i]
            if pbank != bank or preset != program:
                continue
            next_pbag = self.phdrs[i + 1][3]
            pglobal: Dict[int, int] = {}
            for b in range(pbag_idx, next_pbag):
                g_s, g_e = self.pbags[b][0], self.pbags[b + 1][0]
                g_map = dict(self.pgens[g_s:g_e])
                if GEN_INSTRUMENT not in g_map:
                    if b == pbag_idx:
                        pglobal = g_map
                    continue
                pmerged = {**pglobal, **g_map}
                inst_id = pmerged[GEN_INSTRUMENT]
                inst_name = self.insts[inst_id][0].split(b"\x00", 1)[0].decode("ascii", "replace")
                ib_s, ib_e = self.insts[inst_id][1], self.insts[inst_id + 1][1]
                iglobal: Dict[int, int] = {}
                for ib in range(ib_s, ib_e):
                    ig_s, ig_e = self.ibags[ib][0], self.ibags[ib + 1][0]
                    ig_map = dict(self.igens[ig_s:ig_e])
                    if GEN_SAMPLE_ID not in ig_map:
                        if ib == ib_s:
                            iglobal = ig_map
                        continue
                    imerged = {**iglobal, **ig_map}
                    sid = imerged[GEN_SAMPLE_ID]
                    kr = imerged.get(GEN_KEY_RANGE)
                    if kr is not None:
                        klo = kr & 0xFF
                        khi = (kr >> 8) & 0xFF
                    else:
                        klo, khi = 0, 127
                    zones.append(
                        SF2Zone(
                            inst_id=inst_id,
                            inst_name=inst_name,
                            key_lo=klo,
                            key_hi=khi,
                            sample=self.shdrs[sid],
                            gens=imerged,
                            preset_gens=pmerged,
                        )
                    )
        return zones

    def read_pcm_float(self, shdr: SF2SampleHeader) -> List[float]:
        count = shdr.end - shdr.start
        raw = struct.unpack_from(f"<{count}h", self.data, self.smpl_start + shdr.start * 2)
        return [v / 32768.0 for v in raw]


def select_zone(zones: List[SF2Zone], target_midi: int, preferred_inst: Optional[str]) -> SF2Zone:
    candidates = zones
    if preferred_inst:
        filtered = [z for z in zones if preferred_inst in z.inst_name]
        if filtered:
            candidates = filtered

    # Prefer zones whose key range contains target_midi
    in_range = [z for z in candidates if z.key_lo <= target_midi <= z.key_hi]
    if in_range:
        # Prefer the zone with longest loop/sample among matching key ranges
        in_range.sort(key=lambda z: (z.sample.end - z.sample.start), reverse=True)
        return in_range[0]

    # Fallback to nearest key range
    return min(
        candidates,
        key=lambda z: min(abs(target_midi - z.key_lo), abs(target_midi - z.key_hi)),
    )


def prepare_loop_buffer(pcm: List[float], lstart: int, lend: int) -> List[float]:
    """Crossfade the tail of long SF2 loops smoothly into loop start to eliminate seams."""
    loop_len = lend - lstart
    out = list(pcm)
    # Only crossfade multi-period long loops (> 2000 samples, e.g. Flute/Horn) where subtle timbre drift can exist.
    # Short single/multi-cycle SF2 loops are already phase-matched at the sample level.
    if loop_len > 2000 and lstart > 32 and lend <= len(out):
        xfade = min(384, loop_len // 10, lstart)
        for i in range(xfade):
            # t goes 0 -> 1 over the final xfade samples of the loop
            t = i / float(xfade)
            w_end = math.cos(t * math.pi * 0.5)
            w_start = math.sin(t * math.pi * 0.5)
            idx_end = lend - xfade + i
            idx_pre = lstart - xfade + i
            out[idx_end] = out[idx_end] * w_end + out[idx_pre] * w_start
    return out


def hermite_sample(buf: List[float], pos: float, lstart: int, lend: int, looping: bool) -> float:
    n = len(buf)
    i1 = int(math.floor(pos))
    frac = pos - i1
    loop_len = lend - lstart

    def get(idx: int) -> float:
        if looping and loop_len > 1 and idx >= lend:
            idx = lstart + ((idx - lstart) % loop_len)
        elif looping and loop_len > 1 and idx < lstart and i1 >= lstart:
            idx = lstart + ((idx - lstart) % loop_len)
        if idx < 0:
            return 0.0
        if idx >= n:
            return 0.0
        return buf[idx]

    y0 = get(i1 - 1)
    y1 = get(i1)
    y2 = get(i1 + 1)
    y3 = get(i1 + 2)

    c0 = y1
    c1 = 0.5 * (y2 - y0)
    c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3
    c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2)
    return ((c3 * frac + c2) * frac + c1) * frac + c0


def apply_dynamic_lowpass(samples: List[float], start_fc: float, end_fc: float, tau_sec: float) -> List[float]:
    """Gentle 2-pole resonant-free lowpass (cascaded 1-pole) with warm attack-to-sustain cutoff sweep."""
    y1 = 0.0
    y2 = 0.0
    out: List[float] = [0.0] * len(samples)
    inv_sr = 1.0 / OUT_SR
    two_pi = 2.0 * math.pi

    for i, x in enumerate(samples):
        t = i * inv_sr
        fc = end_fc + (start_fc - end_fc) * math.exp(-t / max(0.05, tau_sec))
        fc = max(120.0, min(OUT_SR * 0.42, fc))
        alpha = 1.0 - math.exp(-two_pi * fc * inv_sr)
        y1 += alpha * (x - y1)
        y2 += alpha * (y1 - y2)
        out[i] = y2
    return out


def render_zone(reader: SF2Reader, zone: SF2Zone, spec: ExtractSpec) -> Tuple[List[float], float, float]:
    shdr = zone.sample
    raw_pcm = reader.read_pcm_float(shdr)
    lstart = max(0, shdr.loop_start - shdr.start)
    lend = min(len(raw_pcm), shdr.loop_end - shdr.start)
    smode = zone.gens.get(GEN_SAMPLE_MODES, 0)
    has_loop = (smode in (1, 3)) and (lend - lstart >= 8)

    pcm = prepare_loop_buffer(raw_pcm, lstart, lend) if has_loop else raw_pcm

    native_midi = zone.native_midi
    pitch_ratio = 2.0 ** ((spec.target_midi - native_midi) / 12.0)
    base_step = (shdr.sample_rate / float(OUT_SR)) * pitch_ratio

    n_out = int(round(spec.duration_sec * OUT_SR))
    rendered: List[float] = [0.0] * n_out

    pos = 0.0
    loop_len = lend - lstart
    vib_cents = spec.vibrato_cents
    vib_hz = spec.vibrato_hz
    vib_delay = spec.vibrato_delay_sec
    inv_sr = 1.0 / OUT_SR

    for i in range(n_out):
        if not has_loop and pos >= len(pcm) - 1:
            break
        val = hermite_sample(pcm, pos, lstart, lend, has_loop)

        # Apply natural decay envelope for plucked/struck instruments
        t = i * inv_sr
        if spec.decay_tau_sec is not None:
            val *= math.exp(-t / spec.decay_tau_sec)

        rendered[i] = val

        # Advance sample phase with optional subtle acoustic vibrato on sustained strings/winds
        step = base_step
        if vib_cents > 0.0 and t > vib_delay:
            ramp = min(1.0, (t - vib_delay) / 0.35)
            cents = vib_cents * ramp * math.sin(2.0 * math.pi * vib_hz * (t - vib_delay))
            step = base_step * (2.0 ** (cents / 1200.0))

        pos += step
        if has_loop and pos >= lend:
            pos = lstart + ((pos - lstart) % loop_len)

    # Apply warm dynamic low-pass filter honoring acoustic brightness contour
    end_fc = spec.min_cutoff_hz if spec.min_cutoff_hz is not None else spec.max_cutoff_hz * 0.65
    tau_fc = spec.decay_tau_sec * 0.65 if spec.decay_tau_sec is not None else 0.45
    filtered = apply_dynamic_lowpass(rendered, spec.max_cutoff_hz, end_fc, tau_fc)

    # Remove DC offset
    mean = sum(filtered) / max(1, len(filtered))
    filtered = [x - mean for x in filtered]

    # Trim leading silence (below -52 dBFS relative to peak, preserving 1ms pre-attack)
    peak = max((abs(x) for x in filtered), default=0.0)
    if peak > 1e-6:
        thresh = peak * (10.0 ** (-52.0 / 20.0))
        first_idx = 0
        for idx, v in enumerate(filtered):
            if abs(v) >= thresh:
                first_idx = max(0, idx - int(0.001 * OUT_SR))
                break
        if first_idx > 0:
            filtered = filtered[first_idx:]

    # Trim trailing near-silence for one-shot woodblock if needed
    n_final = len(filtered)

    # Smooth fade-in (cosine) and fade-out tail (cosine) -> zero clicks/pops
    fade_in_n = min(n_final // 4, max(16, int(round(spec.fade_in_ms * 0.001 * OUT_SR))))
    for i in range(fade_in_n):
        w = 0.5 * (1.0 - math.cos(math.pi * i / float(fade_in_n)))
        filtered[i] *= w

    fade_out_n = min(n_final // 2, max(64, int(round(spec.fade_out_ms * 0.001 * OUT_SR))))
    for i in range(fade_out_n):
        idx = n_final - fade_out_n + i
        w = 0.5 * (1.0 + math.cos(math.pi * (i + 1) / float(fade_out_n)))
        filtered[idx] *= w

    # Normalize cleanly to -3 dBFS
    peak = max((abs(x) for x in filtered), default=0.0)
    if peak > 1e-6:
        scale = TARGET_PEAK / peak
        filtered = [max(-0.98, min(0.98, x * scale)) for x in filtered]

    if spec.is_looping and has_loop:
        loop_start_sec = round(max(0.08, (lstart / max(1e-6, base_step)) * inv_sr), 4)
        loop_end_sec = round(max(loop_start_sec + 0.15, (n_final - fade_out_n) * inv_sr), 4)
    else:
        loop_start_sec = 0.0
        loop_end_sec = 0.0

    return filtered, loop_start_sec, loop_end_sec


def verify_rendered_pitch(samples: List[float], target_midi: int) -> float:
    """Measure fundamental pitch in MIDI via autocorrelation around the expected period."""
    expected_hz = 440.0 * (2.0 ** ((target_midi - 69) / 12.0))
    expected_lag = OUT_SR / expected_hz
    # Take steady slice after strike/bow transient (450ms for long notes, or 1/3 in for short plucks)
    start = min(int(0.45 * OUT_SR), len(samples) // 3)
    window = samples[start : start + min(4096, len(samples) - start)]
    if len(window) < int(expected_lag * 3):
        return float(target_midi)

    lo_lag = max(8, int(round(expected_lag * 0.72)))
    hi_lag = min(len(window) // 2, int(round(expected_lag * 1.38)))
    m_len = min(1400, len(window) - hi_lag)
    if m_len < 64:
        return float(target_midi)

    best_lag = lo_lag
    best_corr = -1e18
    corrs: Dict[int, float] = {}
    for lag in range(lo_lag, hi_lag + 1):
        c = sum(window[i] * window[i + lag] for i in range(m_len))
        corrs[lag] = c
        if c > best_corr:
            best_corr = c
            best_lag = lag

    # Parabolic interpolation around best_lag for sub-sample precision
    refined_lag = float(best_lag)
    if best_lag - 1 in corrs and best_lag + 1 in corrs:
        y0, y1, y2 = corrs[best_lag - 1], corrs[best_lag], corrs[best_lag + 1]
        denom = y0 - 2.0 * y1 + y2
        if abs(denom) > 1e-12:
            refined_lag = best_lag + 0.5 * (y0 - y2) / denom

    measured_hz = OUT_SR / refined_lag
    return 69.0 + 12.0 * math.log2(measured_hz / 440.0)


def write_wav(path: Path, samples: List[float]) -> None:
    pcm16 = struct.pack(
        f"<{len(samples)}h",
        *(max(-32767, min(32767, int(round(x * 32767.0)))) for x in samples),
    )
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(OUT_SR)
        wf.writeframes(pcm16)


def encode_mp3(wav_path: Path, mp3_path: Path, bitrate: str = "128k") -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(wav_path),
            "-codec:a",
            "libmp3lame",
            "-b:a",
            bitrate,
            "-ac",
            "1",
            "-ar",
            str(OUT_SR),
            str(mp3_path),
        ],
        check=True,
    )


def main() -> None:
    if not SF2_PATH.exists():
        raise FileNotFoundError(f"SoundFont not found at {SF2_PATH}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    reader = SF2Reader(SF2_PATH)
    manifest: Dict[str, List[Dict[str, object]]] = {}

    total_bytes = 0
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for spec in EXTRACT_SPECS:
            zones = reader.get_zones_for_preset(spec.gm_program, bank=0)
            if not zones:
                raise RuntimeError(f"No SF2 zones found for GM program {spec.gm_program}")
            zone = select_zone(zones, spec.target_midi, spec.preferred_inst_substring)
            samples, loop_start_sec, loop_end_sec = render_zone(reader, zone, spec)

            if spec.verify_pitch:
                measured_midi = verify_rendered_pitch(samples, spec.target_midi)
                err = abs(measured_midi - spec.target_midi)
                status = f"pitch={measured_midi:.2f} (err={err:.2f}st)"
                if err > 0.35:
                    raise RuntimeError(
                        f"Pitch mismatch for {spec.filename}: target={spec.target_midi}, measured={measured_midi:.2f}"
                    )
            else:
                status = "percussive"

            wav_path = tmp / f"{spec.filename}.wav"
            mp3_path = OUT_DIR / spec.filename
            write_wav(wav_path, samples)
            encode_mp3(wav_path, mp3_path, bitrate="128k")
            sz = mp3_path.stat().st_size
            total_bytes += sz

            manifest.setdefault(spec.instrument, []).append(
                {
                    "file": spec.filename,
                    "rootMidi": spec.target_midi,
                    "loopStartSec": loop_start_sec,
                    "loopEndSec": loop_end_sec,
                    "isLooping": spec.is_looping,
                }
            )
            print(
                f"  {spec.instrument:11s} -> {spec.filename:20s} "
                f"src='{zone.sample.name:18s}' root={spec.target_midi:2d} "
                f"{status:26s} {sz/1024:5.1f} KB"
            )

    manifest_path = OUT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote {manifest_path} ({len(EXTRACT_SPECS)} samples, total {total_bytes/1024:.1f} KB)")


if __name__ == "__main__":
    main()
