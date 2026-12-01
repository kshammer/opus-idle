<script lang="ts">
  import { areFirstStepsComplete, formatNumber, getVoiceCost } from '../engine/sim';
  import type { GameState, Metrics } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    onEnsembleTab: boolean;
    onHireCello: () => void;
    onDismiss: () => void;
  }

  let { gameState, metrics, onEnsembleTab, onHireCello, onDismiss }: Props = $props();

  let progress = $derived(gameState.firstStepsProgress);
  let doneCount = $derived(
    (progress.hiredCello ? 1 : 0) +
      (progress.tunedTempo ? 1 : 0) +
      (progress.exploredMusic ? 1 : 0)
  );
  let allComplete = $derived(areFirstStepsComplete(gameState));

  let celloCost = $derived(getVoiceCost(gameState, 'cello'));
  let canAffordCello = $derived(gameState.resonance >= celloCost);
  let celloWaitSec = $derived.by(() => {
    if (
      !Number.isFinite(celloCost) ||
      !Number.isFinite(gameState.resonance) ||
      !Number.isFinite(metrics.resPerSec) ||
      metrics.resPerSec <= 0
    ) {
      return 0;
    }
    const remaining = celloCost - gameState.resonance;
    if (!Number.isFinite(remaining) || remaining <= 0) return 0;
    const sec = Math.ceil(remaining / metrics.resPerSec);
    return Number.isFinite(sec) ? Math.max(1, sec) : 0;
  });
</script>

<section class="card first-steps-card" aria-label="First Rehearsal Checklist">
  <div class="card-header first-steps-header">
    <div class="title-group">
      <h2 class="card-title serif">First Rehearsal</h2>
      <span class="badge tabular" class:positive={allComplete} class:accent={!allComplete}>
        {doneCount} / 3
      </span>
    </div>

    <button type="button" class="dismiss-btn" onclick={onDismiss}>
      Dismiss
    </button>
  </div>

  <ul class="steps-list">
    <li class="step-row" class:done={progress.hiredCello}>
      <span class="step-check" aria-hidden="true">{progress.hiredCello ? '✓' : '1'}</span>
      <div class="step-body">
        <div class="step-title">
          <strong>Hire Chamber Cello</strong>
          <span class="muted-text tabular">({formatNumber(celloCost)} Res)</span>
        </div>
        {#if !progress.hiredCello}
          <p class="step-desc muted-text tabular">
            {#if canAffordCello}
              {onEnsembleTab
                ? 'Ready! Tap Hire on Chamber Cello below.'
                : 'Ready! Switch to the Ensemble tab to hire Chamber Cello.'}
            {:else if celloWaitSec > 0}
              Gathering {formatNumber(celloCost)} Res (~{celloWaitSec}s)...
            {:else}
              Gathering {formatNumber(celloCost)} Res...
            {/if}
          </p>
          {#if canAffordCello && onEnsembleTab}
            <button
              type="button"
              class="btn btn-primary btn-sm quick-hire-btn tabular"
              onclick={onHireCello}
            >
              Hire Cello ({formatNumber(celloCost)} Res)
            </button>
          {/if}
        {/if}
      </div>
    </li>

    <li class="step-row" class:done={progress.tunedTempo}>
      <span class="step-check" aria-hidden="true">{progress.tunedTempo ? '✓' : '2'}</span>
      <div class="step-body">
        <div class="step-title">
          <strong>Tune your Tempo (BPM)</strong>
        </div>
        {#if !progress.tunedTempo}
          <p class="step-desc muted-text tabular">
            Slide Tempo toward your {metrics.optimalBpm} BPM sweet spot for faster Resonance with
            100% Clarity.
          </p>
        {/if}
      </div>
    </li>

    <li class="step-row" class:done={progress.exploredMusic}>
      <span class="step-check" aria-hidden="true">{progress.exploredMusic ? '✓' : '3'}</span>
      <div class="step-body">
        <div class="step-title">
          <strong>Explore the Music</strong>
        </div>
        {#if !progress.exploredMusic}
          <p class="step-desc muted-text">
            Try another Musical Mode below or tap ‹ › on Now Playing to hear another piece.
          </p>
        {/if}
      </div>
    </li>
  </ul>

  {#if allComplete}
    <div class="complete-box">
      <p class="complete-copy">
        First Rehearsal complete! Keep building toward Solo Violin, Hall Acoustics, and your first
        Premiere.
      </p>
      <button type="button" class="btn btn-primary btn-sm continue-btn" onclick={onDismiss}>
        Continue
      </button>
    </div>
  {/if}
</section>

<style>
  .first-steps-card {
    border-left: 3px solid var(--accent);
    padding: 12px 14px;
  }

  .first-steps-header {
    margin-bottom: 8px;
  }

  .title-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .dismiss-btn {
    font-size: 0.76rem;
    font-weight: 600;
    color: var(--muted);
    padding: 3px 6px;
    border-radius: 6px;
  }

  .dismiss-btn:hover {
    color: var(--ink);
  }

  .steps-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .step-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 7px 9px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
  }

  .step-row.done {
    opacity: 0.76;
    border-color: color-mix(in srgb, var(--positive) 35%, var(--border) 65%);
  }

  .step-check {
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 0.72rem;
    font-weight: 700;
    border: 1px solid var(--border);
    background-color: var(--card);
    color: var(--muted);
    margin-top: 1px;
  }

  .step-row.done .step-check {
    border-color: transparent;
    background-color: var(--positive-soft);
    color: var(--positive);
  }

  .step-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .step-title {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 0.83rem;
  }

  .step-row.done .step-title strong {
    text-decoration: line-through;
    color: var(--muted);
  }

  .step-desc {
    margin: 0;
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .quick-hire-btn {
    align-self: flex-start;
    margin-top: 4px;
  }

  .complete-box {
    margin-top: 10px;
    padding: 9px 10px;
    border-radius: 9px;
    background-color: var(--positive-soft);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .complete-copy {
    margin: 0;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--positive);
    line-height: 1.35;
  }

  .continue-btn {
    width: 100%;
  }
</style>
