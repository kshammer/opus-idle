<script lang="ts">
  import {
    ETUDES,
    ETUDE_ORDER,
    ETUDE_PASSIVE_CAP_BONUS,
    ETUDE_PASSIVE_MASTERY_BONUS,
    MOTIFS,
  } from '../engine/data';
  import { formatDuration, formatNumber, getEraDef } from '../engine/sim';
  import type { EtudeId, GameState, Metrics, MotifId } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    onPremiere: () => void;
    onClaimEtude: (etudeId: EtudeId) => void;
    onSetMotif: (motifId: MotifId | null) => void;
  }

  let { gameState, metrics, onPremiere, onClaimEtude, onSetMotif }: Props = $props();

  let masteryPct = $derived(Math.min(100, Math.max(0, gameState.mastery)));
  let resonanceGoal = $derived(metrics.era.premiereResonanceGoal);
  let resonancePct = $derived(
    resonanceGoal > 0 ? Math.min(100, (gameState.runResonance / resonanceGoal) * 100) : 100
  );
  let nextEraInfo = $derived(getEraDef(gameState.eraIndex + 1));
  let completedCount = $derived(metrics.completedEtudes.length);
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

  <section class="card etudes-card" aria-label="Conservatory Etudes">
    <div class="card-header">
      <h2 class="card-title serif">Conservatory Etudes</h2>
      <span class="badge tabular" class:positive={completedCount > 0}>
        {completedCount}/4 Certified
      </span>
    </div>
    <p class="etude-passive muted-text tabular">
      {#if completedCount > 0}
        Passive Conservatory bonus: +{(completedCount * ETUDE_PASSIVE_CAP_BONUS).toFixed(2)} Harmony Cap · +{Math.round(completedCount * ETUDE_PASSIVE_MASTERY_BONUS * 100)}% Mastery
      {:else}
        Each certified Etude grants +0.05 Harmony Cap &amp; +4% Mastery, plus a toggleable Encore Motif.
      {/if}
    </p>

    <div class="etude-list">
      {#each ETUDE_ORDER as etudeId (etudeId)}
        {@const etude = ETUDES[etudeId]}
        {@const motif = MOTIFS[etude.motifId]}
        {@const completed = metrics.completedEtudes.includes(etudeId)}
        {@const claimable = metrics.claimableEtudes.includes(etudeId)}
        {@const motifActive = metrics.activeMotif === motif.id}
        <div
          class="etude-row"
          class:completed
          class:claimable
          class:motif-active={motifActive}
        >
          <div class="etude-info">
            <div class="etude-head">
              <span class="etude-title">{etude.roman}. {etude.name}</span>
              {#if completed}
                <span class="etude-tag">{motif.tag}</span>
              {:else if claimable}
                <span class="etude-tag ready">Ready</span>
              {/if}
            </div>
            {#if completed}
              <span class="etude-detail muted-text tabular">
                <strong>{motif.name}</strong> · {motif.summary}
              </span>
            {:else}
              <span class="etude-detail muted-text">{etude.goal}</span>
              <span class="etude-reward muted-text tabular">
                Encore: {motif.name} ({motif.summary})
              </span>
            {/if}
          </div>

          {#if !completed}
            <button
              type="button"
              class="btn btn-sm etude-btn tabular"
              class:btn-primary={claimable}
              disabled={!claimable}
              onclick={() => onClaimEtude(etudeId)}
            >
              {claimable ? 'Certify' : 'Locked'}
            </button>
          {:else}
            <button
              type="button"
              role="switch"
              aria-checked={motifActive}
              aria-label={`Toggle ${motif.name}`}
              class="btn btn-sm motif-switch tabular"
              class:active={motifActive}
              onclick={() => onSetMotif(motifActive ? null : motif.id)}
            >
              {motifActive ? 'Active' : 'Off'}
            </button>
          {/if}
        </div>
      {/each}
    </div>
  </section>

  <section class="card era-card" aria-label="Current Era">
    <div class="card-header">
      <h2 class="card-title serif">Current Era: {metrics.era.name}</h2>
      <span class="badge accent tabular">×{metrics.era.baseMult.toFixed(2)}</span>
    </div>
    <p class="era-rule">{metrics.era.ruleText}</p>
    <p class="muted-text tabular">
      Combined Era × Acclaim{#if metrics.repertoireMult > 1} × Repertoire (×{metrics.repertoireMult.toFixed(2)}){/if} multiplier: <strong>×{metrics.eraMult.toFixed(2)}</strong>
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
      Premiere resets Voices, Upgrades, Resonance, and Mastery while advancing to the next Era and keeping Acclaim, unlocked Concert Repertoire pieces, unlocked Musical Forms, unlocked Articulations, unlocked Acoustic Venues, unlocked Principal Chairs, Conservatory Etudes, Encore Motifs, Patron Pass, and Boost time.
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

  .etude-passive {
    margin: 0 0 10px;
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .etude-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .etude-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
  }

  .etude-row.claimable {
    border-color: color-mix(in srgb, var(--positive) 45%, var(--border) 55%);
    background-color: color-mix(in srgb, var(--positive-soft) 50%, var(--card-subtle) 50%);
  }

  .etude-row.motif-active {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border) 55%);
    background-color: color-mix(in srgb, var(--accent-soft) 55%, var(--card-subtle) 45%);
  }

  .etude-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .etude-head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
  }

  .etude-title {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ink);
  }

  .etude-tag {
    font-size: 0.66rem;
    font-weight: 600;
    color: var(--accent);
  }

  .etude-tag.ready {
    color: var(--positive);
  }

  .etude-detail,
  .etude-reward {
    font-size: 0.7rem;
    line-height: 1.3;
  }

  .etude-btn,
  .motif-switch {
    flex-shrink: 0;
    min-width: 78px;
    font-size: 0.74rem;
  }

  .motif-switch.active {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent);
  }
</style>
