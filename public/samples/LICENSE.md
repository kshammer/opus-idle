# Sampled Orchestra Prototype Audio Assets — Licensing Notice

## Current Prototype Provenance (Local A/B Evaluation Only)
The `.mp3` instrument samples in this directory (`public/samples/*.mp3`) were extracted for local A/B audio engine evaluation using `scripts/extract-samples.py` from the system SoundFont:

- **Source**: `/usr/share/sounds/sf2/TimGM6mb.sf2` (Tim Brechbill's General MIDI SoundFont)
- **License**: **GNU General Public License v2 (GPLv2)**

Because GPLv2 is a copyleft license, these prototype `.mp3` files are intended **strictly for internal evaluation and A/B listening tests** and must **NOT** be shipped verbatim in closed-source commercial App Store / Google Play Store releases.

## 1-for-1 Commercial Replacement Map (Before Store Release)
The `public/samples/manifest.json` contract (`instrument -> [{ file, rootMidi, loopStartSec, loopEndSec, isLooping }]`) is completely decoupled from the sample source. Before commercial distribution, replace these 23 `.mp3` files 1-for-1 with permissively licensed recordings:

| Opus Instrument | Prototype GM Source | Recommended Commercial Replacement | License |
| --- | --- | --- | --- |
| `piano` (`c3`, `c4`, `c5`) | GM 0 Piano 1 | **Versilian VSCO 2 Community Edition** — Upright / Grand Piano | **CC0 1.0 (Public Domain)** |
| `cello` (`c3`, `d4`) | GM 42 Cello | **VSCO 2 CE** — Solo/Section Cello Sustain | **CC0 1.0** |
| `violin` (`g4`, `e5`) | GM 40 Violin | **VSCO 2 CE** — Solo/Section Violin Sustain | **CC0 1.0** |
| `pizzicato` (`c4`, `c5`) | GM 45 Pizzicato | **VSCO 2 CE** — Violin & Cello Pizzicato | **CC0 1.0** |
| `contrabass` (`d2`, `c3`) | GM 43 Contrabass | **VSCO 2 CE** — Contrabass Sustain | **CC0 1.0** |
| `flute` (`c5`, `g5`) | GM 73 Flute | **VSCO 2 CE** — Concert Flute Sustain | **CC0 1.0** |
| `clarinet` (`c4`, `c5`) | GM 71 Clarinet | **VSCO 2 CE** — Bb Clarinet Sustain | **CC0 1.0** |
| `horn` (`f3`, `c4`) | GM 60 French Horns | **VSCO 2 CE** — French Horn Sustain | **CC0 1.0** |
| `harp` (`c4`, `c5`) | GM 46 Harp | **VSCO 2 CE** — Concert Harp Pluck | **CC0 1.0** |
| `celesta` (`c5`, `c6`) | GM 8 Celesta | **FluidR3_GM** / **VSCO 2 CE** — Glockenspiel / Celesta | **MIT** / **CC0 1.0** |
| `timpani` (`c3`) | GM 47 Timpani | **VSCO 2 CE** — Timpani Soft Mallet Hit | **CC0 1.0** |
| `woodblock` (`c5`) | GM 115 Wood Block | **VSCO 2 CE** — Percussion Woodblock | **CC0 1.0** |

No engine, sampler, or repertoire code changes are required when swapping in the CC0/MIT audio files — simply drop the replacement `.mp3` renders into `public/samples/` matching `manifest.json`.
