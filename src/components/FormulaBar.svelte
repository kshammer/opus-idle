<script lang="ts">
  import { formatNumber } from '../engine/sim';
  import type { Metrics } from '../engine/types';

  interface Props {
    metrics: Metrics;
  }

  let { metrics }: Props = $props();

  let clarityWarning = $derived(metrics.clarity < 0.995);
  let boostActive = $derived(metrics.boostMult > 1);
</script>

<section class="card formula-card" aria-label="Resonance Production Formula">
  <div class="formula-top">
    <span class="formula-heading">Resonance / sec</span>
    <span class="formula-total tabular">= {formatNumber(metrics.resPerSec)}/s</span>
  </div>

  <div class="formula-terms tabular" aria-label="Multiplier breakdown">
    <div class="term">
      <span class="term-label">Base</span>
      <span class="term-val">{formatNumber(metrics.baseRate)}</span>
    </div>
    <span class="op">×</span>
    <div class="term">
      <span class="term-label">Harmony</span>
      <span class="term-val">{metrics.harmonyMult.toFixed(2)}</span>
    </div>
    <span class="op">×</span>
    <div class="term">
      <span class="term-label">Tempo</span>
      <span class="term-val">{metrics.tempoMult.toFixed(2)}</span>
    </div>
    <span class="op">×</span>
    <div class="term" class:warn={clarityWarning} class:ok={!clarityWarning}>
      <span class="term-label">Clarity</span>
      <span class="term-val">{metrics.clarity.toFixed(2)}</span>
    </div>
    <span class="op">×</span>
    <div class="term">
      <span class="term-label">Era</span>
      <span class="term-val">{metrics.eraMult.toFixed(2)}</span>
    </div>
    <span class="op">×</span>
    <div class="term" class:boost={boostActive}>
      <span class="term-label">Boost</span>
      <span class="term-val">{metrics.boostMult.toFixed(1)}</span>
    </div>
  </div>

  {#if clarityWarning && metrics.clarityHint}
    <div class="hint-banner" role="status">
      {metrics.clarityHint}
    </div>
  {/if}
</section>

<style>
  .formula-card {
    padding: 11px 13px;
  }

  .formula-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
  }

  .formula-heading {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .formula-total {
    font-size: 0.92rem;
    font-weight: 700;
    color: var(--ink);
  }

  .formula-terms {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
    padding: 7px 8px;
    border-radius: 8px;
    background-color: var(--card-subtle);
    border: 1px solid var(--border);
  }

  .term {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
  }

  .term-label {
    font-size: 0.62rem;
    color: var(--muted);
    letter-spacing: 0.02em;
  }

  .term-val {
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--ink);
  }

  .term.ok .term-val {
    color: var(--positive);
  }

  .term.warn .term-val {
    color: var(--warning);
  }

  .term.boost .term-val {
    color: var(--accent);
  }

  .op {
    font-size: 0.72rem;
    color: var(--muted);
    padding-top: 10px;
  }
</style>
