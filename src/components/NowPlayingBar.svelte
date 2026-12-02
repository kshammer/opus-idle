<script lang="ts">
  import { getPieceSectionLabel } from '../audio/repertoire';
  import type { SamplerLoadState } from '../audio/sampler';
  import { PIECES, PIECE_ORDER } from '../engine/data';
  import type { GameState } from '../engine/types';

  interface Props {
    gameState: GameState;
    currentMeasure: number;
    sampleStatus?: SamplerLoadState;
    onPrevPiece: () => void;
    onNextPiece: () => void;
    onOpenRepertoire: () => void;
    onToggleAutoSuite: () => void;
  }

  let {
    gameState,
    currentMeasure,
    sampleStatus = 'idle',
    onPrevPiece,
    onNextPiece,
    onOpenRepertoire,
    onToggleAutoSuite,
  }: Props = $props();

  let pieceDef = $derived(PIECES[gameState.piece] ?? PIECES.morning_prelude);
  let meterLabel = $derived(pieceDef.meter ?? (pieceDef.stepsPerBar === 12 ? '3/4' : '4/4'));
  let sectionLabel = $derived(getPieceSectionLabel(pieceDef.id, currentMeasure));
  let unlockedCount = $derived(gameState.unlockedPieces.length);
  let totalCount = PIECE_ORDER.length;
</script>

<section class="card now-playing-bar" aria-label="Concert Program">
  <div class="np-main-row">
    <button
      type="button"
      class="np-step-btn"
      aria-label="Previous piece"
      disabled={unlockedCount <= 1}
      onclick={onPrevPiece}
    >
      ‹
    </button>

    <button
      type="button"
      class="np-center"
      aria-label={`Open Concert Repertoire — currently playing ${pieceDef.title}`}
      onclick={onOpenRepertoire}
    >
      <div class="np-title-row">
        <span class="serif np-title">{pieceDef.title}</span>
        <span class="np-meter tabular">{meterLabel}</span>
      </div>
      <span class="muted-text np-meta tabular">
        {pieceDef.subtitle} · {sectionLabel} · {unlockedCount}/{totalCount}
      </span>
    </button>

    <button
      type="button"
      class="np-step-btn"
      aria-label="Next piece"
      disabled={unlockedCount <= 1}
      onclick={onNextPiece}
    >
      ›
    </button>

    <button
      type="button"
      role="switch"
      aria-checked={gameState.autoSuite}
      aria-label="Toggle Auto-Suite concert cycle"
      class="np-suite-pill"
      class:active={gameState.autoSuite}
      onclick={onToggleAutoSuite}
    >
      Suite
    </button>
  </div>

  <div class="np-engine-row">
    <span class="np-engine-pill">Engine: Sampled Orchestra</span>
    {#if sampleStatus === 'loading'}
      <span class="np-loading-tag" aria-live="polite">Loading samples…</span>
    {/if}
  </div>
</section>

<style>
  .now-playing-bar {
    padding: 7px 9px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .np-main-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .np-engine-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 2px;
  }

  .np-engine-pill {
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    color: var(--muted);
  }

  .np-loading-tag {
    font-size: 0.62rem;
    font-weight: 500;
    color: var(--muted);
  }

  .np-step-btn {
    width: 32px;
    height: 36px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    color: var(--ink);
    font-size: 1.15rem;
    line-height: 1;
    font-weight: 600;
  }

  .np-step-btn:not(:disabled):active {
    opacity: 0.78;
  }

  .np-center {
    flex: 1;
    min-width: 0;
    padding: 2px 4px;
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
    gap: 1px;
  }

  .np-center:active {
    background-color: var(--card-subtle);
  }

  .np-title-row {
    width: 100%;
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }

  .np-title {
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .np-meter {
    flex-shrink: 0;
    font-size: 0.65rem;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    color: var(--muted);
  }

  .np-meta {
    width: 100%;
    font-size: 0.71rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .np-suite-pill {
    flex-shrink: 0;
    min-height: 32px;
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    color: var(--muted);
    font-size: 0.71rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .np-suite-pill.active {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent);
  }
</style>
