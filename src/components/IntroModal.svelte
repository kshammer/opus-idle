<script lang="ts">
  import { getVoiceCost, formatNumber } from '../engine/sim';
  import type { GameState } from '../engine/types';

  interface Props {
    gameState: GameState;
    onSelectAudio: (enabled: boolean) => void;
    onComplete: () => void;
  }

  let { gameState, onSelectAudio, onComplete }: Props = $props();

  let step = $state<0 | 1 | 2>(0);

  let celloCost = $derived(getVoiceCost(gameState, 'cello'));
  let readyForCello = $derived(gameState.resonance >= celloCost);

  function goPrev(): void {
    if (step === 2) step = 1;
    else if (step === 1) step = 0;
  }

  function goNext(): void {
    if (step === 0) step = 1;
    else if (step === 1) step = 2;
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') onComplete();
  }}
/>

<div
  class="modal-backdrop"
  role="presentation"
  onclick={(e) => {
    if (e.target === e.currentTarget) onComplete();
  }}
>
  <div
    class="modal-card intro-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="intro-title"
    tabindex="-1"
  >
    <div class="intro-top">
      <div class="step-indicator">
        <span class="step-label tabular">Step {step + 1} of 3</span>
        <div class="step-pips" aria-label="Intro progress">
          {#each [0, 1, 2] as idx (idx)}
            <button
              type="button"
              class="pip-btn"
              class:active={step === idx}
              aria-label={`Go to step ${idx + 1}`}
              aria-current={step === idx ? 'step' : undefined}
              onclick={() => (step = idx as 0 | 1 | 2)}
            ></button>
          {/each}
        </div>
      </div>

      <button type="button" class="skip-btn" onclick={onComplete}>
        Skip
      </button>
    </div>

    {#if step === 0}
      <div class="intro-eyebrow">Concert Program · Welcome</div>
      <h2 id="intro-title" class="serif intro-title">Conduct a Living Orchestra</h2>
      <p class="intro-copy muted-text">
        Your ensemble rehearses automatically — even while you're away — earning
        <strong>Resonance</strong> and building <strong>Movement Mastery</strong>.
      </p>

      <div class="audio-choice-group" role="group" aria-label="Choose listening mode">
        <button
          type="button"
          class="audio-choice-card"
          class:selected={gameState.soundEnabled}
          aria-pressed={gameState.soundEnabled}
          onclick={() => onSelectAudio(true)}
        >
          <span class="choice-head">
            <strong class="choice-title">Enable Live Audio</strong>
            {#if gameState.soundEnabled}
              <span class="badge accent">Selected</span>
            {/if}
          </span>
          <span class="choice-desc muted-text">
            Hear your ensemble perform live in warm stereo acoustics.
          </span>
        </button>

        <button
          type="button"
          class="audio-choice-card"
          class:selected={!gameState.soundEnabled}
          aria-pressed={!gameState.soundEnabled}
          onclick={() => onSelectAudio(false)}
        >
          <span class="choice-head">
            <strong class="choice-title">Play Quietly (Muted)</strong>
            {#if !gameState.soundEnabled}
              <span class="badge">Selected</span>
            {/if}
          </span>
          <span class="choice-desc muted-text">
            Every harmonic balance and meter works beautifully on mute too.
          </span>
        </button>
      </div>
    {:else if step === 1}
      <div class="intro-eyebrow">Harmonic Craft</div>
      <h2 id="intro-title" class="serif intro-title">Balance, Don't Just Buy</h2>

      <div class="formula-chip tabular" aria-label="Resonance formula">
        <span>Base</span>
        <span class="chip-op">×</span>
        <span>Harmony</span>
        <span class="chip-op">×</span>
        <span>Tempo</span>
        <span class="chip-op">×</span>
        <span>Clarity</span>
      </div>

      <ul class="intro-list">
        <li>
          <strong>Voices &amp; Synergy:</strong> Hire <em>Cello</em>, <em>Violin</em>,
          <em>Flute</em>, <em>Horn</em>, and <em>Harp</em> to unlock harmonies and 3:2 polyrhythms.
        </li>
        <li>
          <strong>100% Acoustic Clarity:</strong> Pushing <strong>Tempo (BPM)</strong> past your
          Precision threshold or adding <strong>French Horns</strong> without
          <strong>Cello &amp; Hall Acoustics</strong> lowers Clarity — tune the balance to stay crisp!
        </li>
      </ul>
    {:else}
      <div class="intro-eyebrow">The Long-Term Loop</div>
      <h2 id="intro-title" class="serif intro-title">Rehearse, Premiere &amp; Discover Music</h2>

      <ul class="intro-list">
        <li>
          <strong>Repertoire:</strong> Switch freely among <strong>3 starter pieces</strong> (and
          unlock 5 more) using the <strong>Now Playing</strong> bar, or let
          <strong>Auto-Suite</strong> cycle automatically.
        </li>
        <li>
          <strong>Hall &amp; Craft:</strong> Unlock stereo <strong>Acoustic Venues</strong>,
          <strong>Musical Forms</strong>, <strong>Articulations</strong>, and
          <strong>Principal Chairs</strong>.
        </li>
        <li>
          <strong>Premiere:</strong> Check back as <strong>Movement Mastery</strong> reaches 100%
          to <strong>Premiere</strong> into new Musical Eras for permanent <strong>Acclaim</strong>.
        </li>
      </ul>

      <div class="readiness-box tabular" role="status">
        {#if readyForCello}
          Your Metronome has gathered enough Resonance ({formatNumber(gameState.resonance)} Res) —
          you're ready to hire your first Chamber Cello!
        {:else}
          Your Metronome is already rehearsing ({formatNumber(gameState.resonance)} /
          {formatNumber(celloCost)} Res) — you'll be ready to hire Chamber Cello in just a few
          seconds.
        {/if}
      </div>
    {/if}

    <div class="intro-footer">
      {#if step > 0}
        <button type="button" class="btn btn-secondary footer-btn" onclick={goPrev}>
          Back
        </button>
      {/if}

      {#if step < 2}
        <button type="button" class="btn btn-primary footer-btn footer-next" onclick={goNext}>
          Next
        </button>
      {:else}
        <button type="button" class="btn btn-primary footer-btn footer-next" onclick={onComplete}>
          Begin Rehearsal
        </button>
      {/if}
    </div>
  </div>
</div>

<style>
  .intro-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .intro-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .step-indicator {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .step-label {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--muted);
  }

  .step-pips {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .pip-btn {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: var(--border);
    padding: 0;
  }

  .pip-btn.active {
    width: 16px;
    border-radius: 999px;
    background-color: var(--accent);
  }

  .skip-btn {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--muted);
    padding: 4px 6px;
    border-radius: 6px;
  }

  .skip-btn:hover {
    color: var(--ink);
  }

  .intro-eyebrow {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: -4px;
  }

  .intro-title {
    margin: 0;
    font-size: 1.3rem;
    line-height: 1.2;
  }

  .intro-copy {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.45;
  }

  .intro-copy strong {
    color: var(--ink);
  }

  .audio-choice-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 2px;
  }

  .audio-choice-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    padding: 11px 12px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    text-align: left;
  }

  .audio-choice-card.selected {
    border-color: var(--accent);
    background-color: var(--accent-soft);
  }

  .choice-head {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .choice-title {
    font-size: 0.88rem;
    color: var(--ink);
  }

  .choice-desc {
    font-size: 0.76rem;
    line-height: 1.35;
  }

  .formula-chip {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ink);
  }

  .chip-op {
    color: var(--accent);
  }

  .intro-list {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 0.82rem;
    line-height: 1.45;
    color: var(--muted);
  }

  .intro-list strong {
    color: var(--ink);
  }

  .readiness-box {
    padding: 9px 11px;
    border-radius: 9px;
    border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border) 60%);
    background-color: var(--accent-soft);
    color: var(--ink);
    font-size: 0.78rem;
    line-height: 1.4;
  }

  .intro-footer {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
  }

  .footer-btn {
    flex: 1;
  }

  .footer-next {
    flex: 2;
  }
</style>
