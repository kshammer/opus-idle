<script lang="ts">
  import { formatDuration, formatNumber, getEraDef } from '../engine/sim';
  import type { GameState, Metrics } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    onPremiere: () => void;
  }

  let { gameState, metrics, onPremiere }: Props = $props();

  let masteryPct = $derived(Math.min(100, Math.max(0, gameState.mastery)));
  let resonanceGoal = $derived(metrics.era.premiereResonanceGoal);
  let resonancePct = $derived(
    resonanceGoal > 0 ? Math.min(100, (gameState.runResonance / resonanceGoal) * 100) : 100
  );
  let nextEraInfo = $derived(getEraDef(gameState.eraIndex + 1));
</script>

<div class="tab-stack">
  <section class="card" aria-label="Movement Mastery">
    <div class="card-header">
      <h2 class="card-title serif">Movement Mastery</h2>
      <span class="badge tabular" class:positive={masteryPct >= 100}>
        {masteryPct >= 100 ? '100% Complete' : `${masteryPct.toFixed(1)}%`}
      </span>
    </div>

    <div class="progress-track" role="progressbar" aria-valuenow={Math.round(masteryPct)} aria-valuemin={0} aria-valuemax={100}>
      <div class="progress-fill" class:positive={masteryPct >= 100} style="width: {masteryPct.toFixed(2)}%"></div>
    </div>

    <div class="progress-meta tabular">
      <span class="muted-text">
        Rate: +{(metrics.masteryPerSec * 60).toFixed(2)}%/min
      </span>
      <span class="muted-text">
        {#if masteryPct >= 100}
          Ready to Premiere
        {:else}
          Est. {formatDuration(metrics.secondsToFullMastery)} to 100%
        {/if}
      </span>
    </div>

    <div class="goal-divider"></div>

    <div class="goal-row tabular">
      <span class="muted-text">Or Premiere via Run Resonance</span>
      <span class="goal-val">
        {formatNumber(gameState.runResonance)} / {formatNumber(resonanceGoal)}
      </span>
    </div>
    <div class="progress-track thin">
      <div class="progress-fill" style="width: {resonancePct.toFixed(2)}%"></div>
    </div>
  </section>

  <section class="card acclaim-card" aria-label="Acclaim and Era">
    <div class="acclaim-row">
      <div>
        <span class="muted-text acclaim-label">Total Acclaim</span>
        <div class="acclaim-value serif tabular">{gameState.acclaim}</div>
      </div>
      <div class="acclaim-right tabular">
        <span class="badge accent">×{metrics.acclaimMult.toFixed(2)} Acclaim Bonus</span>
        <span class="muted-text">Premieres: {gameState.premieres}</span>
      </div>
    </div>
  </section>

  <section class="card era-card" aria-label="Current Era">
    <div class="card-header">
      <h2 class="card-title serif">Current Era: {metrics.era.name}</h2>
      <span class="badge accent tabular">×{metrics.era.baseMult.toFixed(2)}</span>
    </div>
    <p class="era-rule">{metrics.era.ruleText}</p>
    <p class="muted-text tabular">
      Combined Era × Acclaim multiplier: <strong>×{metrics.eraMult.toFixed(2)}</strong>
    </p>
  </section>

  <section class="card next-era-card" aria-label="Next Era Preview">
    <div class="card-header">
      <h2 class="card-title serif">Next: {nextEraInfo.era.name}</h2>
      <span class="badge slate tabular">×{nextEraInfo.era.baseMult.toFixed(2)}</span>
    </div>
    <p class="era-rule muted-text">{nextEraInfo.era.ruleText}</p>
    <p class="muted-text tabular">
      Premiere Resonance Goal: {formatNumber(nextEraInfo.era.premiereResonanceGoal)}
    </p>
  </section>

  <section class="card premiere-action-card">
    <button
      type="button"
      class="btn btn-primary premiere-btn tabular"
      disabled={!metrics.canPremiere}
      onclick={onPremiere}
    >
      {#if metrics.canPremiere}
        Premiere Movement (+{metrics.acclaimPreview} Acclaim)
      {:else}
        Reach 100% Mastery or {formatNumber(resonanceGoal)} Resonance
      {/if}
    </button>
    <p class="muted-text reset-note">
      Premiere resets Voices, Upgrades, Resonance, and Mastery while advancing to the next Era and keeping Acclaim, unlocked Musical Forms, unlocked Acoustic Venues, unlocked Principal Chairs, Patron Pass, and Boost time.
    </p>
  </section>
</div>

<style>
  .tab-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .progress-meta {
    margin-top: 7px;
    display: flex;
    justify-content: space-between;
    font-size: 0.76rem;
  }

  .goal-divider {
    height: 1px;
    background-color: var(--border);
    margin: 10px 0;
  }

  .goal-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-size: 0.76rem;
    margin-bottom: 5px;
  }

  .goal-val {
    font-weight: 600;
  }

  .progress-track.thin {
    height: 6px;
  }

  .acclaim-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .acclaim-label {
    font-size: 0.74rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .acclaim-value {
    font-size: 1.7rem;
    font-weight: 700;
    line-height: 1.15;
  }

  .acclaim-right {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    font-size: 0.78rem;
  }

  .era-rule {
    margin: 0 0 6px;
    font-size: 0.84rem;
  }

  .premiere-btn {
    width: 100%;
    min-height: 48px;
    font-size: 0.92rem;
  }

  .reset-note {
    margin: 8px 0 0;
    font-size: 0.75rem;
    line-height: 1.35;
  }
</style>
