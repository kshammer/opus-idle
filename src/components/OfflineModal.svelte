<script lang="ts">
  import { formatDuration, formatNumber } from '../engine/sim';
  import type { OfflineSummary } from '../engine/types';

  interface Props {
    summary: OfflineSummary;
    patronUnlocked: boolean;
    onDismiss: () => void;
  }

  let { summary, patronUnlocked, onDismiss }: Props = $props();

  let boostActive = $derived(patronUnlocked || summary.boostUsedSeconds > 0);
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') onDismiss(); }} />

<div class="modal-backdrop" role="presentation" onclick={onDismiss}>
  <div
    class="modal-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="offline-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.key === 'Escape' && onDismiss()}
  >
    <div class="modal-eyebrow">Rehearsal Summary</div>
    <h2 id="offline-title" class="serif modal-title">Welcome Back</h2>
    <p class="muted-text modal-sub">
      Your ensemble rehearsed while you were away.
    </p>

    <div class="stats-grid tabular">
      <div class="stat-row">
        <span class="muted-text">Elapsed Time</span>
        <strong>
          {formatDuration(summary.appliedSeconds)}
          {#if summary.capped}
            <span class="badge">Capped</span>
          {/if}
        </strong>
      </div>
      <div class="stat-row">
        <span class="muted-text">Resonance Earned</span>
        <strong class="positive-text">+{formatNumber(summary.resonanceGained)}</strong>
      </div>
      <div class="stat-row">
        <span class="muted-text">Movement Mastery</span>
        <strong>
          {summary.masteryBefore.toFixed(1)}% → {summary.masteryAfter.toFixed(1)}%
          {#if summary.hitFullMastery}
            <span class="badge positive">Ready</span>
          {/if}
        </strong>
      </div>
      <div class="stat-row">
        <span class="muted-text">Rehearsal Boost</span>
        {#if patronUnlocked}
          <span class="badge positive">2× Patron Active</span>
        {:else if summary.boostUsedSeconds > 0}
          <span class="badge accent">2× Boost ({formatDuration(summary.boostUsedSeconds)})</span>
        {:else}
          <span class="badge">1× Standard</span>
        {/if}
      </div>
    </div>

    {#if boostActive && !patronUnlocked && summary.boostUsedSeconds < summary.appliedSeconds}
      <p class="muted-text boost-note tabular">
        2× Rehearsal Boost covered {formatDuration(summary.boostUsedSeconds)} of this session.
      </p>
    {/if}

    <button type="button" class="btn btn-primary modal-btn" onclick={onDismiss}>
      Resume Conducting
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
    margin-bottom: 14px;
  }

  .stat-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.84rem;
  }

  .positive-text {
    color: var(--positive);
  }

  .boost-note {
    margin: -6px 0 12px;
    font-size: 0.75rem;
  }

  .modal-btn {
    width: 100%;
  }
</style>
