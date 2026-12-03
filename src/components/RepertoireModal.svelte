<script lang="ts">
  import { PIECES, PIECE_ORDER } from '../engine/data';
  import { formatNumber } from '../engine/sim';
  import type { GameState, Metrics, PieceId, SoundPalette } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    onSelectPiece: (pieceId: PieceId) => void;
    onUnlockPiece: (pieceId: PieceId) => void;
    onToggleAutoSuite: () => void;
    onToggleMetronomeMute: () => void;
    onSetSoundPalette: (palette: SoundPalette) => void;
    onDismiss: () => void;
  }

  let {
    gameState,
    metrics,
    onSelectPiece,
    onUnlockPiece,
    onToggleAutoSuite,
    onToggleMetronomeMute,
    onSetSoundPalette,
    onDismiss,
  }: Props = $props();

  let unlockedCount = $derived(gameState.unlockedPieces.length);
  let totalCount = PIECE_ORDER.length;
  let bonusPct = $derived(Math.round((metrics.repertoireMult - 1) * 100));
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape') onDismiss(); }} />

<div class="modal-backdrop" role="presentation" onclick={onDismiss}>
  <div
    class="modal-card repertoire-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="repertoire-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.key === 'Escape' && onDismiss()}
  >
    <div class="rep-header">
      <div class="rep-header-text">
        <div class="rep-eyebrow">Concert Program</div>
        <h2 id="repertoire-title" class="serif rep-title">Concert Repertoire</h2>
        <p class="muted-text rep-sub tabular">
          {unlockedCount}/{totalCount} Pieces · +{bonusPct}% Collection Bonus
        </p>
      </div>
      <button
        type="button"
        class="btn btn-sm rep-close"
        aria-label="Close Concert Repertoire"
        onclick={onDismiss}
      >
        Close
      </button>
    </div>

    <div class="rep-controls">
      <div class="control-row">
        <div class="control-copy">
          <span class="control-title">Auto-Play Playlist</span>
          <span class="muted-text control-desc">Automatically advance to the next unlocked piece every 16 bars</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={gameState.autoSuite}
          aria-label="Toggle Auto-Play Playlist"
          class="btn btn-sm rep-switch"
          class:active={gameState.autoSuite}
          onclick={onToggleAutoSuite}
        >
          {gameState.autoSuite ? 'On' : 'Off'}
        </button>
      </div>

      <div class="control-divider"></div>

      <div class="control-row">
        <div class="control-copy">
          <span class="control-title">Sound Style</span>
          <span class="muted-text control-desc">Recorded orchestral samples or minimalist synth</span>
        </div>
        <div class="rep-segmented" role="radiogroup" aria-label="Sound Style">
          <button
            type="button"
            role="radio"
            aria-checked={gameState.soundPalette === 'acoustic'}
            class="rep-seg-btn"
            class:active={gameState.soundPalette === 'acoustic'}
            onclick={() => onSetSoundPalette('acoustic')}
          >
            Acoustic
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={gameState.soundPalette === 'synth'}
            class="rep-seg-btn"
            class:active={gameState.soundPalette === 'synth'}
            onclick={() => onSetSoundPalette('synth')}
          >
            Synth
          </button>
        </div>
      </div>

      <div class="control-divider"></div>

      <div class="control-row">
        <div class="control-copy">
          <span class="control-title">Metronome Tick</span>
          <span class="muted-text control-desc">
            {gameState.metronomeClickMuted
              ? 'Woodblock silenced · Pulse still earns full Resonance'
              : 'Softened automatically once strings enter'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!gameState.metronomeClickMuted}
          aria-label="Toggle Metronome Tick sound"
          class="btn btn-sm rep-switch"
          class:active={!gameState.metronomeClickMuted}
          onclick={onToggleMetronomeMute}
        >
          {gameState.metronomeClickMuted ? 'Muted' : 'Soft'}
        </button>
      </div>
    </div>

    <p class="muted-text rep-bonus-note tabular">
      Each piece unlocked beyond the 3 starters grants a permanent global +4% Resonance &amp; Mastery bonus, regardless of which piece is playing.
    </p>

    <div class="piece-list" role="list" aria-label="Repertoire pieces">
      {#each PIECE_ORDER as pieceId (pieceId)}
        {@const piece = PIECES[pieceId]}
        {@const unlocked = gameState.unlockedPieces.includes(pieceId)}
        {@const isPlaying = gameState.piece === pieceId}
        {@const canAfford = gameState.resonance >= piece.unlockCost}
        <div class="piece-row" class:playing={isPlaying} class:locked={!unlocked} role="listitem">
          <div class="piece-info">
            <div class="piece-head">
              <span class="serif piece-name">{piece.title}</span>
              <span class="piece-meter tabular">{piece.meter ?? (piece.stepsPerBar === 12 ? '3/4' : '4/4')}</span>
              <span class="piece-style">{piece.style}</span>
            </div>
            <span class="muted-text piece-mood">{piece.mood} · {piece.subtitle}</span>
          </div>

          {#if isPlaying}
            <button
              type="button"
              class="btn btn-sm piece-action playing-btn"
              aria-current="true"
              onclick={() => onSelectPiece(pieceId)}
            >
              Playing
            </button>
          {:else if unlocked}
            <button
              type="button"
              class="btn btn-sm piece-action"
              onclick={() => onSelectPiece(pieceId)}
            >
              Play
            </button>
          {:else}
            <button
              type="button"
              class="btn btn-sm piece-action tabular"
              class:btn-primary={canAfford}
              disabled={!canAfford}
              onclick={() => onUnlockPiece(pieceId)}
            >
              Unlock · {formatNumber(piece.unlockCost)}
            </button>
          {/if}
        </div>
      {/each}
    </div>
  </div>
</div>

<style>
  .repertoire-card {
    max-width: 420px;
    max-height: 86dvh;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .rep-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .rep-header-text {
    min-width: 0;
  }

  .rep-eyebrow {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: 1px;
  }

  .rep-title {
    margin: 0;
    font-size: 1.2rem;
    line-height: 1.2;
  }

  .rep-sub {
    margin: 2px 0 0;
    font-size: 0.76rem;
  }

  .rep-close {
    flex-shrink: 0;
    min-height: 34px;
    padding: 4px 10px;
  }

  .rep-controls {
    padding: 9px 11px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .control-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .control-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .control-title {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ink);
  }

  .control-desc {
    font-size: 0.7rem;
    line-height: 1.3;
  }

  .control-divider {
    height: 1px;
    background-color: var(--border);
  }

  .rep-switch {
    flex-shrink: 0;
    min-width: 64px;
    min-height: 32px;
    font-size: 0.74rem;
  }

  .rep-switch.active {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent);
  }

  .rep-segmented {
    flex-shrink: 0;
    display: inline-flex;
    padding: 2px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card);
    gap: 2px;
  }

  .rep-seg-btn {
    min-height: 28px;
    padding: 4px 9px;
    border-radius: 7px;
    border: 1px solid transparent;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--muted);
  }

  .rep-seg-btn.active {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent);
  }

  .rep-bonus-note {
    margin: 0;
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .piece-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .piece-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 10px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
  }

  .piece-row.playing {
    border-color: var(--accent);
    background-color: color-mix(in srgb, var(--accent-soft) 65%, var(--card) 35%);
  }

  .piece-row.locked {
    background-color: var(--card);
  }

  .piece-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .piece-head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 5px;
  }

  .piece-name {
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--ink);
  }

  .piece-meter {
    font-size: 0.64rem;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background-color: var(--card);
    color: var(--muted);
  }

  .piece-style {
    font-size: 0.67rem;
    font-weight: 600;
    color: var(--accent);
  }

  .piece-mood {
    font-size: 0.7rem;
    line-height: 1.3;
  }

  .piece-action {
    flex-shrink: 0;
    min-width: 74px;
    min-height: 34px;
    padding: 5px 10px;
    font-size: 0.74rem;
  }

  .playing-btn {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent);
  }
</style>
