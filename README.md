# Opus — Cerebral Orchestra Idle

A calm, minimalist, music-theory incremental game built for **Android first** (with a clean path to iOS and Web) using **TypeScript + Vite + Svelte 5 + Capacitor 6**.

## Core Pillars
- **Calm, Zero-Motion-Sickness UI:** Editorial concert-program aesthetics (Warm Ivory & Dark Concert Hall themes), tabular numerals, and a static 16-step beat grid that evolves live with your active Musical Form.
- **Cerebral Music Math:** Transparent live formula (`Res/s = Base × Harmony × TempoEff × Clarity × EraMult × Boost`) balancing orchestra voices, 3:2 polyrhythms, BPM precision sweet spots, musical modes, and Acoustic Clarity (Brass Mud vs. Cello & Hall Acoustics).
- **Five Unlockable Orchestral Craft Systems:**
  1. **Acoustic Venues & Stereo Hall Reverb:** *Cedar Salon*, *Vienna Shoebox Hall*, and *Stone Vault* (orchestral stereo seating + procedural 4-tap early-reflections/FDN reverb).
  2. **Musical Forms:** *Strophic*, *Imitative Canon*, *Passacaglia*, and *Minimalist Phase* (rewiring live counterpoint, walking ground bass, and bar-by-bar phasing).
  3. **Principal Chairs & New Timbres:** *Contrabass 16'* (sawtooth sub-bass), *Chalumeau Clarinet* (odd-harmonic square reed), and *Celesta Bell-Plate* (2.756× metallic bell shimmer).
  4. **Conservatory Etudes & Encore Motifs:** 4 acoustic mastery studies unlocking permanent Conservatory bonuses and 4 toggleable musical ornaments (*Hemiola Spark*, *Stopped Horn Echo*, *Baroque Ornament*, *Contrapuntal Inversion*).
  5. **Expressive Articulations:** *Arco* (bowed), *Pizzicato* (plucked pitch/filter sweeps), and *Con Sordino* (muted nocturnal bridge-formant chamber timbre).
- **Real-Time Procedural Audio:** Muted-by-default Web Audio API synthesizer that layers every unlocked venue, form, chair, motif, and articulation in real time—while remaining 100% playable on mute.
- **Natural Check-In Loop:** Rehearse Movements over 1–4 hour cycles, schedule local offline reminders, and Premiere into new Musical Eras.
- **Ethical Monetization Architecture:** Optional rewarded 2× Rehearsal Boost + a single permanent "Concert Patron (Remove Ads + Permanent 2× Boost)" unlock, abstracted behind `src/services/monetization.ts` with a local dev-mode mock until Play Console / RevenueCat / AdMob IDs are configured.

## Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Start local web dev server
npm run check        # Run svelte-check + TypeScript typecheck
npm test             # Run Vitest unit tests
npm run build        # Build production web bundle (dist/)
npm run cap:sync     # Build web bundle and sync into android/
```

## Building Android Debug APK

```bash
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export ANDROID_HOME=~/Android/Sdk
npm run cap:sync
cd android && ./gradlew assembleDebug
```

The debug APK will be written to `android/app/build/outputs/apk/debug/app-debug.apk` and can be installed directly via `adb install`.
