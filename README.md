# Opus — Cerebral Orchestra Idle

A calm, minimalist, music-theory incremental game built for **Android first** (with a clean path to iOS and Web) using **TypeScript + Vite + Svelte 5 + Capacitor 6**.

## Core Pillars
- **Calm, Zero-Motion-Sickness UI:** Editorial concert-program aesthetics (Warm Ivory & Dark Concert Hall themes), tabular numerals, and a static 16-step beat grid.
- **Cerebral Music Math:** Transparent live formula (`Res/s = Base × Harmony × TempoEff × Clarity × EraMult × Boost`) balancing orchestra voices, 3:2 polyrhythms, BPM precision sweet spots, musical modes, and Acoustic Clarity (Brass Mud vs. Cello & Hall Acoustics).
- **Real-Time Procedural Audio:** Muted-by-default Web Audio API synthesizer that layers in unlocked instruments in sync with your chosen Key/Mode, Era progression, and BPM—while remaining 100% playable on mute.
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
