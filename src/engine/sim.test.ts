import { describe, expect, it } from 'vitest';
import {
  BASE_OFFLINE_CAP_SEC,
  CHAIRS,
  CHAIR_ORDER,
  ERAS,
  FORMS,
  FORM_ORDER,
  HALLS,
  HALL_ORDER,
  MAX_AD_BOOST_SEC,
  MAX_BPM,
  MIN_BPM,
  MODES,
  REWARDED_BOOST_CHUNK_SEC,
  UPGRADES,
  VOICES,
  getFormVoiceSteps,
  getVoiceChair,
} from './data';
import {
  buyUpgrade,
  buyVoice,
  canPremiere,
  computeMetrics,
  createInitialState,
  deserializeState,
  formatDuration,
  formatNumber,
  getEraDef,
  getUpgradeCost,
  getVoiceCost,
  grantRewardedBoost,
  normalizeActiveChairs,
  normalizeUnlockedChairs,
  normalizeUnlockedForms,
  normalizeUnlockedHalls,
  premiere,
  serializeState,
  setForm,
  setHall,
  setMode,
  setTempo,
  simulateOffline,
  tick,
  toggleChair,
  unlockChair,
  unlockForm,
  unlockHall,
  unlockPatronPass,
} from './sim';

describe('Opus Simulation Engine', () => {
  it('creates valid initial state with schema v1 and safe defaults', () => {
    const state = createInitialState(1_700_000_000_000);
    expect(state.schemaVersion).toBe(1);
    expect(state.lastSavedAt).toBe(1_700_000_000_000);
    expect(state.voices.metronome).toBe(1);
    expect(state.voices.cello).toBe(0);
    expect(state.bpm).toBe(84);
    expect(state.mode).toBe('c_major');
    expect(state.form).toBe('strophic');
    expect(state.unlockedForms).toEqual(['strophic']);
    expect(state.hall).toBe('cedar_salon');
    expect(state.unlockedHalls).toEqual(['cedar_salon']);
    expect(state.unlockedChairs).toEqual([]);
    expect(state.activeChairs).toEqual([]);
    expect(state.patronUnlocked).toBe(false);
    expect(state.adBoostRemainingSec).toBe(0);

    const metrics = computeMetrics(state);
    expect(metrics.formId).toBe('strophic');
    expect(metrics.canonActive).toBe(false);
    expect(metrics.hallId).toBe('cedar_salon');
    expect(metrics.activeChairs).toEqual([]);
    expect(metrics.baseRate).toBeCloseTo(1.0, 6);
    expect(metrics.clarity).toBe(1);
    expect(metrics.clarityHint).toBeNull();
    expect(metrics.boostMult).toBe(1.0);
    expect(metrics.resPerSec).toBeCloseTo(
      metrics.baseRate *
        metrics.harmonyMult *
        metrics.tempoMult *
        metrics.clarity *
        metrics.eraMult *
        metrics.boostMult,
      10
    );
  });

  it('exposes music theory data on MODES and ERAS for procedural audio', () => {
    expect(MODES.c_major.tonicMidi).toBe(60);
    expect(MODES.d_dorian.scaleSemitones).toEqual([0, 2, 3, 5, 7, 9, 10, 12]);
    expect(ERAS).toHaveLength(4);
    for (const era of ERAS) {
      expect(era.chordProgression.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('handles voice and upgrade purchases, costs, and max level caps', () => {
    const state = createInitialState();
    const celloCost = getVoiceCost(state, 'cello');
    expect(celloCost).toBe(VOICES.cello.baseCost);
    expect(buyVoice(state, 'cello')).toBe(false);

    state.resonance = celloCost;
    expect(buyVoice(state, 'cello')).toBe(true);
    expect(state.voices.cello).toBe(1);
    expect(state.resonance).toBe(0);
    expect(getVoiceCost(state, 'cello')).toBeGreaterThan(celloCost);

    const precisionMax = UPGRADES.precision.maxLevel;
    state.resonance = 1e9;
    for (let i = 0; i < precisionMax; i++) {
      expect(buyUpgrade(state, 'precision')).toBe(true);
    }
    expect(state.upgrades.precision).toBe(precisionMax);
    expect(getUpgradeCost(state, 'precision')).toBe(Infinity);
    expect(buyUpgrade(state, 'precision')).toBe(false);
  });

  it('clamps tempo and ignores non-finite tempo or invalid mode', () => {
    const state = createInitialState();
    setTempo(state, 200);
    expect(state.bpm).toBe(MAX_BPM);
    setTempo(state, 20);
    expect(state.bpm).toBe(MIN_BPM);

    setTempo(state, NaN);
    expect(state.bpm).toBe(MIN_BPM);
    setTempo(state, Infinity);
    expect(state.bpm).toBe(MIN_BPM);
    setTempo(state, -Infinity);
    expect(state.bpm).toBe(MIN_BPM);

    setMode(state, 'd_dorian');
    expect(state.mode).toBe('d_dorian');
    // @ts-expect-error verifying runtime resilience against invalid mode
    setMode(state, 'nonexistent_mode');
    expect(state.mode).toBe('d_dorian');
  });

  it('models Brass Mud penalty and mitigation via Cello and Hall Acoustics', () => {
    const state = createInitialState();
    state.mode = 'd_dorian'; // neutral 1.0 clarityMult so mud is directly observable
    state.voices.horn = 4; // brassWeight = 12, groundingWeight = 0.3

    const muddy = computeMetrics(state);
    expect(muddy.brassMud).toBeGreaterThan(0);
    expect(muddy.clarity).toBeLessThan(1);
    expect(muddy.clarity).toBeGreaterThanOrEqual(0.4);
    expect(muddy.clarityHint).toContain('Brass Mud');

    // Mitigate with Cello + Acoustics
    state.voices.cello = 4; // +8.8 grounding
    state.upgrades.acoustics = 2; // +7.0 grounding -> total 16.1 >= 12
    const clean = computeMetrics(state);
    expect(clean.brassMud).toBe(0);
    expect(clean.clarity).toBe(1);
    expect(clean.clarityHint).toBeNull();
  });

  it('models Tempo Fatigue above optimalBpm and Precision mitigation', () => {
    const state = createInitialState();
    state.mode = 'd_dorian';
    setTempo(state, 130); // baseline optimalBpm is 92
    const fatigued = computeMetrics(state);
    expect(fatigued.optimalBpm).toBe(92);
    expect(fatigued.tempoFatigue).toBeGreaterThan(0);
    expect(fatigued.clarity).toBeLessThan(1);
    expect(fatigued.clarityHint).toContain('Tempo Fatigue');

    state.upgrades.precision = 5; // +40 BPM -> optimal 132 >= 130
    const steady = computeMetrics(state);
    expect(steady.optimalBpm).toBe(132);
    expect(steady.tempoFatigue).toBe(0);
    expect(steady.clarity).toBe(1);
    expect(steady.clarityHint).toBeNull();

    // F Lydian applies -8 BPM threshold offset
    state.mode = 'f_lydian';
    const lydian = computeMetrics(state);
    expect(lydian.optimalBpm).toBe(124);
    expect(lydian.tempoFatigue).toBeGreaterThan(0);
  });

  it('activates 3:2 Polyrhythm with Flute + Violin/Cello and boosts in D Dorian', () => {
    const state = createInitialState();
    state.voices.flute = 1;
    expect(computeMetrics(state).polyrhythmActive).toBe(false);

    state.voices.violin = 1;
    state.mode = 'c_major';
    const majorMetrics = computeMetrics(state);
    expect(majorMetrics.polyrhythmActive).toBe(true);

    state.mode = 'd_dorian';
    const dorianMetrics = computeMetrics(state);
    expect(dorianMetrics.polyrhythmActive).toBe(true);
    expect(dorianMetrics.harmonyMult).toBeGreaterThan(majorMetrics.harmonyMult);
  });

  it('computes Mastery rate, A Minor synergy, and secondsToFullMastery boundaries', () => {
    const state = createInitialState();
    const baseMetrics = computeMetrics(state);
    expect(baseMetrics.secondsToFullMastery).toBeGreaterThan(0);

    state.mode = 'a_minor';
    state.upgrades.dynamics = 2;
    state.voices.harp = 1;
    const fasterMetrics = computeMetrics(state);
    expect(fasterMetrics.masteryPerSec).toBeGreaterThan(baseMetrics.masteryPerSec);
    expect(fasterMetrics.secondsToFullMastery).toBeLessThan(baseMetrics.secondsToFullMastery);

    state.mastery = 100;
    expect(computeMetrics(state).secondsToFullMastery).toBe(0);

    // Zero rate edge case
    state.mastery = 50;
    state.voices.metronome = 0;
    // Note: computeMetrics defensively treats metronome min as 1, so masteryPerSec > 0 always in valid state
    expect(computeMetrics(state).secondsToFullMastery).toBeGreaterThan(0);
  });

  it('caps rewarded 2x boost at 12h and never stacks with Patron Pass', () => {
    const state = createInitialState();
    expect(computeMetrics(state).boostMult).toBe(1.0);

    // Invalid inputs do not change boost
    expect(grantRewardedBoost(state, -100)).toBe(0);
    expect(grantRewardedBoost(state, NaN)).toBe(0);
    expect(grantRewardedBoost(state, Infinity)).toBe(0);

    // 4 chunks of 4h = 16h, capped at 12h (43200s)
    grantRewardedBoost(state, REWARDED_BOOST_CHUNK_SEC);
    grantRewardedBoost(state, REWARDED_BOOST_CHUNK_SEC);
    grantRewardedBoost(state, REWARDED_BOOST_CHUNK_SEC);
    const total = grantRewardedBoost(state, REWARDED_BOOST_CHUNK_SEC);
    expect(total).toBe(MAX_AD_BOOST_SEC);
    expect(computeMetrics(state).boostMult).toBe(2.0);

    const boostedResPerSec = computeMetrics(state).resPerSec;

    // Unlocking Patron Pass while ad boost is active must NOT stack beyond 2x
    unlockPatronPass(state);
    expect(state.patronUnlocked).toBe(true);
    expect(computeMetrics(state).boostMult).toBe(2.0);
    expect(computeMetrics(state).resPerSec).toBeCloseTo(boostedResPerSec, 10);
  });

  it('guards tick against non-finite/non-positive dt and decrements ad boost only if not Patron', () => {
    const state = createInitialState();
    tick(state, 0);
    tick(state, -5);
    tick(state, NaN);
    tick(state, Infinity);
    expect(state.resonance).toBe(0);
    expect(state.mastery).toBe(0);

    grantRewardedBoost(state, 100);
    const rate2x = computeMetrics(state).resPerSec;
    tick(state, 40);
    expect(state.adBoostRemainingSec).toBe(60);
    expect(state.resonance).toBeCloseTo(rate2x * 40, 8);

    // Patron Pass preserves adBoostRemainingSec without draining it
    unlockPatronPass(state);
    tick(state, 30);
    expect(state.adBoostRemainingSec).toBe(60);
  });

  it('splits offline simulation accurately when rewarded boost expires mid-offline and respects offstage cap', () => {
    const state = createInitialState();
    const unboostedRate = computeMetrics(state).resPerSec;

    grantRewardedBoost(state, 1000);
    const boostedRate = computeMetrics(state).resPerSec;
    expect(boostedRate).toBeCloseTo(unboostedRate * 2, 10);

    // 2500s offline: 1000s at 2x + 1500s at 1x
    const summary = simulateOffline(state, 2500);
    expect(summary.requestedSeconds).toBe(2500);
    expect(summary.appliedSeconds).toBe(2500);
    expect(summary.capped).toBe(false);
    expect(summary.boostUsedSeconds).toBe(1000);
    expect(state.adBoostRemainingSec).toBe(0);
    expect(summary.resonanceGained).toBeCloseTo(boostedRate * 1000 + unboostedRate * 1500, 6);

    // Offline cap: 12h base -> 24h at offstage maxLevel 6
    const cappedSummary = simulateOffline(state, 100_000);
    expect(cappedSummary.appliedSeconds).toBe(BASE_OFFLINE_CAP_SEC);
    expect(cappedSummary.capped).toBe(true);
    expect(cappedSummary.hitFullMastery).toBe(true);
    expect(cappedSummary.masteryAfter).toBe(100);

    state.upgrades.offstage = UPGRADES.offstage.maxLevel;
    expect(computeMetrics(state).offlineCapSec).toBe(86_400);
    const extendedSummary = simulateOffline(state, 100_000);
    expect(extendedSummary.appliedSeconds).toBe(86_400);
    expect(extendedSummary.capped).toBe(true);
    expect(extendedSummary.hitFullMastery).toBe(false); // already at 100% before

    // Invalid offline durations
    const badOffline = simulateOffline(state, -10);
    expect(badOffline.appliedSeconds).toBe(0);
    expect(badOffline.resonanceGained).toBe(0);
  });

  it('supports Premiere prestige across all 4 Eras and Encore scaling past Era IV', () => {
    const state = createInitialState();
    expect(canPremiere(state)).toBe(false);
    expect(premiere(state)).toBeNull();

    grantRewardedBoost(state, 3600);
    state.patronUnlocked = true;

    // Progress through Eras I -> II -> III -> IV -> Encore I
    for (let expectedEra = 0; expectedEra < 5; expectedEra++) {
      expect(state.eraIndex).toBe(expectedEra);
      state.mastery = 100;
      state.runResonance = 100_000;
      state.voices.cello = 5;
      state.upgrades.baton = 2; // +30% Acclaim

      const preview = computeMetrics(state).acclaimPreview;
      expect(preview).toBeGreaterThanOrEqual(3);

      const res = premiere(state);
      expect(res).not.toBeNull();
      expect(res!.acclaimGained).toBe(preview);
      expect(res!.previousEraIndex).toBe(expectedEra);
      expect(res!.newEraIndex).toBe(expectedEra + 1);
      expect(res!.isEncore).toBe(expectedEra + 1 >= ERAS.length);

      // Run state resets, permanent state persists
      expect(state.resonance).toBe(0);
      expect(state.runResonance).toBe(0);
      expect(state.mastery).toBe(0);
      expect(state.voices.metronome).toBe(1);
      expect(state.voices.cello).toBe(0);
      expect(state.upgrades.baton).toBe(0);
      expect(state.patronUnlocked).toBe(true);
      expect(state.adBoostRemainingSec).toBe(3600);
    }

    const encoreMetrics = computeMetrics(state);
    expect(encoreMetrics.isEncore).toBe(true);
    expect(encoreMetrics.era.baseMult).toBeGreaterThan(ERAS[3].baseMult);
  });

  it('serializes and deserializes cleanly and recovers from corrupt JSON', () => {
    const state = createInitialState(1000);
    state.theme = 'concert';
    state.soundEnabled = true;
    state.patronUnlocked = true;
    state.adBoostRemainingSec = 7200;
    state.resonance = 1234.5;
    state.runResonance = 1234.5;
    state.totalResonance = 9999;
    state.acclaim = 12;
    state.eraIndex = 2;
    state.premieres = 2;
    state.bpm = 112;
    state.mode = 'f_lydian';
    state.voices.violin = 4;
    state.upgrades.counterpoint = 3;

    const json = serializeState(state, 2000);
    const restored = deserializeState(json, 3000);
    expect(restored).toEqual({ ...state, lastSavedAt: 2000 });

    // Corrupt / malformed inputs never throw
    for (const bad of [null, '', '{broken', '123', '[]', '"hello"', 'null']) {
      const fallback = deserializeState(bad, 5000);
      expect(fallback.schemaVersion).toBe(1);
      expect(fallback.lastSavedAt).toBe(5000);
      expect(fallback.voices.metronome).toBe(1);
    }

    // Out-of-range fields are sanitized
    const dirty = JSON.stringify({
      schemaVersion: 99,
      theme: 'neon',
      mode: 'phrygian',
      bpm: 999,
      eraIndex: 999_999,
      mastery: 150,
      adBoostRemainingSec: 999_999,
      resonance: -50,
      voices: { metronome: 0, cello: -3 },
      upgrades: { precision: 999 },
    });
    const sanitized = deserializeState(dirty, 6000);
    expect(sanitized.schemaVersion).toBe(1);
    expect(sanitized.theme).toBe('ivory');
    expect(sanitized.mode).toBe('c_major');
    expect(sanitized.bpm).toBe(MAX_BPM);
    expect(sanitized.eraIndex).toBe(10_000);
    expect(sanitized.mastery).toBe(100);
    expect(sanitized.adBoostRemainingSec).toBe(MAX_AD_BOOST_SEC);
    expect(sanitized.resonance).toBe(0);
    expect(sanitized.voices.metronome).toBe(1);
    expect(sanitized.voices.cello).toBe(0);
    expect(sanitized.upgrades.precision).toBe(UPGRADES.precision.maxLevel);

    // Encore numeral fallback for > 3999
    const hugeEncore = getEraDef(4003);
    expect(hugeEncore.isEncore).toBe(true);
    expect(hugeEncore.era.roman).toBe('E-4000');
  });

  it('formats numbers and durations cleanly across edge cases', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(4.5)).toBe('4.50');
    expect(formatNumber(42.34)).toBe('42.3');
    expect(formatNumber(999.9)).toBe('999');
    expect(formatNumber(1500)).toBe('1.50K');
    expect(formatNumber(2_500_000)).toBe('2.50M');
    expect(formatNumber(NaN)).toBe('0');
    expect(formatNumber(Infinity)).toBe('0');

    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(-10)).toBe('0s');
    expect(formatDuration(NaN)).toBe('0s');
    expect(formatDuration(Infinity)).toBe('∞');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(90)).toBe('1m 30s');
    expect(formatDuration(120)).toBe('2m');
    expect(formatDuration(3600)).toBe('1h');
    expect(formatDuration(3665)).toBe('1h 1m');
  });

  it('unlocks and switches acoustic venues with cost, ownership, and fallback guards', () => {
    expect(HALL_ORDER).toEqual(['cedar_salon', 'vienna_hall', 'stone_vault']);
    const state = createInitialState();

    // Cannot select locked venue or re-unlock Cedar Salon
    expect(setHall(state, 'vienna_hall')).toBe(false);
    expect(state.hall).toBe('cedar_salon');
    expect(unlockHall(state, 'cedar_salon')).toBe(false);

    // Cannot unlock without sufficient Resonance
    state.resonance = HALLS.vienna_hall.unlockCost - 1;
    expect(unlockHall(state, 'vienna_hall')).toBe(false);
    expect(state.unlockedHalls).toEqual(['cedar_salon']);

    // Unlocking deducts cost, adds to unlockedHalls, and auto-selects
    state.resonance = HALLS.vienna_hall.unlockCost + 250;
    expect(unlockHall(state, 'vienna_hall')).toBe(true);
    expect(state.resonance).toBe(250);
    expect(state.unlockedHalls).toEqual(['cedar_salon', 'vienna_hall']);
    expect(state.hall).toBe('vienna_hall');

    // Re-unlocking does not charge again
    state.resonance = 5000;
    expect(unlockHall(state, 'vienna_hall')).toBe(false);
    expect(state.resonance).toBe(5000);

    // Switching between unlocked venues works; invalid IDs rejected
    expect(setHall(state, 'cedar_salon')).toBe(true);
    expect(state.hall).toBe('cedar_salon');
    expect(setHall(state, 'vienna_hall')).toBe(true);
    expect(state.hall).toBe('vienna_hall');
    // @ts-expect-error verifying runtime resilience against invalid hall id
    expect(setHall(state, 'royal_albert')).toBe(false);
    // @ts-expect-error verifying runtime resilience against invalid hall id
    expect(unlockHall(state, 'royal_albert')).toBe(false);

    // Locked hall forced on state falls back to cedar_salon in computeMetrics
    state.hall = 'stone_vault';
    expect(computeMetrics(state).hallId).toBe('cedar_salon');
  });

  it('models Vienna Shoebox Hall and Stone Vault acoustic trade-offs and Premiere persistence', () => {
    const base = createInitialState();
    base.mode = 'd_dorian'; // neutral 1.0 clarityMult
    base.voices.cello = 1;
    base.voices.violin = 1;
    base.voices.flute = 1;
    base.voices.horn = 2; // raw brassWeight = 6.0, grounding = 0.3 + 2.2 + 1.1 + 0.9 = 4.5
    base.resonance = 50_000;

    const salonMetrics = computeMetrics(base);
    expect(salonMetrics.hallId).toBe('cedar_salon');
    expect(salonMetrics.optimalBpm).toBe(92);
    expect(salonMetrics.brassWeight).toBeCloseTo(6.0, 6);
    expect(salonMetrics.brassMud).toBeGreaterThan(0);

    // Vienna Shoebox Hall: +12% Harmony (+0.4 cap), -15% Brass, +5% Mastery, -4 BPM
    const vienna = structuredClone(base);
    expect(unlockHall(vienna, 'vienna_hall')).toBe(true);
    const viennaMetrics = computeMetrics(vienna);
    expect(viennaMetrics.hallId).toBe('vienna_hall');
    expect(viennaMetrics.optimalBpm).toBe(88);
    expect(viennaMetrics.brassWeight).toBeCloseTo(6.0 * 0.85, 6);
    expect(viennaMetrics.brassMud).toBeLessThan(salonMetrics.brassMud);
    expect(viennaMetrics.harmonyMult).toBeGreaterThan(salonMetrics.harmonyMult);
    expect(viennaMetrics.masteryPerSec).toBeGreaterThan(salonMetrics.masteryPerSec);

    // Verify Harmony cap expansion (+0.4 in Vienna, +0.6 in Stone Vault)
    const cappedTest = createInitialState();
    cappedTest.resonance = 100_000;
    cappedTest.mode = 'c_major';
    cappedTest.voices.cello = 5;
    cappedTest.voices.violin = 5;
    cappedTest.voices.flute = 5;
    cappedTest.voices.harp = 5;
    cappedTest.upgrades.counterpoint = 8;
    expect(computeMetrics(cappedTest).harmonyMult).toBeCloseTo(3.5, 6);
    unlockHall(cappedTest, 'vienna_hall');
    expect(computeMetrics(cappedTest).harmonyMult).toBeCloseTo(3.9, 6);
    unlockHall(cappedTest, 'stone_vault');
    expect(computeMetrics(cappedTest).harmonyMult).toBeCloseTo(4.1, 6);

    // Stone Vault: +25% Mastery, +18% Harmony, +30% Brass, -12 BPM
    const vault = structuredClone(base);
    expect(unlockHall(vault, 'stone_vault')).toBe(true);
    const vaultMetrics = computeMetrics(vault);
    expect(vaultMetrics.hallId).toBe('stone_vault');
    expect(vaultMetrics.optimalBpm).toBe(80);
    expect(vaultMetrics.brassWeight).toBeCloseTo(6.0 * 1.3, 6);
    expect(vaultMetrics.brassMud).toBeGreaterThan(salonMetrics.brassMud);
    expect(vaultMetrics.clarityHint).toContain('Stone Vault');

    // Venue-aware Tempo Fatigue hint
    vault.voices.horn = 0;
    setTempo(vault, 90); // over 80 BPM Stone Vault limit
    const vaultTempoFatigue = computeMetrics(vault);
    expect(vaultTempoFatigue.tempoFatigue).toBeGreaterThan(0);
    expect(vaultTempoFatigue.clarityHint).toContain('Vault -12 BPM');

    // Mastery scaling (+5% Vienna, +25% Stone Vault) at 100% clarity
    const cleanBase = createInitialState();
    cleanBase.resonance = 50_000;
    const baseMasteryRate = computeMetrics(cleanBase).masteryPerSec;
    unlockHall(cleanBase, 'vienna_hall');
    expect(computeMetrics(cleanBase).masteryPerSec).toBeCloseTo(baseMasteryRate * 1.05, 10);
    unlockHall(cleanBase, 'stone_vault');
    expect(computeMetrics(cleanBase).masteryPerSec).toBeCloseTo(baseMasteryRate * 1.25, 10);

    // Premiere preserves unlocked halls and active venue selection
    cleanBase.mastery = 100;
    const premiereRes = premiere(cleanBase);
    expect(premiereRes).not.toBeNull();
    expect(cleanBase.hall).toBe('stone_vault');
    expect(cleanBase.unlockedHalls).toEqual(['cedar_salon', 'vienna_hall', 'stone_vault']);
  });

  it('migrates legacy v1 saves without hall fields and sanitizes dirty hall data', () => {
    const legacyV1 = JSON.stringify({
      schemaVersion: 1,
      lastSavedAt: 12345,
      theme: 'concert',
      resonance: 500,
      eraIndex: 1,
      mode: 'd_dorian',
      bpm: 90,
      voices: { metronome: 2, cello: 1 },
      upgrades: { precision: 1 },
    });
    const migrated = deserializeState(legacyV1, 20000);
    expect(migrated.hall).toBe('cedar_salon');
    expect(migrated.unlockedHalls).toEqual(['cedar_salon']);
    expect(migrated.eraIndex).toBe(1);
    expect(migrated.theme).toBe('concert');

    const dirtyHalls = JSON.stringify({
      hall: 'stone_vault',
      unlockedHalls: ['bogus', 42, 'vienna_hall', 'vienna_hall'],
    });
    const sanitizedLockedActive = deserializeState(dirtyHalls, 20000);
    expect(sanitizedLockedActive.unlockedHalls).toEqual(['cedar_salon', 'vienna_hall']);
    expect(sanitizedLockedActive.hall).toBe('cedar_salon');

    const validOutOfOrder = JSON.stringify({
      hall: 'stone_vault',
      unlockedHalls: ['stone_vault', 'cedar_salon', 'stone_vault'],
    });
    const normalized = deserializeState(validOutOfOrder, 20000);
    expect(normalized.unlockedHalls).toEqual(['cedar_salon', 'stone_vault']);
    expect(normalized.hall).toBe('stone_vault');

    expect(normalizeUnlockedHalls('not-an-array')).toEqual(['cedar_salon']);
  });

  it('unlocks and switches Musical Forms with cost, ownership, and fallback guards', () => {
    expect(FORM_ORDER).toEqual(['strophic', 'canon', 'passacaglia', 'minimalist_phase']);
    const state = createInitialState();

    // Cannot select locked form or re-unlock Strophic
    expect(setForm(state, 'canon')).toBe(false);
    expect(state.form).toBe('strophic');
    expect(unlockForm(state, 'strophic')).toBe(false);

    // Cannot unlock without sufficient Resonance
    state.resonance = FORMS.canon.unlockCost - 1;
    expect(unlockForm(state, 'canon')).toBe(false);
    expect(state.unlockedForms).toEqual(['strophic']);

    // Unlocking deducts cost, adds to unlockedForms, and auto-selects
    state.resonance = FORMS.canon.unlockCost + 150;
    expect(unlockForm(state, 'canon')).toBe(true);
    expect(state.resonance).toBe(150);
    expect(state.unlockedForms).toEqual(['strophic', 'canon']);
    expect(state.form).toBe('canon');

    // Re-unlocking does not charge again
    state.resonance = 5000;
    expect(unlockForm(state, 'canon')).toBe(false);
    expect(state.resonance).toBe(5000);

    // Switching between unlocked forms works; invalid IDs rejected
    expect(setForm(state, 'strophic')).toBe(true);
    expect(state.form).toBe('strophic');
    expect(setForm(state, 'canon')).toBe(true);
    expect(state.form).toBe('canon');
    // @ts-expect-error verifying runtime resilience against invalid form id
    expect(setForm(state, 'rondo')).toBe(false);
    // @ts-expect-error verifying runtime resilience against invalid form id
    expect(unlockForm(state, 'rondo')).toBe(false);

    // Locked form forced on state falls back to strophic in computeMetrics
    state.form = 'passacaglia';
    expect(computeMetrics(state).formId).toBe('strophic');
  });

  it('models Imitative Canon, Passacaglia, and Minimalist Phase math and Premiere persistence', () => {
    // 1. Imitative Canon: +14% Harmony (+0.35 cap), Canon Echo (+0.22 * counterpointMult) when Violin+Flute >= 1, -4 BPM
    const base = createInitialState();
    base.mode = 'd_dorian';
    base.voices.violin = 1;
    base.voices.flute = 1;
    base.resonance = 100_000;

    const strophicMetrics = computeMetrics(base);
    expect(strophicMetrics.canonActive).toBe(false);
    expect(strophicMetrics.optimalBpm).toBe(92);

    const canonState = structuredClone(base);
    expect(unlockForm(canonState, 'canon')).toBe(true);
    const canonMetrics = computeMetrics(canonState);
    expect(canonMetrics.formId).toBe('canon');
    expect(canonMetrics.canonActive).toBe(true);
    expect(canonMetrics.optimalBpm).toBe(88);
    expect(canonMetrics.harmonyMult).toBeGreaterThan(strophicMetrics.harmonyMult * 1.14);

    // Canon inactive if Violin or Flute missing
    const canonNoFlute = structuredClone(canonState);
    canonNoFlute.voices.flute = 0;
    expect(computeMetrics(canonNoFlute).canonActive).toBe(false);

    // Verify Harmony cap expansion (+0.35 in Canon)
    const capTest = createInitialState();
    capTest.resonance = 100_000;
    capTest.mode = 'c_major';
    capTest.voices.cello = 5;
    capTest.voices.violin = 5;
    capTest.voices.flute = 5;
    capTest.voices.harp = 5;
    capTest.upgrades.counterpoint = 8;
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.5, 6);
    unlockForm(capTest, 'canon');
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.85, 6);

    // 2. Passacaglia: +35% Cello Grounding, +18% Mastery, +8% Harmony (+0.25 cap), -6 BPM
    const passState = createInitialState();
    passState.mode = 'd_dorian';
    passState.voices.cello = 2; // raw cello grounding 4.4
    passState.voices.horn = 2; // brass weight 6.0
    passState.resonance = 100_000;
    const prePass = computeMetrics(passState);
    expect(prePass.groundingWeight).toBeCloseTo(0.3 + 4.4, 6);
    expect(prePass.brassMud).toBeGreaterThan(0);

    expect(unlockForm(passState, 'passacaglia')).toBe(true);
    const passMetrics = computeMetrics(passState);
    expect(passMetrics.formId).toBe('passacaglia');
    expect(passMetrics.optimalBpm).toBe(86);
    expect(passMetrics.groundingWeight).toBeCloseTo(0.3 + 4.4 * 1.35, 6);
    expect(passMetrics.brassMud).toBeLessThan(prePass.brassMud);

    // Passacaglia +18% Mastery speed at clean clarity
    const cleanPass = createInitialState();
    cleanPass.resonance = 100_000;
    const baseMastery = computeMetrics(cleanPass).masteryPerSec;
    unlockForm(cleanPass, 'passacaglia');
    expect(computeMetrics(cleanPass).masteryPerSec).toBeCloseTo(baseMastery * 1.18, 10);

    // Passacaglia Tempo Fatigue hint includes form offset
    setTempo(cleanPass, 90);
    const passFatigue = computeMetrics(cleanPass);
    expect(passFatigue.tempoFatigue).toBeGreaterThan(0);
    expect(passFatigue.clarityHint).toContain('Tempo Fatigue');
    expect(passFatigue.clarityHint).toContain('Passacaglia -6 BPM');

    // 3. Minimalist Phase: +10 BPM limit, +35% Polyrhythm, +5% Mastery, -20% Cello Grounding
    const phaseState = createInitialState();
    phaseState.mode = 'd_dorian';
    phaseState.voices.cello = 2; // grounding 4.4 -> 4.4 * 0.8 = 3.52
    phaseState.voices.flute = 1;
    phaseState.voices.horn = 2;
    phaseState.resonance = 100_000;
    const prePhase = computeMetrics(phaseState);

    expect(unlockForm(phaseState, 'minimalist_phase')).toBe(true);
    const phaseMetrics = computeMetrics(phaseState);
    expect(phaseMetrics.formId).toBe('minimalist_phase');
    expect(phaseMetrics.optimalBpm).toBe(102);
    expect(phaseMetrics.groundingWeight).toBeCloseTo(0.3 + 4.4 * 0.8 + 0.9, 6);
    expect(phaseMetrics.harmonyMult).toBeGreaterThan(prePhase.harmonyMult);
    expect(phaseMetrics.brassMud).toBeGreaterThan(prePhase.brassMud);
    expect(phaseMetrics.clarityHint).toContain('Brass Mud');
    expect(phaseMetrics.clarityHint).toContain('Minimalist Phase');

    // Premiere preserves unlocked forms and active form selection
    phaseState.mastery = 100;
    const premRes = premiere(phaseState);
    expect(premRes).not.toBeNull();
    expect(phaseState.form).toBe('minimalist_phase');
    expect(phaseState.unlockedForms).toEqual(['strophic', 'minimalist_phase']);
  });

  it('migrates legacy saves without form fields and sanitizes dirty form JSON', () => {
    const legacy = JSON.stringify({
      schemaVersion: 1,
      lastSavedAt: 12345,
      resonance: 500,
      mode: 'd_dorian',
      hall: 'cedar_salon',
      unlockedHalls: ['cedar_salon'],
    });
    const migrated = deserializeState(legacy, 20000);
    expect(migrated.form).toBe('strophic');
    expect(migrated.unlockedForms).toEqual(['strophic']);

    const dirtyForms = JSON.stringify({
      form: 'minimalist_phase',
      unlockedForms: ['bogus', 99, 'canon', 'canon'],
    });
    const sanitized = deserializeState(dirtyForms, 20000);
    expect(sanitized.unlockedForms).toEqual(['strophic', 'canon']);
    expect(sanitized.form).toBe('strophic');

    const validOutOfOrder = JSON.stringify({
      form: 'passacaglia',
      unlockedForms: ['passacaglia', 'strophic', 'passacaglia'],
    });
    const normalized = deserializeState(validOutOfOrder, 20000);
    expect(normalized.unlockedForms).toEqual(['strophic', 'passacaglia']);
    expect(normalized.form).toBe('passacaglia');

    expect(normalizeUnlockedForms('not-an-array')).toEqual(['strophic']);
  });

  it('computes form-specific step patterns via getFormVoiceSteps with measure guards', () => {
    // Strophic matches VOICES steps
    expect(getFormVoiceSteps('strophic', 'flute', 0)).toEqual([0, 6, 12]);

    // Canon: Flute enters 1 beat later (step 4)
    expect(getFormVoiceSteps('canon', 'flute', 0)).toEqual([4, 6, 8, 10, 12, 14]);
    expect(getFormVoiceSteps('canon', 'harp', 0)).toEqual([3, 7, 11, 15]);

    // Passacaglia: Violin evolves across 4 bars, Flute alternates, Cello quarter notes
    expect(getFormVoiceSteps('passacaglia', 'cello', 0)).toEqual([0, 4, 8, 12]);
    expect(getFormVoiceSteps('passacaglia', 'violin', 0)).toEqual([0, 8]);
    expect(getFormVoiceSteps('passacaglia', 'violin', 1)).toEqual([0, 4, 8, 12]);
    expect(getFormVoiceSteps('passacaglia', 'violin', 2)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    expect(getFormVoiceSteps('passacaglia', 'violin', 3)).toEqual([0, 2, 3, 6, 8, 10, 11, 14]);
    expect(getFormVoiceSteps('passacaglia', 'violin', 4)).toEqual([0, 8]);
    expect(getFormVoiceSteps('passacaglia', 'flute', 0)).toEqual([4, 12]);
    expect(getFormVoiceSteps('passacaglia', 'flute', 1)).toEqual([2, 6, 10, 14]);
    expect(getFormVoiceSteps('passacaglia', 'horn', 0)).toEqual([0]);
    expect(getFormVoiceSteps('passacaglia', 'harp', 0)).toEqual([0, 6, 12]);

    // Minimalist Phase: additive cello, shifting flute & harp, alternating horn
    expect(getFormVoiceSteps('minimalist_phase', 'cello', 0)).toEqual([0, 3, 6, 8, 11, 14]);
    expect(getFormVoiceSteps('minimalist_phase', 'flute', 0)).toEqual([0, 3, 6, 10, 12]);
    expect(getFormVoiceSteps('minimalist_phase', 'flute', 1)).toEqual([1, 4, 7, 11, 13]);
    expect(getFormVoiceSteps('minimalist_phase', 'harp', 0)).toEqual([1, 5, 9, 13]);
    expect(getFormVoiceSteps('minimalist_phase', 'harp', 1)).toEqual([3, 7, 11, 15]);
    expect(getFormVoiceSteps('minimalist_phase', 'horn', 0)).toEqual([0]);
    expect(getFormVoiceSteps('minimalist_phase', 'horn', 1)).toEqual([8]);

    // Non-finite / negative measure guard
    expect(getFormVoiceSteps('passacaglia', 'violin', -3)).toEqual([0, 8]);
    expect(getFormVoiceSteps('passacaglia', 'violin', NaN)).toEqual([0, 8]);
  });

  it('enforces Principal Chair unlock, parent voice, and toggle guards', () => {
    expect(CHAIR_ORDER).toEqual(['contrabass', 'clarinet', 'celesta']);
    expect(getVoiceChair('cello')?.id).toBe('contrabass');
    expect(getVoiceChair('flute')?.id).toBe('clarinet');
    expect(getVoiceChair('harp')?.id).toBe('celesta');
    expect(getVoiceChair('metronome')).toBeNull();
    expect(getVoiceChair('violin')).toBeNull();
    expect(getVoiceChair('horn')).toBeNull();

    const state = createInitialState();
    state.resonance = 10_000;

    // Cannot unlock without parent voice Lv >= 1
    expect(unlockChair(state, 'contrabass')).toBe(false);
    expect(state.unlockedChairs).toEqual([]);
    expect(state.resonance).toBe(10_000);

    // Cannot toggle locked chair
    expect(toggleChair(state, 'contrabass')).toBe(false);

    // Invalid chair ID rejected
    // @ts-expect-error verifying runtime resilience against invalid chair id
    expect(unlockChair(state, 'piccolo')).toBe(false);
    // @ts-expect-error verifying runtime resilience against invalid chair id
    expect(toggleChair(state, 'piccolo')).toBe(false);

    // Insufficient resonance guard even with parent voice Lv >= 1
    state.voices.cello = 1;
    state.resonance = CHAIRS.contrabass.unlockCost - 1;
    expect(unlockChair(state, 'contrabass')).toBe(false);
    expect(state.unlockedChairs).toEqual([]);

    // Non-finite resonance guard
    state.resonance = Infinity;
    expect(unlockChair(state, 'contrabass')).toBe(false);

    // Unlocking deducts cost and appends to unlockedChairs & activeChairs
    state.resonance = CHAIRS.contrabass.unlockCost + 100;
    expect(unlockChair(state, 'contrabass')).toBe(true);
    expect(state.resonance).toBe(100);
    expect(state.unlockedChairs).toEqual(['contrabass']);
    expect(state.activeChairs).toEqual(['contrabass']);

    // Re-unlocking does not charge again
    state.resonance = 5000;
    expect(unlockChair(state, 'contrabass')).toBe(false);
    expect(state.resonance).toBe(5000);

    // Toggle off and back on
    expect(toggleChair(state, 'contrabass')).toBe(true);
    expect(state.activeChairs).toEqual([]);
    expect(toggleChair(state, 'contrabass')).toBe(true);
    expect(state.activeChairs).toEqual(['contrabass']);
  });

  it('models Contrabass, Clarinet, and Celesta math trade-offs and baseline restoration', () => {
    // 1. Contrabass 16': +45% Cello output, +40% Cello grounding (multiplicative with Passacaglia), -4 BPM
    const bassState = createInitialState();
    bassState.mode = 'd_dorian';
    bassState.voices.cello = 2;
    bassState.voices.horn = 2;
    bassState.resonance = 100_000;
    unlockForm(bassState, 'passacaglia');

    const baseBass = computeMetrics(bassState);
    expect(baseBass.optimalBpm).toBe(86); // 92 - 6 (Passacaglia)
    expect(baseBass.groundingWeight).toBeCloseTo(0.3 + 2 * 2.2 * 1.35, 6);

    expect(unlockChair(bassState, 'contrabass')).toBe(true);
    const withBass = computeMetrics(bassState);
    expect(withBass.activeChairs).toEqual(['contrabass']);
    expect(withBass.optimalBpm).toBe(82); // 86 - 4
    expect(withBass.baseRate).toBeCloseTo(baseBass.baseRate + 2 * 4.5 * 0.45, 6);
    expect(withBass.groundingWeight).toBeCloseTo(0.3 + 2 * 2.2 * 1.35 * 1.4, 6);
    expect(withBass.brassMud).toBe(0);

    // Contrabass Tempo Fatigue hint
    bassState.voices.horn = 0;
    setTempo(bassState, 85);
    const bassFatigue = computeMetrics(bassState);
    expect(bassFatigue.tempoFatigue).toBeGreaterThan(0);
    expect(bassFatigue.clarityHint).toContain("16' Bass -4 BPM");

    // Toggling off restores exact baseline
    bassState.voices.horn = 2;
    toggleChair(bassState, 'contrabass');
    const restoredBass = computeMetrics(bassState);
    expect(restoredBass.activeChairs).toEqual([]);
    expect(restoredBass.optimalBpm).toBe(86);
    expect(restoredBass.baseRate).toBeCloseTo(baseBass.baseRate, 10);
    expect(restoredBass.groundingWeight).toBeCloseTo(baseBass.groundingWeight, 10);

    // 2. Chalumeau Clarinet: +40% Flute output, +25% Poly/Canon, +0.20 Cap, -8% Mastery
    const reedState = createInitialState();
    reedState.mode = 'd_dorian';
    reedState.voices.cello = 1;
    reedState.voices.violin = 1;
    reedState.voices.flute = 2;
    reedState.resonance = 100_000;
    unlockForm(reedState, 'canon');

    const baseReed = computeMetrics(reedState);
    expect(unlockChair(reedState, 'clarinet')).toBe(true);
    const withReed = computeMetrics(reedState);
    expect(withReed.activeChairs).toEqual(['clarinet']);
    expect(withReed.baseRate).toBeCloseTo(baseReed.baseRate + 2 * 42 * 0.4, 6);
    expect(withReed.harmonyMult).toBeGreaterThan(baseReed.harmonyMult);
    expect(withReed.masteryPerSec).toBeCloseTo(baseReed.masteryPerSec * 0.92, 10);

    // Harmony cap expansion (+0.20)
    const capTest = createInitialState();
    capTest.mode = 'c_major';
    capTest.voices.cello = 5;
    capTest.voices.violin = 5;
    capTest.voices.flute = 5;
    capTest.voices.harp = 5;
    capTest.upgrades.counterpoint = 8;
    capTest.resonance = 100_000;
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.5, 6);
    unlockChair(capTest, 'clarinet');
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.7, 6);

    // 3. Celesta Bell-Plate: +35% Harp output, +18% Mastery, +0.25 Cap, -4 BPM
    unlockChair(capTest, 'celesta');
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.95, 6);

    const celestaState = createInitialState();
    celestaState.mode = 'd_dorian';
    celestaState.voices.harp = 2;
    celestaState.resonance = 100_000;
    const baseCelesta = computeMetrics(celestaState);

    expect(unlockChair(celestaState, 'celesta')).toBe(true);
    const withCelesta = computeMetrics(celestaState);
    expect(withCelesta.activeChairs).toEqual(['celesta']);
    expect(withCelesta.baseRate).toBeCloseTo(baseCelesta.baseRate + 2 * 480 * 0.35, 6);
    expect(withCelesta.masteryPerSec).toBeCloseTo(baseCelesta.masteryPerSec * 1.18, 10);
    expect(withCelesta.optimalBpm).toBe(88);

    setTempo(celestaState, 90);
    expect(computeMetrics(celestaState).clarityHint).toContain('Celesta -4 BPM');

    // Toggling Celesta off restores baseline
    toggleChair(celestaState, 'celesta');
    const restoredCelesta = computeMetrics(celestaState);
    expect(restoredCelesta.activeChairs).toEqual([]);
    expect(restoredCelesta.baseRate).toBeCloseTo(baseCelesta.baseRate, 10);
    expect(restoredCelesta.masteryPerSec).toBeCloseTo(baseCelesta.masteryPerSec, 10);
    expect(restoredCelesta.optimalBpm).toBe(baseCelesta.optimalBpm);
  });

  it('persists Principal Chairs across Premiere in standby and re-engages when parent voice is bought', () => {
    const state = createInitialState();
    state.resonance = 100_000;
    state.voices.cello = 1;
    state.voices.flute = 1;
    expect(unlockChair(state, 'contrabass')).toBe(true);
    expect(unlockChair(state, 'clarinet')).toBe(true);
    toggleChair(state, 'clarinet'); // user turned clarinet off before Premiere

    state.mastery = 100;
    const res = premiere(state);
    expect(res).not.toBeNull();

    // Unlocked chairs and active preference persist, but engaged metrics.activeChairs is empty at Lv 0
    expect(state.unlockedChairs).toEqual(['contrabass', 'clarinet']);
    expect(state.activeChairs).toEqual(['contrabass']);
    expect(state.voices.cello).toBe(0);
    expect(state.voices.flute).toBe(0);
    expect(computeMetrics(state).activeChairs).toEqual([]);

    // Standby chairs remain toggleable at Lv 0
    expect(toggleChair(state, 'clarinet')).toBe(true);
    expect(state.activeChairs).toEqual(['contrabass', 'clarinet']);
    expect(toggleChair(state, 'clarinet')).toBe(true);
    expect(state.activeChairs).toEqual(['contrabass']);

    // Buying back Cello Lv 1 automatically re-engages Contrabass
    state.resonance = getVoiceCost(state, 'cello');
    expect(buyVoice(state, 'cello')).toBe(true);
    expect(computeMetrics(state).activeChairs).toEqual(['contrabass']);
  });

  it('migrates legacy saves without chair fields and sanitizes dirty chair JSON', () => {
    const legacy = JSON.stringify({
      schemaVersion: 1,
      lastSavedAt: 12345,
      resonance: 500,
      mode: 'd_dorian',
      form: 'strophic',
      unlockedForms: ['strophic'],
      hall: 'cedar_salon',
      unlockedHalls: ['cedar_salon'],
    });
    const migrated = deserializeState(legacy, 20000);
    expect(migrated.unlockedChairs).toEqual([]);
    expect(migrated.activeChairs).toEqual([]);

    const dirty = JSON.stringify({
      unlockedChairs: ['bogus', 42, 'celesta', 'contrabass', 'celesta'],
      activeChairs: ['clarinet', 'celesta', 'bogus', 'celesta'],
    });
    const sanitized = deserializeState(dirty, 20000);
    expect(sanitized.unlockedChairs).toEqual(['contrabass', 'celesta']);
    expect(sanitized.activeChairs).toEqual(['celesta']);

    expect(normalizeUnlockedChairs('not-an-array')).toEqual([]);
    expect(normalizeActiveChairs(['contrabass', 'celesta'], ['celesta'])).toEqual(['celesta']);
    expect(normalizeActiveChairs('bad', ['celesta'])).toEqual([]);
  });
});
