<script lang="ts">
  import { onMount } from 'svelte';
  import { getPieceStepCount } from './audio/repertoire';
  import type { SamplerLoadState } from './audio/sampler';
  import { createOrchestraSynth } from './audio/synth';
  import BeatGrid from './components/BeatGrid.svelte';
  import EnsembleTab from './components/EnsembleTab.svelte';
  import FirstStepsBanner from './components/FirstStepsBanner.svelte';
  import FormulaBar from './components/FormulaBar.svelte';
  import HallTab from './components/HallTab.svelte';
  import IntroModal from './components/IntroModal.svelte';
  import NowPlayingBar from './components/NowPlayingBar.svelte';
  import OfflineModal from './components/OfflineModal.svelte';
  import PatronTab from './components/PatronTab.svelte';
  import PremiereModal from './components/PremiereModal.svelte';
  import PremiereTab from './components/PremiereTab.svelte';
  import RepertoireModal from './components/RepertoireModal.svelte';
  import {
    buyUpgrade,
    buyVoice,
    claimEtude,
    completeIntro,
    computeMetrics,
    createInitialState,
    cyclePiece,
    dismissFirstSteps,
    formatNumber,
    grantRewardedBoost,
    premiere,
    reopenIntro,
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
  } from './engine/sim';
  import type {
    ArticulationId,
    ChairId,
    EtudeId,
    FormId,
    GameState,
    HallId,
    ModeId,
    MotifId,
    OfflineSummary,
    PieceId,
    PremiereResult,
    SoundPalette,
    ThemeMode,
    UpgradeId,
    VoiceId,
  } from './engine/types';
  import { successHaptic, tapHaptic } from './services/haptics';
  import { createMonetizationService } from './services/monetization';
  import {
    cancelMasteryReminder,
    requestNotificationPermission,
    scheduleMasteryReminder,
  } from './services/notifications';
  import { clearGameState, loadGameState, saveGameState } from './services/storage';

  type TabId = 'ensemble' | 'hall' | 'premiere' | 'patron';

  const synth = createOrchestraSynth();
  const monetization = createMonetizationService();

  let gameState = $state<GameState>(createInitialState());
  let loaded = $state(false);
  let activeTab = $state<TabId>('ensemble');
  let timeScale = $state(1);
  let currentStep = $state(0);
  let currentMeasure = $state(0);
  let offlineSummary = $state<OfflineSummary | null>(null);
  let premiereResult = $state<PremiereResult | null>(null);
  let repertoireOpen = $state(false);
  let statusMessage = $state<string | null>(null);
  let sampleStatus = $state<SamplerLoadState>(synth.getSampleStatus());

  let metrics = $derived(computeMetrics(gameState));

  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  let lastHiddenAtMs: number | null = null;

  function showStatus(message: string): void {
    statusMessage = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      statusMessage = null;
      statusTimer = null;
    }, 4000);
  }

  function persistNow(): void {
    if (!loaded) return;
    void saveGameState(gameState);
  }

  $effect(() => {
    const theme = gameState.theme;
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'concert' ? '#141312' : '#F7F4EE');
    }
  });

  onMount(() => {
    let destroyed = false;
    let lastTickPerf = performance.now();
    let stepTimer: ReturnType<typeof setTimeout> | null = null;
    let simTimer: ReturnType<typeof setInterval> | null = null;
    let saveTimer: ReturnType<typeof setInterval> | null = null;
    const unsubscribeSampleStatus = synth.onSampleStatusChange((status) => {
      sampleStatus = status;
    });

    const unlockAudioOnFirstGesture = () => {
      if (gameState.soundEnabled && !synth.isEnabled()) {
        void synth.setEnabled(true, gameState.soundPalette);
      } else if (gameState.soundEnabled) {
        void synth.resume();
      }
    };

    window.addEventListener('pointerdown', unlockAudioOnFirstGesture, { passive: true });

    const scheduleNextStep = () => {
      if (destroyed) return;
      const stepMs = 60_000 / Math.max(60, Math.min(140, gameState.bpm || 84)) / 4;
      stepTimer = setTimeout(() => {
        if (destroyed) return;
        if (document.visibilityState !== 'hidden') {
          const useLegacyFormSteps =
            gameState.piece === 'morning_prelude' && gameState.form !== 'strophic';
          const stepsPerBar = useLegacyFormSteps ? 16 : getPieceStepCount(gameState.piece);
          const next = (currentStep + 1) % stepsPerBar;
          if (next === 0) {
            const nextMeasure = currentMeasure + 1;
            if (
              nextMeasure % 16 === 0 &&
              gameState.autoSuite &&
              gameState.unlockedPieces.length > 1
            ) {
              cyclePiece(gameState, 1, false);
              persistNow();
            }
            currentMeasure = nextMeasure;
          }
          currentStep = next;
          synth.triggerStep(currentStep, currentMeasure, gameState);
        }
        scheduleNextStep();
      }, stepMs);
    };

    const handleVisibilityChange = () => {
      if (!loaded) return;
      if (document.visibilityState === 'hidden') {
        lastHiddenAtMs = Date.now();
        void saveGameState(gameState);
        void scheduleMasteryReminder(
          metrics.secondsToFullMastery,
          gameState.notificationsEnabled
        );
        void synth.suspend();
      } else if (document.visibilityState === 'visible') {
        void cancelMasteryReminder();
        lastTickPerf = performance.now();
        if (lastHiddenAtMs !== null) {
          const awaySec = Math.max(0, (Date.now() - lastHiddenAtMs) / 1000);
          lastHiddenAtMs = null;
          if (awaySec >= 60) {
            const summary = simulateOffline(gameState, awaySec);
            if (summary.appliedSeconds >= 60) {
              offlineSummary = summary;
            }
            void saveGameState(gameState);
          }
        }
        if (gameState.soundEnabled) {
          void synth.resume();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    void loadGameState().then((initial) => {
      if (destroyed) return;
      const elapsedSec = Math.max(0, (Date.now() - initial.lastSavedAt) / 1000);
      let appliedInitialOffline = false;
      if (elapsedSec >= 60) {
        const summary = simulateOffline(initial, elapsedSec);
        appliedInitialOffline = true;
        if (summary.appliedSeconds >= 60) {
          offlineSummary = summary;
        }
      }
      gameState = initial;
      synth.setHall(initial.hall);
      synth.setPalette(initial.soundPalette);
      loaded = true;
      if (document.visibilityState === 'hidden') {
        lastHiddenAtMs = Date.now();
      }
      if (appliedInitialOffline) {
        void saveGameState(gameState);
      }
      lastTickPerf = performance.now();
      void cancelMasteryReminder();

      simTimer = setInterval(() => {
        if (document.visibilityState === 'hidden') {
          lastTickPerf = performance.now();
          return;
        }
        const now = performance.now();
        const dtSec = Math.min(1.0, Math.max(0, (now - lastTickPerf) / 1000));
        lastTickPerf = now;
        if (dtSec > 0) {
          tick(gameState, dtSec * timeScale);
        }
      }, 100);

      saveTimer = setInterval(() => {
        if (!loaded || document.visibilityState === 'hidden') return;
        void saveGameState(gameState);
      }, 10_000);

      scheduleNextStep();
    });

    return () => {
      destroyed = true;
      unsubscribeSampleStatus();
      window.removeEventListener('pointerdown', unlockAudioOnFirstGesture);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (stepTimer) clearTimeout(stepTimer);
      if (simTimer) clearInterval(simTimer);
      if (saveTimer) clearInterval(saveTimer);
      if (statusTimer) clearTimeout(statusTimer);
      void synth.suspend();
    };
  });

  function handleBuyVoice(voiceId: VoiceId): void {
    if (buyVoice(gameState, voiceId)) {
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleBuyUpgrade(upgradeId: UpgradeId): void {
    if (buyUpgrade(gameState, upgradeId)) {
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleSetBpm(bpm: number): void {
    setTempo(gameState, bpm);
    persistNow();
  }

  function handleSetMode(modeId: ModeId): void {
    setMode(gameState, modeId);
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleUnlockForm(formId: FormId): void {
    if (unlockForm(gameState, formId)) {
      void successHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleSelectForm(formId: FormId): void {
    if (setForm(gameState, formId)) {
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleUnlockArticulation(articulationId: ArticulationId): void {
    if (unlockArticulation(gameState, articulationId)) {
      void successHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleSelectArticulation(articulationId: ArticulationId): void {
    if (setArticulation(gameState, articulationId)) {
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleUnlockChair(chairId: ChairId): void {
    if (unlockChair(gameState, chairId)) {
      void successHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleToggleChair(chairId: ChairId): void {
    if (toggleChair(gameState, chairId)) {
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleUnlockHall(hallId: HallId): void {
    if (unlockHall(gameState, hallId)) {
      synth.setHall(gameState.hall);
      void successHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleSelectHall(hallId: HallId): void {
    if (setHall(gameState, hallId)) {
      synth.setHall(gameState.hall);
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handlePremiere(): void {
    const result = premiere(gameState);
    if (!result) return;
    premiereResult = result;
    synth.playPremiereChord(gameState.mode, gameState.hall);
    void successHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleClaimEtude(etudeId: EtudeId): void {
    if (claimEtude(gameState, etudeId)) {
      synth.playEtudeCadence(gameState.mode, gameState.hall);
      void successHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleSetMotif(motifId: MotifId | null): void {
    if (setActiveMotif(gameState, motifId)) {
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleSelectPiece(pieceId: PieceId): void {
    if (setPiece(gameState, pieceId)) {
      currentStep = 0;
      currentMeasure = 0;
      void tapHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleUnlockPiece(pieceId: PieceId): void {
    if (unlockPiece(gameState, pieceId)) {
      currentStep = 0;
      currentMeasure = 0;
      void successHaptic(gameState.hapticsEnabled);
      persistNow();
    }
  }

  function handleCyclePiece(direction: 1 | -1): void {
    cyclePiece(gameState, direction);
    currentStep = 0;
    currentMeasure = 0;
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleToggleAutoSuite(): void {
    setAutoSuite(gameState, !gameState.autoSuite);
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleToggleMetronomeMute(): void {
    setMetronomeClickMuted(gameState, !gameState.metronomeClickMuted);
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  async function handleToggleSound(): Promise<void> {
    const next = !gameState.soundEnabled;
    gameState.soundEnabled = next;
    await synth.setEnabled(next, gameState.soundPalette);
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleSetSoundPalette(palette: SoundPalette): void {
    setSoundPalette(gameState, palette);
    synth.setPalette(gameState.soundPalette);
    if (gameState.soundEnabled && !synth.isEnabled()) {
      void synth.setEnabled(true, gameState.soundPalette);
    }
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleToggleHaptics(): void {
    gameState.hapticsEnabled = !gameState.hapticsEnabled;
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  async function handleToggleNotifications(): Promise<void> {
    if (!gameState.notificationsEnabled) {
      const granted = await requestNotificationPermission();
      if (granted) {
        gameState.notificationsEnabled = true;
        showStatus('Mastery reminders enabled.');
      } else {
        gameState.notificationsEnabled = false;
        showStatus('Notifications require Android permission (unavailable in browser preview).');
      }
    } else {
      gameState.notificationsEnabled = false;
      await cancelMasteryReminder();
      showStatus('Mastery reminders disabled.');
    }
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleSetTheme(theme: ThemeMode): void {
    gameState.theme = theme;
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  async function handleSelectIntroAudio(enabled: boolean): Promise<void> {
    gameState.soundEnabled = enabled;
    await synth.setEnabled(enabled, gameState.soundPalette);
    if (enabled) {
      synth.playEtudeCadence(gameState.mode, gameState.hall);
    }
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleCompleteIntro(): void {
    completeIntro(gameState);
    activeTab = 'ensemble';
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleDismissFirstSteps(): void {
    dismissFirstSteps(gameState);
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  function handleReplayIntro(): void {
    repertoireOpen = false;
    reopenIntro(gameState);
    void tapHaptic(gameState.hapticsEnabled);
    persistNow();
  }

  async function handleWatchBoost(): Promise<void> {
    const res = await monetization.watchRewardedBoost();
    if (res.granted) {
      grantRewardedBoost(gameState, res.durationSec);
      void successHaptic(gameState.hapticsEnabled);
      showStatus('2× Rehearsal Boost extended (+4h).');
      persistNow();
    }
  }

  async function handlePurchasePatron(): Promise<void> {
    const res = await monetization.purchasePatronPass();
    if (res.purchased) {
      unlockPatronPass(gameState);
      void successHaptic(gameState.hapticsEnabled);
      showStatus('Concert Patron Pass unlocked. Thank you!');
      persistNow();
    }
  }

  async function handleRestorePurchases(): Promise<void> {
    const res = await monetization.restorePurchases(gameState.patronUnlocked);
    if (res.patronUnlocked) {
      unlockPatronPass(gameState);
      showStatus('Patron Pass restored.');
    } else {
      showStatus('No previous Patron Pass purchase found.');
    }
    persistNow();
  }

  function handleSimulateOfflineTest(): void {
    const summary = simulateOffline(gameState, 7200);
    offlineSummary = summary;
    persistNow();
  }

  async function handleResetSave(): Promise<void> {
    await clearGameState();
    const fresh = createInitialState();
    fresh.soundEnabled = false;
    gameState = fresh;
    await synth.setEnabled(false, fresh.soundPalette);
    synth.setHall(fresh.hall);
    synth.setPalette(fresh.soundPalette);
    timeScale = 1;
    currentStep = 0;
    currentMeasure = 0;
    offlineSummary = null;
    premiereResult = null;
    repertoireOpen = false;
    await cancelMasteryReminder();
    await saveGameState(gameState);
    showStatus('Save data reset.');
  }
</script>

<div class="app-shell">
  <header class="app-header">
    <div class="header-top">
      <div class="brand-row">
        <h1 class="brand-title serif">Opus</h1>
        <span class="era-pill tabular">Era {metrics.era.roman}</span>
        {#if metrics.boostMult > 1}
          <span class="boost-chip tabular">2×</span>
        {/if}
        {#if timeScale > 1}
          <span class="boost-chip tabular">{timeScale}x</span>
        {/if}
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="sound-pill"
          class:active={gameState.soundEnabled}
          aria-pressed={gameState.soundEnabled}
          onclick={handleToggleSound}
        >
          <span>{gameState.soundEnabled ? 'Sound On' : 'Muted'}</span>
        </button>
      </div>
    </div>

    <div class="resource-row tabular">
      <div class="resonance-main">
        <span class="resonance-value">{formatNumber(gameState.resonance)}</span>
        <span class="resonance-unit">Resonance</span>
      </div>
      <span class="resonance-rate">+{formatNumber(metrics.resPerSec)}/s</span>
    </div>
  </header>

  <main class="main-content">
    <NowPlayingBar
      {gameState}
      {currentMeasure}
      {sampleStatus}
      soundPalette={gameState.soundPalette}
      soundEnabled={gameState.soundEnabled}
      onPrevPiece={() => handleCyclePiece(-1)}
      onNextPiece={() => handleCyclePiece(1)}
      onOpenRepertoire={() => (repertoireOpen = true)}
      onToggleAutoSuite={handleToggleAutoSuite}
    />

    <BeatGrid
      {gameState}
      {metrics}
      {currentStep}
      {currentMeasure}
    />

    <FormulaBar {metrics} />

    {#if loaded && gameState.introCompleted && !gameState.firstStepsDismissed}
      <FirstStepsBanner
        {gameState}
        {metrics}
        onEnsembleTab={activeTab === 'ensemble'}
        onHireCello={() => handleBuyVoice('cello')}
        onDismiss={handleDismissFirstSteps}
      />
    {/if}

    {#if activeTab === 'ensemble'}
      <EnsembleTab
        {gameState}
        {metrics}
        onBuyVoice={handleBuyVoice}
        onSetBpm={handleSetBpm}
        onSetMode={handleSetMode}
        onUnlockForm={handleUnlockForm}
        onSelectForm={handleSelectForm}
        onUnlockArticulation={handleUnlockArticulation}
        onSelectArticulation={handleSelectArticulation}
        onUnlockChair={handleUnlockChair}
        onToggleChair={handleToggleChair}
      />
    {:else if activeTab === 'hall'}
      <HallTab
        {gameState}
        {metrics}
        onBuyUpgrade={handleBuyUpgrade}
        onUnlockHall={handleUnlockHall}
        onSelectHall={handleSelectHall}
      />
    {:else if activeTab === 'premiere'}
      <PremiereTab
        {gameState}
        {metrics}
        onPremiere={handlePremiere}
        onClaimEtude={handleClaimEtude}
        onSetMotif={handleSetMotif}
      />
    {:else}
      <PatronTab
        {gameState}
        {monetization}
        {timeScale}
        {statusMessage}
        onWatchBoost={handleWatchBoost}
        onPurchasePatron={handlePurchasePatron}
        onRestorePurchases={handleRestorePurchases}
        onToggleSound={handleToggleSound}
        onSetSoundPalette={handleSetSoundPalette}
        onToggleHaptics={handleToggleHaptics}
        onToggleNotifications={handleToggleNotifications}
        onSetTheme={handleSetTheme}
        onReplayIntro={handleReplayIntro}
        onSetTimeScale={(s) => (timeScale = s)}
        onSimulateOfflineTest={handleSimulateOfflineTest}
        onResetSave={handleResetSave}
      />
    {/if}
  </main>

  <nav class="bottom-nav" aria-label="Primary Navigation">
    <button
      type="button"
      class="nav-btn"
      class:active={activeTab === 'ensemble'}
      aria-current={activeTab === 'ensemble' ? 'page' : undefined}
      onclick={() => (activeTab = 'ensemble')}
    >
      <span>Ensemble</span>
    </button>

    <button
      type="button"
      class="nav-btn"
      class:active={activeTab === 'hall'}
      aria-current={activeTab === 'hall' ? 'page' : undefined}
      onclick={() => (activeTab = 'hall')}
    >
      <span>Hall</span>
    </button>

    <button
      type="button"
      class="nav-btn"
      class:active={activeTab === 'premiere'}
      aria-current={activeTab === 'premiere' ? 'page' : undefined}
      onclick={() => (activeTab = 'premiere')}
    >
      {#if metrics.canPremiere || metrics.claimableEtudes.length > 0}
        <span
          class="nav-dot"
          role="img"
          aria-label={metrics.canPremiere ? 'Premiere Ready' : 'Etude Ready'}
        ></span>
      {/if}
      <span>Premiere</span>
    </button>

    <button
      type="button"
      class="nav-btn"
      class:active={activeTab === 'patron'}
      aria-current={activeTab === 'patron' ? 'page' : undefined}
      onclick={() => (activeTab = 'patron')}
    >
      <span>Patron</span>
    </button>
  </nav>

  {#if loaded && !gameState.introCompleted && !offlineSummary && !premiereResult && !repertoireOpen}
    <IntroModal
      {gameState}
      onSelectAudio={handleSelectIntroAudio}
      onComplete={handleCompleteIntro}
    />
  {/if}

  {#if offlineSummary}
    <OfflineModal
      summary={offlineSummary}
      patronUnlocked={gameState.patronUnlocked}
      onDismiss={() => (offlineSummary = null)}
    />
  {/if}

  {#if premiereResult}
    <PremiereModal
      result={premiereResult}
      onDismiss={() => (premiereResult = null)}
    />
  {/if}

  {#if repertoireOpen}
    <RepertoireModal
      {gameState}
      {metrics}
      onSelectPiece={handleSelectPiece}
      onUnlockPiece={handleUnlockPiece}
      onToggleAutoSuite={handleToggleAutoSuite}
      onToggleMetronomeMute={handleToggleMetronomeMute}
      onSetSoundPalette={handleSetSoundPalette}
      onDismiss={() => (repertoireOpen = false)}
    />
  {/if}
</div>
