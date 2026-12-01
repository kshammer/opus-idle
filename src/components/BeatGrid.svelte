<script lang="ts">
  import {
    getPieceSectionLabel,
    getPieceStepCount,
    getPieceVoiceSteps,
  } from '../audio/repertoire';
  import {
    ARTICULATIONS,
    FORMS,
    HALLS,
    MODES,
    MOTIFS,
    VOICES,
    VOICE_ORDER,
    getVoiceChair,
  } from '../engine/data';
  import type { GameState, Metrics } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    currentStep: number;
    currentMeasure: number;
  }

  let { gameState, metrics, currentStep, currentMeasure }: Props = $props();

  const STEPS_16 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;
  const STEPS_12 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

  let modeDef = $derived(MODES[gameState.mode] ?? MODES.c_major);
  let formDef = $derived(FORMS[gameState.form] ?? FORMS.strophic);
  let articulationDef = $derived(ARTICULATIONS[metrics.articulationId] ?? ARTICULATIONS.arco);
  let hallDef = $derived(HALLS[gameState.hall] ?? HALLS.cedar_salon);
  let useLegacyFormSteps = $derived(
    gameState.piece === 'morning_prelude' && gameState.form !== 'strophic'
  );
  let stepCount = $derived(useLegacyFormSteps ? 16 : getPieceStepCount(gameState.piece));
  let steps = $derived(stepCount === 12 ? STEPS_12 : STEPS_16);
  let activeStep = $derived(((currentStep % stepCount) + stepCount) % stepCount);
  let sectionLabel = $derived(getPieceSectionLabel(gameState.piece, currentMeasure));
  let barNumber = $derived((currentMeasure % 16) + 1);
</script>

<section class="card beat-grid-card" aria-label="Orchestra Beat Grid">
  <div class="beat-header">
    <div class="beat-title-group">
      <span class="serif beat-era">{metrics.era.name}</span>
      <span class="muted-text beat-meta tabular">
        {modeDef.name} · {formDef.shortName} · {hallDef.shortName} · {gameState.bpm} BPM{#if metrics.activeMotif} · {MOTIFS[metrics.activeMotif].shortName}{/if}{#if metrics.articulationId !== 'arco'} · {articulationDef.shortName}{/if}
      </span>
    </div>
    <span class="badge tabular" aria-label="Current section and measure">
      {sectionLabel} · Bar {barNumber}/16
    </span>
  </div>

  <div class="grid-rows" role="grid" aria-label={`${stepCount}-step voice rhythm grid`}>
    {#each VOICE_ORDER as voiceId (voiceId)}
      {@const def = VOICES[voiceId]}
      {@const level = gameState.voices[voiceId] ?? 0}
      {@const unlocked = level >= 1}
      {@const voiceSteps = getPieceVoiceSteps(gameState.piece, gameState.form, voiceId, currentMeasure)}
      {@const isFlutePoly = voiceId === 'flute' && (metrics.polyrhythmActive || metrics.canonActive)}
      {@const chair = getVoiceChair(voiceId)}
      {@const chairEngaged = chair ? metrics.activeChairs.includes(chair.id) : false}
      {@const isMutedMetro = voiceId === 'metronome' && gameState.metronomeClickMuted}
      <div class="voice-row" class:locked={!unlocked}>
        <div class="voice-label">
          <span class="voice-name-wrap">
            <span class="voice-short">{def.shortName}</span>
            {#if chairEngaged}
              <span
                class="chair-pip"
                role="img"
                title={chair?.name}
                aria-label={`${chair?.name} active`}
              ></span>
            {/if}
          </span>
          <span class="voice-lvl tabular">{unlocked ? `L${level}` : '—'}</span>
        </div>
        <div class="steps-track" style="--steps: {stepCount}">
          {#each steps as step (step)}
            {@const hasNote = !isMutedMetro && voiceSteps.includes(step)}
            {@const isNow = step === activeStep}
            {@const isTriggering = unlocked && hasNote && isNow}
            <div
              class="step-cell"
              class:quarter={step % 4 === 0}
              class:has-note={hasNote}
              class:unlocked
              class:playhead={isNow}
              class:triggering={isTriggering}
              class:polyrhythm={isFlutePoly && hasNote}
            ></div>
          {/each}
        </div>
      </div>
    {/each}
  </div>
</section>

<style>
  .beat-grid-card {
    padding: 11px 13px;
  }

  .beat-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 9px;
  }

  .beat-header .badge {
    flex-shrink: 0;
  }

  .beat-title-group {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .beat-era {
    font-size: 0.92rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .beat-meta {
    font-size: 0.75rem;
  }

  .grid-rows {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .voice-row {
    display: grid;
    grid-template-columns: 68px 1fr;
    align-items: center;
    gap: 8px;
  }

  .voice-row.locked {
    opacity: 0.45;
  }

  .voice-label {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px;
    font-size: 0.73rem;
  }

  .voice-name-wrap {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }

  .chair-pip {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--accent);
    flex-shrink: 0;
  }

  .voice-short {
    font-weight: 600;
    color: var(--ink);
  }

  .voice-lvl {
    font-size: 0.68rem;
    color: var(--muted);
  }

  .steps-track {
    display: grid;
    grid-template-columns: repeat(var(--steps, 16), 1fr);
    gap: 2px;
  }

  .step-cell {
    height: 12px;
    border-radius: 3px;
    background-color: var(--card-subtle);
    border: 1px solid var(--border);
    transition: background-color 110ms ease, border-color 110ms ease, opacity 110ms ease;
  }

  .step-cell.quarter {
    border-color: color-mix(in srgb, var(--border) 70%, var(--muted) 30%);
  }

  .step-cell.has-note.unlocked {
    background-color: var(--slate-soft);
    border-color: color-mix(in srgb, var(--slate) 35%, var(--border) 65%);
  }

  .step-cell.has-note.unlocked.polyrhythm {
    background-color: var(--positive-soft);
    border-color: color-mix(in srgb, var(--positive) 40%, var(--border) 60%);
  }

  .step-cell.playhead {
    border-color: var(--accent);
  }

  .step-cell.triggering {
    background-color: var(--accent);
    border-color: var(--accent);
  }

  .step-cell.triggering.polyrhythm {
    background-color: var(--positive);
    border-color: var(--positive);
  }
</style>
