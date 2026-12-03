import { describe, expect, it } from 'vitest';
import {
  ARTICULATIONS,
  ARTICULATION_ORDER,
  BASE_OFFLINE_CAP_SEC,
  CHAIRS,
  CHAIR_ORDER,
  DEFAULT_BPM,
  ERAS,
  ETUDES,
  ETUDE_ORDER,
  ETUDE_PASSIVE_CAP_BONUS,
  ETUDE_PASSIVE_MASTERY_BONUS,
  FORMS,
  FORM_ORDER,
  HALLS,
  HALL_ORDER,
  MAX_AD_BOOST_SEC,
  MAX_BPM,
  MIN_BPM,
  MODES,
  MODE_ORDER,
  MOTIFS,
  MOTIF_ORDER,
  PIECES,
  PIECE_ORDER,
  REPERTOIRE_BONUS_PER_EXTRA_PIECE,
  REWARDED_BOOST_CHUNK_SEC,
  STARTER_PIECES,
  UPGRADES,
  VOICES,
  getFormVoiceSteps,
  getVoiceChair,
} from './data';
import {
  areFirstStepsComplete,
  buyUpgrade,
  buyVoice,
  canClaimEtude,
  canPremiere,
  claimEtude,
  completeIntro,
  computeMetrics,
  createInitialState,
  cyclePiece,
  deserializeState,
  dismissFirstSteps,
  formatDuration,
  formatNumber,
  getEraDef,
  getUpgradeCost,
  getVoiceCost,
  grantRewardedBoost,
  normalizeActiveChairs,
  normalizeActiveMotif,
  normalizeCompletedEtudes,
  normalizeSoundPalette,
  normalizeUnlockedArticulations,
  normalizeUnlockedChairs,
  normalizeUnlockedForms,
  normalizeUnlockedHalls,
  normalizeUnlockedPieces,
  premiere,
  reopenIntro,
  serializeState,
  setActiveMotif,
  setArticulation,
  setAutoSuite,
  setForm,
  setHall,
  setMetronomeClickMuted,
  setMode,
  setPiece,
  setSoundPalette,
  setTempo,
  simulateOffline,
  tick,
  toggleChair,
  unlockArticulation,
  unlockChair,
  unlockForm,
  unlockHall,
  unlockPatronPass,
  unlockPiece,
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
    expect(state.articulation).toBe('arco');
    expect(state.unlockedArticulations).toEqual(['arco']);
    expect(state.hall).toBe('cedar_salon');
    expect(state.unlockedHalls).toEqual(['cedar_salon']);
    expect(state.unlockedChairs).toEqual([]);
    expect(state.activeChairs).toEqual([]);
    expect(state.completedEtudes).toEqual([]);
    expect(state.activeMotif).toBeNull();
    expect(state.patronUnlocked).toBe(false);
    expect(state.adBoostRemainingSec).toBe(0);

    const metrics = computeMetrics(state);
    expect(metrics.formId).toBe('strophic');
    expect(metrics.articulationId).toBe('arco');
    expect(metrics.canonActive).toBe(false);
    expect(metrics.hallId).toBe('cedar_salon');
    expect(metrics.activeChairs).toEqual([]);
    expect(metrics.completedEtudes).toEqual([]);
    expect(metrics.claimableEtudes).toEqual([]);
    expect(metrics.activeMotif).toBeNull();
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

  it('evaluates all 4 Conservatory Etude predicates with 100% Clarity and handles claiming & auto-activation', () => {
    expect(ETUDE_ORDER).toEqual([
      'chamber_balance',
      'brass_discipline',
      'allegro_precision',
      'symphonic_architecture',
    ]);
    expect(MOTIF_ORDER).toEqual([
      'hemiola_spark',
      'stopped_horn_echo',
      'baroque_trill',
      'contrapuntal_inversion',
    ]);

    // 1. Etude I (chamber_balance): 4+ active voices with 3:2 Polyrhythm at 100% Clarity
    const s1 = createInitialState();
    s1.mode = 'd_dorian';
    s1.voices.cello = 1;
    s1.voices.violin = 1;
    // 3 voices, missing flute -> not claimable
    expect(computeMetrics(s1).claimableEtudes).toEqual([]);
    expect(canClaimEtude(s1, 'chamber_balance')).toBe(false);

    // Add flute -> 4 voices + polyrhythm at 100% clarity -> claimable
    s1.voices.flute = 1;
    expect(computeMetrics(s1).claimableEtudes).toEqual(['chamber_balance']);
    expect(canClaimEtude(s1, 'chamber_balance')).toBe(true);

    // Clarity < 100% blocks claimability
    setTempo(s1, 110); // > 92 optimalBpm -> tempoFatigue > 0
    expect(computeMetrics(s1).clarity).toBeLessThan(0.999);
    expect(computeMetrics(s1).claimableEtudes).toEqual([]);
    expect(claimEtude(s1, 'chamber_balance')).toBe(false);

    // Restore 100% clarity -> claim succeeds & auto-activates hemiola_spark
    setTempo(s1, 84);
    expect(claimEtude(s1, 'chamber_balance')).toBe(true);
    expect(s1.completedEtudes).toEqual(['chamber_balance']);
    expect(s1.activeMotif).toBe('hemiola_spark');
    expect(computeMetrics(s1).claimableEtudes).toEqual([]);
    // Duplicate claim rejected
    expect(claimEtude(s1, 'chamber_balance')).toBe(false);
    // Invalid Etude ID rejected
    // @ts-expect-error verifying runtime resilience against invalid etude id
    expect(canClaimEtude(s1, 'bogus_etude')).toBe(false);
    // @ts-expect-error verifying runtime resilience against invalid etude id
    expect(claimEtude(s1, 'bogus_etude')).toBe(false);

    // 2. Etude II (brass_discipline): French Horn Lv. 2+ with zero Brass Mud (100% Clarity)
    const s2 = createInitialState();
    s2.mode = 'd_dorian';
    s2.voices.horn = 2; // brassWeight = 6, groundingWeight = 0.3 -> Brass Mud > 0
    expect(computeMetrics(s2).brassMud).toBeGreaterThan(0);
    expect(canClaimEtude(s2, 'brass_discipline')).toBe(false);

    // Ground the horns with Cello + Acoustics so brassMud === 0
    s2.voices.cello = 3; // 3 * 2.2 = 6.6 + 0.3 = 6.9 >= 6.0
    expect(computeMetrics(s2).brassMud).toBe(0);
    expect(computeMetrics(s2).clarity).toBe(1);
    expect(canClaimEtude(s2, 'brass_discipline')).toBe(true);
    expect(claimEtude(s2, 'brass_discipline')).toBe(true);
    expect(s2.activeMotif).toBe('stopped_horn_echo');

    // 3. Etude III (allegro_precision): Conduct at 112+ BPM with zero Tempo Fatigue (100% Clarity)
    const s3 = createInitialState();
    s3.mode = 'd_dorian';
    setTempo(s3, 112); // optimalBpm = 92 -> fatigue > 0
    expect(computeMetrics(s3).tempoFatigue).toBeGreaterThan(0);
    expect(canClaimEtude(s3, 'allegro_precision')).toBe(false);

    // Raise Precision Lv. 3 (+24 BPM -> optimal 116) -> 112 BPM has zero fatigue
    s3.upgrades.precision = 3;
    expect(computeMetrics(s3).tempoFatigue).toBe(0);
    expect(computeMetrics(s3).clarity).toBe(1);
    expect(canClaimEtude(s3, 'allegro_precision')).toBe(true);
    expect(claimEtude(s3, 'allegro_precision')).toBe(true);
    expect(s3.activeMotif).toBe('baroque_trill');

    // 4. Etude IV (symphonic_architecture): All 6 voices active in an unlocked Form or Venue at 100% Clarity
    const s4 = createInitialState();
    s4.mode = 'd_dorian';
    s4.voices.cello = 3;
    s4.voices.violin = 1;
    s4.voices.flute = 1;
    s4.voices.horn = 1;
    s4.voices.harp = 1;
    // Still in default Strophic + Cedar Salon -> not claimable
    expect(computeMetrics(s4).activeVoiceCount).toBe(6);
    expect(canClaimEtude(s4, 'symphonic_architecture')).toBe(false);

    // Switch to an unlocked Form (or Hall) at 100% clarity
    s4.resonance = 10_000;
    expect(unlockForm(s4, 'canon')).toBe(true);
    expect(computeMetrics(s4).clarity).toBe(1);
    expect(canClaimEtude(s4, 'symphonic_architecture')).toBe(true);
    expect(claimEtude(s4, 'symphonic_architecture')).toBe(true);
    expect(s4.activeMotif).toBe('contrapuntal_inversion');
  });

  it('applies passive Conservatory Etude bonuses even when activeMotif is null', () => {
    const base = createInitialState();
    base.mode = 'c_major';
    base.voices.cello = 5;
    base.voices.violin = 5;
    base.voices.flute = 5;
    base.voices.harp = 5;
    base.upgrades.counterpoint = 8; // hits harmonyCap (3.5)

    const baseMetrics = computeMetrics(base);
    expect(baseMetrics.harmonyMult).toBeCloseTo(3.5, 6);

    const withEtudes = createInitialState();
    withEtudes.mode = 'c_major';
    withEtudes.voices.cello = 5;
    withEtudes.voices.violin = 5;
    withEtudes.voices.flute = 5;
    withEtudes.voices.harp = 5;
    withEtudes.upgrades.counterpoint = 8;
    withEtudes.completedEtudes = ['chamber_balance', 'brass_discipline', 'allegro_precision'];
    withEtudes.activeMotif = null;

    const passiveMetrics = computeMetrics(withEtudes);
    expect(passiveMetrics.activeMotif).toBeNull();
    expect(passiveMetrics.harmonyMult).toBeCloseTo(3.5 + 3 * ETUDE_PASSIVE_CAP_BONUS, 6);
    expect(passiveMetrics.masteryPerSec).toBeCloseTo(
      baseMetrics.masteryPerSec * (1 + 3 * ETUDE_PASSIVE_MASTERY_BONUS),
      10
    );
  });

  it('models all 4 Encore Motif trade-offs, clarity hints, and resPerSec invariant', () => {
    // 1. Hemiola Spark: +15% Poly/Canon, +0.15 Cap, -2 BPM
    const hemiolaState = createInitialState();
    hemiolaState.mode = 'd_dorian';
    hemiolaState.voices.cello = 1;
    hemiolaState.voices.violin = 1;
    hemiolaState.voices.flute = 1;
    hemiolaState.completedEtudes = [...ETUDE_ORDER];
    const baseHemiola = computeMetrics(hemiolaState);

    expect(setActiveMotif(hemiolaState, 'hemiola_spark')).toBe(true);
    const withHemiola = computeMetrics(hemiolaState);
    expect(withHemiola.optimalBpm).toBe(baseHemiola.optimalBpm - 2);
    expect(withHemiola.harmonyMult).toBeGreaterThan(baseHemiola.harmonyMult);
    expect(withHemiola.resPerSec).toBeCloseTo(
      withHemiola.baseRate *
        withHemiola.harmonyMult *
        withHemiola.tempoMult *
        withHemiola.clarity *
        withHemiola.eraMult *
        withHemiola.boostMult,
      10
    );

    // Cap check for Hemiola (+0.15 on top of 4 * 0.05 = 0.20 passive -> +0.35 over 3.5 = 3.85)
    hemiolaState.voices.harp = 5;
    hemiolaState.voices.cello = 5;
    hemiolaState.voices.violin = 5;
    hemiolaState.voices.flute = 5;
    hemiolaState.upgrades.counterpoint = 8;
    expect(computeMetrics(hemiolaState).harmonyMult).toBeCloseTo(
      3.5 + 4 * ETUDE_PASSIVE_CAP_BONUS + MOTIFS.hemiola_spark.harmonyCapBonus,
      6
    );

    // Tempo Fatigue clarityHint includes Hemiola -2 BPM tag
    setTempo(hemiolaState, 92); // optimal is 90
    expect(computeMetrics(hemiolaState).clarityHint).toContain('Hemiola -2 BPM');

    // 2. Stopped Horn Echo: -15% Brass Weight, +6% Harmony, -2 BPM
    const hornState = createInitialState();
    hornState.mode = 'd_dorian';
    hornState.voices.horn = 2; // brassWeight = 6 -> 6 * 0.85 = 5.1
    hornState.voices.cello = 2;
    hornState.completedEtudes = [...ETUDE_ORDER];
    const baseHorn = computeMetrics(hornState);
    expect(baseHorn.brassWeight).toBeCloseTo(6, 6);

    expect(setActiveMotif(hornState, 'stopped_horn_echo')).toBe(true);
    const withHorn = computeMetrics(hornState);
    expect(withHorn.brassWeight).toBeCloseTo(6 * 0.85, 6);
    expect(withHorn.harmonyMult).toBeCloseTo(baseHorn.harmonyMult * 1.06, 6);
    expect(withHorn.optimalBpm).toBe(baseHorn.optimalBpm - 2);
    expect(withHorn.resPerSec).toBeCloseTo(
      withHorn.baseRate *
        withHorn.harmonyMult *
        withHorn.tempoMult *
        withHorn.clarity *
        withHorn.eraMult *
        withHorn.boostMult,
      10
    );

    // 3. Baroque Ornament: +6 BPM limit, +8% Mastery, -5% Cello Grounding
    const trillState = createInitialState();
    trillState.mode = 'd_dorian';
    trillState.voices.cello = 2;
    trillState.completedEtudes = [...ETUDE_ORDER];
    const baseTrill = computeMetrics(trillState);

    expect(setActiveMotif(trillState, 'baroque_trill')).toBe(true);
    const withTrill = computeMetrics(trillState);
    expect(withTrill.optimalBpm).toBe(baseTrill.optimalBpm + 6);
    expect(withTrill.masteryPerSec).toBeCloseTo(baseTrill.masteryPerSec * 1.08, 10);
    expect(withTrill.groundingWeight).toBeCloseTo(0.3 + 2 * 2.2 * 0.95, 6);
    expect(withTrill.resPerSec).toBeCloseTo(
      withTrill.baseRate *
        withTrill.harmonyMult *
        withTrill.tempoMult *
        withTrill.clarity *
        withTrill.eraMult *
        withTrill.boostMult,
      10
    );

    // 4. Contrapuntal Inversion: +10% Harmony, +0.25 Cap, +10% Mastery, -4 BPM
    const mirrorState = createInitialState();
    mirrorState.mode = 'd_dorian';
    mirrorState.voices.cello = 1;
    mirrorState.voices.violin = 1;
    mirrorState.completedEtudes = [...ETUDE_ORDER];
    const baseMirror = computeMetrics(mirrorState);

    expect(setActiveMotif(mirrorState, 'contrapuntal_inversion')).toBe(true);
    const withMirror = computeMetrics(mirrorState);
    expect(withMirror.harmonyMult).toBeCloseTo(baseMirror.harmonyMult * 1.1, 6);
    expect(withMirror.masteryPerSec).toBeCloseTo(baseMirror.masteryPerSec * 1.1, 10);
    expect(withMirror.optimalBpm).toBe(baseMirror.optimalBpm - 4);
    expect(withMirror.resPerSec).toBeCloseTo(
      withMirror.baseRate *
        withMirror.harmonyMult *
        withMirror.tempoMult *
        withMirror.clarity *
        withMirror.eraMult *
        withMirror.boostMult,
      10
    );

    setTempo(mirrorState, 90);
    expect(computeMetrics(mirrorState).clarityHint).toContain('Mirror -4 BPM');

    // Uncompleted motif cannot be activated; null clears activeMotif
    const partialState = createInitialState();
    partialState.completedEtudes = ['chamber_balance'];
    expect(setActiveMotif(partialState, 'baroque_trill')).toBe(false);
    expect(setActiveMotif(partialState, 'hemiola_spark')).toBe(true);
    expect(partialState.activeMotif).toBe('hemiola_spark');
    expect(setActiveMotif(partialState, null)).toBe(true);
    expect(partialState.activeMotif).toBeNull();
  });

  it('persists Etudes and activeMotif across Premiere with zero phantom penalty from standby chairs', () => {
    const state = createInitialState();
    state.resonance = 100_000;
    state.voices.cello = 1;
    state.voices.flute = 1;
    state.voices.harp = 1;
    // Unlock all 3 Principal Chairs (Contrabass -4 BPM, Clarinet -8% Mastery, Celesta -4 BPM)
    expect(unlockChair(state, 'contrabass')).toBe(true);
    expect(unlockChair(state, 'clarinet')).toBe(true);
    expect(unlockChair(state, 'celesta')).toBe(true);

    // Complete Etude I & activate Hemiola Spark (-2 BPM)
    expect(claimEtude(state, 'chamber_balance')).toBe(true);
    expect(state.activeMotif).toBe('hemiola_spark');

    state.mastery = 100;
    const res = premiere(state);
    expect(res).not.toBeNull();

    // Etudes & Motif persist across Premiere
    expect(state.completedEtudes).toEqual(['chamber_balance']);
    expect(state.activeMotif).toBe('hemiola_spark');

    // Chairs remain in standby (voices reset to 0) and impose ZERO phantom penalty on optimalBpm / masteryPerSec
    expect(state.activeChairs).toEqual(['contrabass', 'clarinet', 'celesta']);
    const afterPremiere = computeMetrics(state);
    expect(afterPremiere.activeChairs).toEqual([]);
    // Era I (tempoThresholdBonus=0), Metronome Lv1, no upgrades, active Hemiola (-2 BPM), zero Contrabass/Celesta penalty: 92 - 2 = 90
    expect(afterPremiere.optimalBpm).toBe(90);

    // Compare against a clean state with same Era I + Etude I + Hemiola Spark (no standby chairs)
    const cleanRef = createInitialState();
    cleanRef.eraIndex = state.eraIndex;
    cleanRef.completedEtudes = ['chamber_balance'];
    cleanRef.activeMotif = 'hemiola_spark';
    const cleanMetrics = computeMetrics(cleanRef);
    expect(afterPremiere.optimalBpm).toBe(cleanMetrics.optimalBpm);
    expect(afterPremiere.masteryPerSec).toBeCloseTo(cleanMetrics.masteryPerSec, 12);
    expect(ETUDES.chamber_balance.motifId).toBe('hemiola_spark');
  });

  it('migrates legacy saves without Etude fields and sanitizes dirty Etude/Motif JSON', () => {
    const legacy = JSON.stringify({
      schemaVersion: 1,
      lastSavedAt: 12345,
      resonance: 500,
      mode: 'c_major',
    });
    const migrated = deserializeState(legacy, 20000);
    expect(migrated.completedEtudes).toEqual([]);
    expect(migrated.activeMotif).toBeNull();

    const dirty = JSON.stringify({
      completedEtudes: ['bogus', 99, 'allegro_precision', 'chamber_balance', 'allegro_precision'],
      activeMotif: 'contrapuntal_inversion', // not earned yet -> sanitized to null
    });
    const sanitized = deserializeState(dirty, 20000);
    expect(sanitized.completedEtudes).toEqual(['chamber_balance', 'allegro_precision']);
    expect(sanitized.activeMotif).toBeNull();

    // Valid earned motif survives round-trip serialization
    sanitized.activeMotif = 'baroque_trill';
    const roundTrip = deserializeState(serializeState(sanitized, 25000), 25000);
    expect(roundTrip.completedEtudes).toEqual(['chamber_balance', 'allegro_precision']);
    expect(roundTrip.activeMotif).toBe('baroque_trill');

    expect(normalizeCompletedEtudes('bad')).toEqual([]);
    expect(normalizeActiveMotif('baroque_trill', ['allegro_precision'])).toBe('baroque_trill');
    expect(normalizeActiveMotif('baroque_trill', ['chamber_balance'])).toBeNull();
    expect(normalizeActiveMotif(123, ['chamber_balance'])).toBeNull();
  });

  it('unlocks and switches Expressive Articulations with cost, ownership, and fallback guards', () => {
    expect(ARTICULATION_ORDER).toEqual(['arco', 'pizzicato', 'con_sordino']);
    const state = createInitialState();

    // Cannot select locked articulation or re-unlock Arco
    expect(setArticulation(state, 'pizzicato')).toBe(false);
    expect(state.articulation).toBe('arco');
    expect(unlockArticulation(state, 'arco')).toBe(false);

    // Insufficient and non-finite resonance guards
    state.resonance = ARTICULATIONS.pizzicato.unlockCost - 1;
    expect(unlockArticulation(state, 'pizzicato')).toBe(false);
    expect(state.unlockedArticulations).toEqual(['arco']);
    state.resonance = Infinity;
    expect(unlockArticulation(state, 'pizzicato')).toBe(false);

    // Unlocking deducts cost, appends to unlockedArticulations, and auto-selects
    state.resonance = ARTICULATIONS.pizzicato.unlockCost + 200;
    expect(unlockArticulation(state, 'pizzicato')).toBe(true);
    expect(state.resonance).toBe(200);
    expect(state.unlockedArticulations).toEqual(['arco', 'pizzicato']);
    expect(state.articulation).toBe('pizzicato');

    // Re-unlocking does not charge again
    state.resonance = 5000;
    expect(unlockArticulation(state, 'pizzicato')).toBe(false);
    expect(state.resonance).toBe(5000);

    // Switching between unlocked articulations works; invalid IDs rejected
    expect(setArticulation(state, 'arco')).toBe(true);
    expect(state.articulation).toBe('arco');
    expect(setArticulation(state, 'pizzicato')).toBe(true);
    expect(state.articulation).toBe('pizzicato');
    // @ts-expect-error verifying runtime resilience against invalid articulation id
    expect(setArticulation(state, 'col_legno')).toBe(false);
    // @ts-expect-error verifying runtime resilience against invalid articulation id
    expect(unlockArticulation(state, 'col_legno')).toBe(false);

    // Locked articulation forced on state falls back to arco in computeMetrics
    state.articulation = 'con_sordino';
    expect(computeMetrics(state).articulationId).toBe('arco');
  });

  it('models Pizzicato and Con Sordino exact math, Clarity hints, and Premiere persistence', () => {
    // 1. Pizzicato: +8 BPM, +15% Poly/Canon, -15% Cello Grounding, -5% Harmony
    const pizzBase = createInitialState();
    pizzBase.mode = 'd_dorian';
    pizzBase.voices.cello = 2; // raw cello grounding 4.4
    pizzBase.voices.violin = 1;
    pizzBase.voices.flute = 1;
    pizzBase.resonance = 100_000;
    unlockForm(pizzBase, 'canon');

    const arcoMetrics = computeMetrics(pizzBase);
    expect(arcoMetrics.articulationId).toBe('arco');
    expect(arcoMetrics.optimalBpm).toBe(88); // 92 - 4 (Canon)
    expect(arcoMetrics.groundingWeight).toBeCloseTo(0.3 + 4.4 + 1.1 + 0.9, 6);

    const pizzState = structuredClone(pizzBase);
    expect(unlockArticulation(pizzState, 'pizzicato')).toBe(true);
    const pizzMetrics = computeMetrics(pizzState);
    expect(pizzMetrics.articulationId).toBe('pizzicato');
    expect(pizzMetrics.optimalBpm).toBe(96); // 88 + 8
    expect(pizzMetrics.groundingWeight).toBeCloseTo(0.3 + 4.4 * 0.85 + 1.1 + 0.9, 6);

    // Verify exact Poly/Canon +15% and Harmony * 0.95 math in Pizzicato
    // In D Dorian + Canon (level 1 each for cello=2, violin=1, flute=1):
    // diversityBonus = 3 * 0.14 = 0.42
    // stringsSynergy = (0.18 + 0.22 * 0.5) * 1 = 0.29
    // balanceBonus = 0.25 * 0.5 = 0.125
    // polyrhythmBonus = 0.38 * 1.25 * 1.15 = 0.54625
    // canonBonus = 0.22 * 1.15 = 0.253
    // rawHarmony = (1 + 0.42 + 0.29 + 0.125 + 0.54625 + 0.253) * 1.14 * 0.95
    const expectedPizzHarmony =
      (1 + 0.42 + 0.29 + 0.125 + 0.38 * 1.25 * 1.15 + 0.22 * 1.15) * 1.14 * 0.95;
    expect(pizzMetrics.harmonyMult).toBeCloseTo(expectedPizzHarmony, 8);
    expect(pizzMetrics.resPerSec).toBeCloseTo(
      pizzMetrics.baseRate *
        pizzMetrics.harmonyMult *
        pizzMetrics.tempoMult *
        pizzMetrics.clarity *
        pizzMetrics.eraMult *
        pizzMetrics.boostMult,
      10
    );

    // Brass Mud Clarity hint mentions Pizzicato lowers Cello Grounding (-15%)
    pizzState.voices.horn = 4; // brassWeight = 12 > grounding
    const pizzMud = computeMetrics(pizzState);
    expect(pizzMud.brassMud).toBeGreaterThan(0);
    expect(pizzMud.clarityHint).toContain('Brass Mud');
    expect(pizzMud.clarityHint).toContain('Pizzicato lowers Cello Grounding (−15%)');

    // 2. Con Sordino: -20% Brass Weight, +18% Mastery, +6% Harmony, +0.25 Cap, -6 BPM
    const sordBase = createInitialState();
    sordBase.mode = 'd_dorian';
    sordBase.voices.cello = 2;
    sordBase.voices.violin = 1;
    sordBase.voices.horn = 2; // raw brassWeight = 6.0
    sordBase.resonance = 100_000;
    const baseSord = computeMetrics(sordBase);
    expect(baseSord.brassWeight).toBeCloseTo(6.0, 6);
    expect(baseSord.optimalBpm).toBe(92);

    const sordState = structuredClone(sordBase);
    expect(unlockArticulation(sordState, 'con_sordino')).toBe(true);
    const withSord = computeMetrics(sordState);
    expect(withSord.articulationId).toBe('con_sordino');
    expect(withSord.brassWeight).toBeCloseTo(6.0 * 0.8, 6);
    expect(withSord.optimalBpm).toBe(86); // 92 - 6
    expect(withSord.harmonyMult).toBeCloseTo(baseSord.harmonyMult * 1.06, 6);
    // Clean clarity when horn brassWeight drops to 4.8 <= grounding (0.3 + 4.4 + 1.1 = 5.8)
    expect(withSord.brassMud).toBe(0);
    expect(withSord.clarity).toBe(1);
    expect(withSord.resPerSec).toBeCloseTo(
      withSord.baseRate *
        withSord.harmonyMult *
        withSord.tempoMult *
        withSord.clarity *
        withSord.eraMult *
        withSord.boostMult,
      10
    );

    // Con Sordino +18% Mastery at 100% clarity
    const cleanSord = createInitialState();
    cleanSord.resonance = 100_000;
    const baseMastery = computeMetrics(cleanSord).masteryPerSec;
    unlockArticulation(cleanSord, 'con_sordino');
    expect(computeMetrics(cleanSord).masteryPerSec).toBeCloseTo(baseMastery * 1.18, 10);

    // Con Sordino Tempo Fatigue hint includes Sordino -6 BPM
    setTempo(cleanSord, 90);
    const sordFatigue = computeMetrics(cleanSord);
    expect(sordFatigue.tempoFatigue).toBeGreaterThan(0);
    expect(sordFatigue.clarityHint).toContain('Tempo Fatigue');
    expect(sordFatigue.clarityHint).toContain('Sordino -6 BPM');

    // Con Sordino Harmony Cap expansion (+0.25 over 3.5 = 3.75)
    const capTest = createInitialState();
    capTest.mode = 'c_major';
    capTest.voices.cello = 5;
    capTest.voices.violin = 5;
    capTest.voices.flute = 5;
    capTest.voices.harp = 5;
    capTest.upgrades.counterpoint = 8;
    capTest.resonance = 100_000;
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.5, 6);
    unlockArticulation(capTest, 'con_sordino');
    expect(computeMetrics(capTest).harmonyMult).toBeCloseTo(3.75, 6);

    // Premiere preserves unlockedArticulations and active articulation
    capTest.mastery = 100;
    const premRes = premiere(capTest);
    expect(premRes).not.toBeNull();
    expect(capTest.articulation).toBe('con_sordino');
    expect(capTest.unlockedArticulations).toEqual(['arco', 'con_sordino']);
  });

  it('migrates legacy v1 saves without articulation fields and sanitizes dirty articulation JSON', () => {
    const legacy = JSON.stringify({
      schemaVersion: 1,
      lastSavedAt: 12345,
      resonance: 500,
      mode: 'd_dorian',
      form: 'canon',
      unlockedForms: ['strophic', 'canon'],
    });
    const migrated = deserializeState(legacy, 20000);
    expect(migrated.articulation).toBe('arco');
    expect(migrated.unlockedArticulations).toEqual(['arco']);

    const dirty = JSON.stringify({
      articulation: 'con_sordino',
      unlockedArticulations: ['bogus', 42, 'pizzicato', 'pizzicato'],
    });
    const sanitized = deserializeState(dirty, 20000);
    expect(sanitized.unlockedArticulations).toEqual(['arco', 'pizzicato']);
    expect(sanitized.articulation).toBe('arco');

    const validOutOfOrder = JSON.stringify({
      articulation: 'con_sordino',
      unlockedArticulations: ['con_sordino', 'arco', 'con_sordino'],
    });
    const normalized = deserializeState(validOutOfOrder, 20000);
    expect(normalized.unlockedArticulations).toEqual(['arco', 'con_sordino']);
    expect(normalized.articulation).toBe('con_sordino');

    const roundTrip = deserializeState(serializeState(normalized, 25000), 25000);
    expect(roundTrip.unlockedArticulations).toEqual(['arco', 'con_sordino']);
    expect(roundTrip.articulation).toBe('con_sordino');

    expect(normalizeUnlockedArticulations('not-an-array')).toEqual(['arco']);
  });

  it('maintains finite positive math across all Mode x Form x Hall x Articulation combinations', () => {
    for (const mode of MODE_ORDER) {
      for (const form of FORM_ORDER) {
        for (const hall of HALL_ORDER) {
          for (const articulation of ARTICULATION_ORDER) {
            const state = createInitialState();
            state.mode = mode;
            state.unlockedForms = [...FORM_ORDER];
            state.form = form;
            state.unlockedHalls = [...HALL_ORDER];
            state.hall = hall;
            state.unlockedArticulations = [...ARTICULATION_ORDER];
            state.articulation = articulation;
            state.voices = {
              metronome: 2,
              cello: 2,
              violin: 2,
              flute: 2,
              horn: 1,
              harp: 1,
            };
            state.unlockedChairs = [...CHAIR_ORDER];
            state.activeChairs = [...CHAIR_ORDER];

            const m = computeMetrics(state);
            const numericFields = [
              m.optimalBpm,
              m.baseRate,
              m.harmonyMult,
              m.tempoMult,
              m.clarity,
              m.eraMult,
              m.acclaimMult,
              m.boostMult,
              m.resPerSec,
              m.masteryPerSec,
              m.secondsToFullMastery,
              m.brassWeight,
              m.groundingWeight,
              m.brassMud,
              m.tempoFatigue,
            ];
            for (const val of numericFields) {
              expect(Number.isFinite(val)).toBe(true);
            }
            expect(m.resPerSec).toBeGreaterThan(0);
            expect(m.masteryPerSec).toBeGreaterThan(0);
            expect(m.clarity).toBeGreaterThanOrEqual(0.4);
            expect(m.clarity).toBeLessThanOrEqual(1.0);
          }
        }
      }
    }
  });

  it('starts with 3 Concert Repertoire pieces unlocked, Auto-Suite enabled, and metronome click unmuted', () => {
    expect(PIECE_ORDER).toHaveLength(8);
    expect(STARTER_PIECES).toEqual(['morning_prelude', 'nocturne_velvet', 'gymnopedie_drift']);
    expect(PIECES.gymnopedie_drift.stepsPerBar).toBe(12);
    expect(PIECES.valse_triste.stepsPerBar).toBe(12);
    expect(PIECES.morning_prelude.stepsPerBar).toBe(16);

    const state = createInitialState();
    expect(state.piece).toBe('morning_prelude');
    expect(state.unlockedPieces).toEqual(['morning_prelude', 'nocturne_velvet', 'gymnopedie_drift']);
    expect(state.autoSuite).toBe(true);
    expect(state.metronomeClickMuted).toBe(false);

    const metrics = computeMetrics(state);
    expect(metrics.pieceId).toBe('morning_prelude');
    expect(metrics.repertoireMult).toBe(1);
  });

  it('unlocks, selects, and cycles Concert Repertoire pieces with wraparound and cost guards', () => {
    const state = createInitialState();

    // Cannot select locked piece or re-unlock starter piece
    expect(setPiece(state, 'valse_triste')).toBe(false);
    expect(state.piece).toBe('morning_prelude');
    expect(unlockPiece(state, 'nocturne_velvet')).toBe(false);

    // Forward & backward cycling across the 3 starter pieces
    expect(cyclePiece(state, 1)).toBe('nocturne_velvet');
    expect(state.piece).toBe('nocturne_velvet');
    expect(cyclePiece(state, 1)).toBe('gymnopedie_drift');
    expect(cyclePiece(state, 1)).toBe('morning_prelude'); // forward wraparound
    expect(cyclePiece(state, -1)).toBe('gymnopedie_drift'); // backward wraparound
    expect(cyclePiece(state, -1)).toBe('nocturne_velvet');

    // Insufficient & non-finite resonance guards
    state.resonance = PIECES.brandenburg_dialogue.unlockCost - 1;
    expect(unlockPiece(state, 'brandenburg_dialogue')).toBe(false);
    state.resonance = NaN;
    expect(unlockPiece(state, 'brandenburg_dialogue')).toBe(false);
    state.resonance = Infinity;
    expect(unlockPiece(state, 'brandenburg_dialogue')).toBe(false);

    // Unlock deducts cost, appends, and auto-selects
    state.resonance = PIECES.brandenburg_dialogue.unlockCost + 50;
    expect(unlockPiece(state, 'brandenburg_dialogue')).toBe(true);
    expect(state.resonance).toBe(50);
    expect(state.piece).toBe('brandenburg_dialogue');
    expect(state.unlockedPieces).toEqual([
      'morning_prelude',
      'nocturne_velvet',
      'gymnopedie_drift',
      'brandenburg_dialogue',
    ]);

    // Duplicate unlock does not charge again
    state.resonance = 1000;
    expect(unlockPiece(state, 'brandenburg_dialogue')).toBe(false);
    expect(state.resonance).toBe(1000);

    // Invalid IDs rejected cleanly
    // @ts-expect-error verifying runtime resilience against invalid piece id
    expect(setPiece(state, 'moonlight_sonata')).toBe(false);
    // @ts-expect-error verifying runtime resilience against invalid piece id
    expect(unlockPiece(state, 'moonlight_sonata')).toBe(false);

    // Auto-Suite and Metronome Click Mute toggles
    setAutoSuite(state, false);
    expect(state.autoSuite).toBe(false);
    setAutoSuite(state, true);
    expect(state.autoSuite).toBe(true);

    setMetronomeClickMuted(state, true);
    expect(state.metronomeClickMuted).toBe(true);
    setMetronomeClickMuted(state, false);
    expect(state.metronomeClickMuted).toBe(false);
  });

  it('applies permanent +4% global Repertoire collection bonus equally regardless of active piece and preserves Premiere & legacy saves', () => {
    const base = createInitialState();
    base.voices.cello = 2;
    base.voices.violin = 1;
    const baseMetrics = computeMetrics(base);
    expect(baseMetrics.repertoireMult).toBe(1);

    // Unlock all 5 extra pieces (+20% = 1.20x)
    const state = structuredClone(base);
    state.resonance = 100_000;
    const extraPieces = PIECE_ORDER.filter((id) => !STARTER_PIECES.includes(id));
    expect(extraPieces).toHaveLength(5);

    extraPieces.forEach((pieceId, idx) => {
      expect(unlockPiece(state, pieceId)).toBe(true);
      const m = computeMetrics(state);
      const expectedMult = 1 + (idx + 1) * REPERTOIRE_BONUS_PER_EXTRA_PIECE;
      expect(m.repertoireMult).toBeCloseTo(expectedMult, 10);
      expect(m.eraMult).toBeCloseTo(baseMetrics.eraMult * expectedMult, 10);
      expect(m.resPerSec).toBeCloseTo(baseMetrics.resPerSec * expectedMult, 10);
      expect(m.masteryPerSec).toBeCloseTo(baseMetrics.masteryPerSec * expectedMult, 10);
      // 6-term FormulaBar invariant holds strictly
      expect(m.resPerSec).toBeCloseTo(
        m.baseRate * m.harmonyMult * m.tempoMult * m.clarity * m.eraMult * m.boostMult,
        10
      );
    });

    // Zero listening penalty: switching between any of the 8 unlocked pieces keeps identical output
    const fullMetrics = computeMetrics(state);
    expect(fullMetrics.repertoireMult).toBeCloseTo(1.2, 10);
    for (const pieceId of PIECE_ORDER) {
      expect(setPiece(state, pieceId)).toBe(true);
      const m = computeMetrics(state);
      expect(m.pieceId).toBe(pieceId);
      expect(m.repertoireMult).toBeCloseTo(1.2, 10);
      expect(m.resPerSec).toBeCloseTo(fullMetrics.resPerSec, 10);
      expect(m.masteryPerSec).toBeCloseTo(fullMetrics.masteryPerSec, 10);
    }

    // Premiere preserves unlockedPieces, selected piece, autoSuite, and metronomeClickMuted
    setPiece(state, 'valse_triste');
    setAutoSuite(state, false);
    setMetronomeClickMuted(state, true);
    state.mastery = 100;
    const premRes = premiere(state);
    expect(premRes).not.toBeNull();
    expect(state.piece).toBe('valse_triste');
    expect(state.unlockedPieces).toEqual([...PIECE_ORDER]);
    expect(state.autoSuite).toBe(false);
    expect(state.metronomeClickMuted).toBe(true);
    expect(computeMetrics(state).repertoireMult).toBeCloseTo(1.2, 10);

    // Legacy v1 save migration without Repertoire fields
    const legacy = JSON.stringify({
      schemaVersion: 1,
      lastSavedAt: 12345,
      resonance: 500,
      mode: 'c_major',
    });
    const migrated = deserializeState(legacy, 20000);
    expect(migrated.piece).toBe('morning_prelude');
    expect(migrated.unlockedPieces).toEqual([...STARTER_PIECES]);
    expect(migrated.autoSuite).toBe(true);
    expect(migrated.metronomeClickMuted).toBe(false);

    // Dirty JSON sanitization & round-trip persistence
    const dirty = JSON.stringify({
      piece: 'midnight_fantasia', // locked -> falls back to morning_prelude
      unlockedPieces: ['bogus', 42, 'valse_triste', 'valse_triste'],
      autoSuite: 'yes',
      metronomeClickMuted: 1,
    });
    const sanitized = deserializeState(dirty, 20000);
    expect(sanitized.unlockedPieces).toEqual([
      'morning_prelude',
      'nocturne_velvet',
      'gymnopedie_drift',
      'valse_triste',
    ]);
    expect(sanitized.piece).toBe('morning_prelude');
    expect(sanitized.autoSuite).toBe(true);
    expect(sanitized.metronomeClickMuted).toBe(false);

    sanitized.piece = 'valse_triste';
    sanitized.autoSuite = false;
    sanitized.metronomeClickMuted = true;
    const roundTrip = deserializeState(serializeState(sanitized, 25000), 25000);
    expect(roundTrip.piece).toBe('valse_triste');
    expect(roundTrip.unlockedPieces).toEqual(sanitized.unlockedPieces);
    expect(roundTrip.autoSuite).toBe(false);
    expect(roundTrip.metronomeClickMuted).toBe(true);

    expect(normalizeUnlockedPieces('not-an-array')).toEqual([...STARTER_PIECES]);
  });

  it('tracks onboarding intro & first rehearsal checklist actions, premiere preservation, and legacy migration', () => {
    const state = createInitialState();
    expect(state.resonance).toBe(0);
    expect(state.voices.metronome).toBe(1);
    expect(state.introCompleted).toBe(false);
    expect(state.firstStepsDismissed).toBe(false);
    expect(state.firstStepsProgress).toEqual({
      hiredCello: false,
      tunedTempo: false,
      exploredMusic: false,
    });
    expect(areFirstStepsComplete(state)).toBe(false);

    // Purchasing metronome or failing to buy cello does not satisfy hiredCello
    expect(buyVoice(state, 'cello')).toBe(false);
    expect(state.firstStepsProgress.hiredCello).toBe(false);
    state.resonance = getVoiceCost(state, 'metronome');
    expect(buyVoice(state, 'metronome')).toBe(true);
    expect(state.firstStepsProgress.hiredCello).toBe(false);

    // Hiring Chamber Cello satisfies step 1
    state.resonance = getVoiceCost(state, 'cello');
    expect(buyVoice(state, 'cello')).toBe(true);
    expect(state.firstStepsProgress.hiredCello).toBe(true);
    expect(areFirstStepsComplete(state)).toBe(false);

    // Non-finite or unchanged default tempo does not satisfy tunedTempo
    setTempo(state, NaN);
    setTempo(state, DEFAULT_BPM);
    expect(state.firstStepsProgress.tunedTempo).toBe(false);
    setTempo(state, 92);
    expect(state.firstStepsProgress.tunedTempo).toBe(true);
    expect(areFirstStepsComplete(state)).toBe(false);

    // Mode change satisfies exploredMusic and completes all 3 steps
    setMode(state, 'd_dorian');
    expect(state.firstStepsProgress.exploredMusic).toBe(true);
    expect(areFirstStepsComplete(state)).toBe(true);

    // cyclePiece (default markExplored = true), setPiece, and unlockPiece satisfy exploredMusic,
    // while background Auto-Suite cyclePiece(state, 1, false) cycles without marking exploredMusic
    const pieceStateA = createInitialState();
    expect(cyclePiece(pieceStateA, 1, false)).toBe('nocturne_velvet');
    expect(pieceStateA.piece).toBe('nocturne_velvet');
    expect(pieceStateA.firstStepsProgress.exploredMusic).toBe(false);
    expect(cyclePiece(pieceStateA, 1)).toBe('gymnopedie_drift');
    expect(pieceStateA.firstStepsProgress.exploredMusic).toBe(true);

    const pieceStateB = createInitialState();
    expect(setPiece(pieceStateB, 'nocturne_velvet')).toBe(true);
    expect(pieceStateB.firstStepsProgress.exploredMusic).toBe(true);

    const pieceStateC = createInitialState();
    pieceStateC.resonance = PIECES.brandenburg_dialogue.unlockCost;
    expect(unlockPiece(pieceStateC, 'brandenburg_dialogue')).toBe(true);
    expect(pieceStateC.firstStepsProgress.exploredMusic).toBe(true);

    // completeIntro, reopenIntro, and dismissFirstSteps preserve game progress
    completeIntro(state);
    expect(state.introCompleted).toBe(true);
    dismissFirstSteps(state);
    expect(state.firstStepsDismissed).toBe(true);
    reopenIntro(state);
    expect(state.introCompleted).toBe(false);
    expect(state.firstStepsDismissed).toBe(true);
    expect(state.voices.cello).toBe(1);
    expect(state.firstStepsProgress).toEqual({
      hiredCello: true,
      tunedTempo: true,
      exploredMusic: true,
    });

    // Premiere preserves completed onboarding flags and firstStepsProgress, and permanently dismisses onboarding
    completeIntro(state);
    state.mastery = 100;
    const premResult = premiere(state);
    expect(premResult).not.toBeNull();
    expect(state.introCompleted).toBe(true);
    expect(state.firstStepsDismissed).toBe(true);
    expect(state.firstStepsProgress).toEqual({
      hiredCello: true,
      tunedTempo: true,
      exploredMusic: true,
    });

    const unDismissedState = createInitialState();
    unDismissedState.introCompleted = false;
    unDismissedState.firstStepsDismissed = false;
    unDismissedState.mastery = 100;
    expect(premiere(unDismissedState)).not.toBeNull();
    expect(unDismissedState.introCompleted).toBe(true);
    expect(unDismissedState.firstStepsDismissed).toBe(true);

    // Legacy v1 save WITH progress defaults introCompleted & firstStepsDismissed to true
    const legacyWithProgress = deserializeState(
      JSON.stringify({
        schemaVersion: 1,
        lastSavedAt: 12345,
        totalResonance: 500,
      }),
      20000
    );
    expect(legacyWithProgress.introCompleted).toBe(true);
    expect(legacyWithProgress.firstStepsDismissed).toBe(true);

    const legacyWithCello = deserializeState(
      JSON.stringify({
        schemaVersion: 1,
        lastSavedAt: 12345,
        voices: { metronome: 1, cello: 2 },
        bpm: 96,
        mode: 'd_dorian',
      }),
      20000
    );
    expect(legacyWithCello.introCompleted).toBe(true);
    expect(legacyWithCello.firstStepsDismissed).toBe(true);
    expect(legacyWithCello.firstStepsProgress).toEqual({
      hiredCello: true,
      tunedTempo: true,
      exploredMusic: true,
    });

    // Brand-new empty legacy save defaults introCompleted & firstStepsDismissed to false
    const emptyLegacy = deserializeState(
      JSON.stringify({
        schemaVersion: 1,
        lastSavedAt: 12345,
      }),
      20000
    );
    expect(emptyLegacy.introCompleted).toBe(false);
    expect(emptyLegacy.firstStepsDismissed).toBe(false);
    expect(emptyLegacy.firstStepsProgress).toEqual({
      hiredCello: false,
      tunedTempo: false,
      exploredMusic: false,
    });

    // Round-trip serialization preserves onboarding flags
    const roundTripOnboarding = deserializeState(serializeState(state, 30000), 30000);
    expect(roundTripOnboarding.introCompleted).toBe(true);
    expect(roundTripOnboarding.firstStepsDismissed).toBe(true);
    expect(roundTripOnboarding.firstStepsProgress).toEqual({
      hiredCello: true,
      tunedTempo: true,
      exploredMusic: true,
    });
  });

  it('defaults soundPalette to acoustic, supports switching, preserves across Premiere, and migrates legacy saves', () => {
    const state = createInitialState();
    expect(state.soundPalette).toBe('acoustic');

    expect(normalizeSoundPalette('acoustic')).toBe('acoustic');
    expect(normalizeSoundPalette('synth')).toBe('synth');
    expect(normalizeSoundPalette('8bit')).toBe('acoustic');
    expect(normalizeSoundPalette(null)).toBe('acoustic');
    expect(normalizeSoundPalette(42)).toBe('acoustic');

    setSoundPalette(state, 'synth');
    expect(state.soundPalette).toBe('synth');

    // Invalid runtime values are ignored cleanly
    // @ts-expect-error verifying runtime guard against invalid soundPalette
    setSoundPalette(state, 'chiptune');
    expect(state.soundPalette).toBe('synth');

    // Premiere preserves soundPalette selection
    state.mastery = 100;
    const premResult = premiere(state);
    expect(premResult).not.toBeNull();
    expect(state.soundPalette).toBe('synth');

    // Round-trip serialization preserves 'synth'
    const roundTripSynth = deserializeState(serializeState(state, 40_000), 40_000);
    expect(roundTripSynth.soundPalette).toBe('synth');

    setSoundPalette(state, 'acoustic');
    expect(state.soundPalette).toBe('acoustic');
    const roundTripAcoustic = deserializeState(serializeState(state, 41_000), 41_000);
    expect(roundTripAcoustic.soundPalette).toBe('acoustic');

    // Legacy v1 save without soundPalette defaults cleanly to 'acoustic'
    const legacy = deserializeState(
      JSON.stringify({
        schemaVersion: 1,
        lastSavedAt: 12345,
        soundEnabled: true,
        resonance: 250,
      }),
      50_000
    );
    expect(legacy.soundPalette).toBe('acoustic');
    expect(legacy.soundEnabled).toBe(true);

    // Dirty soundPalette in JSON sanitizes cleanly to 'acoustic'
    const dirty = deserializeState(
      JSON.stringify({
        schemaVersion: 1,
        soundPalette: 'invalid_engine',
      }),
      50_000
    );
    expect(dirty.soundPalette).toBe('acoustic');
  });
});
