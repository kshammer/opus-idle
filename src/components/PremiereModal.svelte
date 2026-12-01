<script lang="ts">
  import { formatNumber } from '../engine/sim';
  import type { PremiereResult } from '../engine/types';

  interface Props {
    result: PremiereResult;
    onDismiss: () => void;
  }

  let { result, onDismiss }: Props = $props();
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') onDismiss(); }} />

<div class="modal-backdrop" role="presentation" onclick={onDismiss}>
  <div
    class="modal-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="premiere-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.key === 'Escape' && onDismiss()}
  >
    <div class="modal-eyebrow">Movement #{result.premieres} Premiered</div>
    <h2 id="premiere-title" class="serif modal-title">Ovation in the Hall</h2>
    <p class="muted-text modal-sub">
      Your ensemble enters a new musical era.
    </p>

    <div class="stats-grid tabular">
      <div class="stat-row">
        <span class="muted-text">Acclaim Earned</span>
        <strong class="accent-text">+{result.acclaimGained} Acclaim</strong>
      </div>
      <div class="stat-row">
        <span class="muted-text">Total Acclaim</span>
        <strong>{result.totalAcclaim} (+{Math.round(result.totalAcclaim * 25)}% Era)</strong>
      </div>
      <div class="stat-row">
        <span class="muted-text">Unlocked Era</span>
        <strong>{result.newEra.name}</strong>
      </div>
      <div class="stat-row">
        <span class="muted-text">Era Resonance Goal</span>
        <strong>{formatNumber(result.newEra.premiereResonanceGoal)}</strong>
      </div>
    </div>

    <div class="era-rule-box">
      {result.newEra.ruleText}
    </div>

    <button type="button" class="btn btn-primary modal-btn" onclick={onDismiss}>
      Begin Rehearsal
    </button>
  </div>
</div>

<style>
  .modal-eyebrow {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: 2px;
  }

  .modal-title {
    margin: 0 0 4px;
    font-size: 1.35rem;
  }

  .modal-sub {
    margin: 0 0 14px;
    font-size: 0.84rem;
  }

  .stats-grid {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px;
    border-radius: 10px;
    background-color: var(--card-subtle);
    border: 1px solid var(--border);
    margin-bottom: 10px;
  }

  .stat-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.84rem;
  }

  .accent-text {
    color: var(--accent);
  }

  .era-rule-box {
    padding: 9px 11px;
    border-radius: 8px;
    background-color: var(--accent-soft);
    color: var(--accent);
    font-size: 0.8rem;
    font-weight: 600;
    margin-bottom: 14px;
  }

  .modal-btn {
    width: 100%;
  }
</style>
