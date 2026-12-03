<script lang="ts">
  import { MAX_AD_BOOST_SEC } from '../engine/data';
  import { formatDuration } from '../engine/sim';
  import type { GameState, SoundPalette, ThemeMode } from '../engine/types';
  import type { MonetizationService } from '../services/monetization';

  interface Props {
    gameState: GameState;
    monetization: MonetizationService;
    timeScale: number;
    statusMessage: string | null;
    onWatchBoost: () => void;
    onPurchasePatron: () => void;
    onRestorePurchases: () => void;
    onToggleSound: () => void;
    onSetSoundPalette: (palette: SoundPalette) => void;
    onToggleHaptics: () => void;
    onToggleNotifications: () => void;
    onSetTheme: (theme: ThemeMode) => void;
    onReplayIntro: () => void;
    onSetTimeScale: (scale: number) => void;
    onSimulateOfflineTest: () => void;
    onResetSave: () => void;
  }

  let {
    gameState,
    monetization,
    timeScale,
    statusMessage,
    onWatchBoost,
    onPurchasePatron,
    onRestorePurchases,
    onToggleSound,
    onSetSoundPalette,
    onToggleHaptics,
    onToggleNotifications,
    onSetTheme,
    onReplayIntro,
    onSetTimeScale,
    onSimulateOfflineTest,
    onResetSave,
  }: Props = $props();

  let confirmReset = $state(false);
  let boostFull = $derived(gameState.adBoostRemainingSec >= MAX_AD_BOOST_SEC);
</script>

<div class="tab-stack">
  {#if statusMessage}
    <div class="status-banner" role="status">{statusMessage}</div>
  {/if}

  <section class="card" aria-label="2x Rehearsal Boost">
    <div class="card-header">
      <h2 class="card-title serif">2× Rehearsal Boost</h2>
      {#if monetization.isMock}
        <span class="badge slate">Dev Preview Mode</span>
      {/if}
    </div>
    <p class="muted-text card-copy">
      Optional rewarded rehearsal boost. Grants +4h of 2× Resonance output and stacks up to 12h (never stacks above 2×).
    </p>
    <div class="boost-status-row tabular">
      <span class="muted-text">Status</span>
      {#if gameState.patronUnlocked}
        <span class="badge positive">Always Active (Patron)</span>
      {:else if gameState.adBoostRemainingSec > 0}
        <span class="badge accent">{formatDuration(gameState.adBoostRemainingSec)} remaining</span>
      {:else}
        <span class="badge">Inactive</span>
      {/if}
    </div>
    <button
      type="button"
      class="btn btn-primary full-btn tabular"
      disabled={gameState.patronUnlocked || boostFull}
      onclick={onWatchBoost}
    >
      {#if gameState.patronUnlocked}
        Always Active (Patron)
      {:else if boostFull}
        Boost Cap Reached (12h)
      {:else}
        Watch Rehearsal Boost (+4h 2×)
      {/if}
    </button>
  </section>

  <section class="card" aria-label="Concert Patron Pass">
    <div class="card-header">
      <h2 class="card-title serif">Concert Patron Pass ({monetization.patronPriceLabel})</h2>
      {#if monetization.isMock}
        <span class="badge slate">Dev Preview Mode</span>
      {/if}
    </div>
    <p class="muted-text card-copy">
      One-time purchase. Permanently activates 2× Rehearsal Boost and removes rewarded ads forever.
    </p>
    <div class="patron-actions">
      <button
        type="button"
        class="btn btn-primary patron-buy-btn"
        disabled={gameState.patronUnlocked}
        onclick={onPurchasePatron}
      >
        {gameState.patronUnlocked
          ? 'Patron Pass Active'
          : `Unlock Patron Pass (${monetization.patronPriceLabel})`}
      </button>
      <button type="button" class="btn btn-secondary" onclick={onRestorePurchases}>
        Restore Purchases
      </button>
    </div>
  </section>

  <section class="card" aria-label="Preferences">
    <div class="card-header">
      <h2 class="card-title serif">Preferences</h2>
    </div>

    <div class="pref-list">
      <div class="pref-row">
        <div>
          <div class="pref-name">Orchestra Audio</div>
          <div class="muted-text pref-desc">Live concert audio playback</div>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          class:btn-primary={gameState.soundEnabled}
          aria-pressed={gameState.soundEnabled}
          onclick={onToggleSound}
        >
          {gameState.soundEnabled ? 'On' : 'Muted'}
        </button>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-name">Sound Style</div>
          <div class="muted-text pref-desc">Recorded orchestral samples or minimalist synth</div>
        </div>
        <div class="theme-pills" role="radiogroup" aria-label="Sound Style">
          <button
            type="button"
            role="radio"
            aria-checked={gameState.soundPalette === 'acoustic'}
            class="btn btn-sm"
            class:btn-primary={gameState.soundPalette === 'acoustic'}
            onclick={() => onSetSoundPalette('acoustic')}
          >
            Acoustic
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={gameState.soundPalette === 'synth'}
            class="btn btn-sm"
            class:btn-primary={gameState.soundPalette === 'synth'}
            onclick={() => onSetSoundPalette('synth')}
          >
            Synth
          </button>
        </div>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-name">Haptics</div>
          <div class="muted-text pref-desc">Subtle tactile feedback on Android</div>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          class:btn-primary={gameState.hapticsEnabled}
          aria-pressed={gameState.hapticsEnabled}
          onclick={onToggleHaptics}
        >
          {gameState.hapticsEnabled ? 'On' : 'Off'}
        </button>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-name">Mastery Reminders</div>
          <div class="muted-text pref-desc">Notify when Movement reaches 100%</div>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          class:btn-primary={gameState.notificationsEnabled}
          aria-pressed={gameState.notificationsEnabled}
          onclick={onToggleNotifications}
        >
          {gameState.notificationsEnabled ? 'On' : 'Off'}
        </button>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-name">Theme</div>
          <div class="muted-text pref-desc">Concert program appearance</div>
        </div>
        <div class="theme-pills" role="radiogroup" aria-label="Theme">
          <button
            type="button"
            role="radio"
            aria-checked={gameState.theme === 'ivory'}
            class="btn btn-sm"
            class:btn-primary={gameState.theme === 'ivory'}
            onclick={() => onSetTheme('ivory')}
          >
            Ivory
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={gameState.theme === 'concert'}
            class="btn btn-sm"
            class:btn-primary={gameState.theme === 'concert'}
            onclick={() => onSetTheme('concert')}
          >
            Dark Hall
          </button>
        </div>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-name">Welcome Intro</div>
          <div class="muted-text pref-desc">Review the 3-slide orchestra guide</div>
        </div>
        <button type="button" class="btn btn-sm" onclick={onReplayIntro}>
          Replay
        </button>
      </div>
    </div>
  </section>

  <details class="card dev-details">
    <summary class="dev-summary">Dev Tools</summary>
    <div class="dev-body">
      <div class="dev-row">
        <span class="muted-text">Simulation Speed</span>
        <div class="speed-pills tabular">
          {#each [1, 10, 60] as scale (scale)}
            <button
              type="button"
              class="btn btn-sm"
              class:btn-primary={timeScale === scale}
              onclick={() => onSetTimeScale(scale)}
            >
              {scale}x
            </button>
          {/each}
        </div>
      </div>

      <div class="dev-actions">
        <button type="button" class="btn btn-secondary btn-sm" onclick={onSimulateOfflineTest}>
          +2h Offline Test
        </button>

        {#if !confirmReset}
          <button
            type="button"
            class="btn btn-danger btn-sm"
            onclick={() => (confirmReset = true)}
          >
            Reset Save
          </button>
        {:else}
          <div class="confirm-row">
            <button
              type="button"
              class="btn btn-danger btn-sm"
              onclick={() => {
                confirmReset = false;
                onResetSave();
              }}
            >
              Confirm Reset
            </button>
            <button
              type="button"
              class="btn btn-sm"
              onclick={() => (confirmReset = false)}
            >
              Cancel
            </button>
          </div>
        {/if}
      </div>
    </div>
  </details>
</div>

<style>
  .tab-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .status-banner {
    padding: 9px 12px;
    border-radius: 9px;
    background-color: var(--positive-soft);
    color: var(--positive);
    font-size: 0.82rem;
    font-weight: 600;
  }

  .card-copy {
    margin: 0 0 10px;
    font-size: 0.8rem;
  }

  .boost-status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    font-size: 0.82rem;
  }

  .full-btn {
    width: 100%;
  }

  .patron-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .patron-buy-btn {
    width: 100%;
  }

  .pref-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .pref-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .pref-name {
    font-size: 0.88rem;
    font-weight: 600;
  }

  .pref-desc {
    font-size: 0.74rem;
  }

  .theme-pills,
  .speed-pills,
  .confirm-row {
    display: flex;
    gap: 6px;
  }

  .dev-details {
    padding: 12px 14px;
  }

  .dev-summary {
    cursor: pointer;
    font-size: 0.84rem;
    font-weight: 700;
    color: var(--muted);
    user-select: none;
  }

  .dev-body {
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .dev-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .dev-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
</style>
