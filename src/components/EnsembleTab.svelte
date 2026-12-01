<script lang="ts">
  import {
    ARTICULATIONS,
    ARTICULATION_ORDER,
    FORMS,
    FORM_ORDER,
    MAX_BPM,
    MIN_BPM,
    MODES,
    MODE_ORDER,
    VOICES,
    VOICE_ORDER,
    getVoiceChair,
  } from '../engine/data';
  import { formatNumber, getVoiceCost } from '../engine/sim';
  import type {
    ArticulationId,
    ChairId,
    FormId,
    GameState,
    Metrics,
    ModeId,
    VoiceId,
  } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    onBuyVoice: (id: VoiceId) => void;
    onSetBpm: (bpm: number) => void;
    onSetMode: (modeId: ModeId) => void;
    onUnlockForm: (formId: FormId) => void;
    onSelectForm: (formId: FormId) => void;
    onUnlockArticulation: (articulationId: ArticulationId) => void;
    onSelectArticulation: (articulationId: ArticulationId) => void;
    onUnlockChair: (chairId: ChairId) => void;
    onToggleChair: (chairId: ChairId) => void;
  }

  let {
    gameState,
    metrics,
    onBuyVoice,
    onSetBpm,
    onSetMode,
    onUnlockForm,
    onSelectForm,
    onUnlockArticulation,
    onSelectArticulation,
    onUnlockChair,
    onToggleChair,
  }: Props = $props();

  let formDef = $derived(FORMS[metrics.formId] ?? FORMS.strophic);
  let articulationDef = $derived(ARTICULATIONS[metrics.articulationId] ?? ARTICULATIONS.arco);
  let stringsSynergyActive = $derived(gameState.voices.cello >= 1 && gameState.voices.violin >= 1);
  let tempoOptimal = $derived(gameState.bpm <= metrics.optimalBpm);
</script>

<div class="tab-stack">
  <section class="card arrangement-card" aria-label="Arrangement Controls">
    <div class="card-header">
      <h2 class="card-title serif">Arrangement</h2>
      <span class="badge tabular" class:positive={tempoOptimal} class:warning={!tempoOptimal}>
        {tempoOptimal
          ? `Optimal ≤ ${metrics.optimalBpm} BPM`
          : `Fatigue −${Math.round(metrics.tempoFatigue * 100)}% (>${metrics.optimalBpm})`}
      </span>
    </div>

    <div class="bpm-control">
      <div class="bpm-row">
        <label class="bpm-label" for="bpm-slider">
          Tempo <strong class="tabular">{gameState.bpm} BPM</strong>
          <span class="muted-text tabular">(×{metrics.tempoMult.toFixed(2)})</span>
        </label>
        {#if gameState.bpm !== metrics.optimalBpm}
          <button
            type="button"
            class="btn btn-sm btn-secondary tabular"
            onclick={() => onSetBpm(metrics.optimalBpm)}
          >
            Set {metrics.optimalBpm}
          </button>
        {/if}
      </div>
      <input
        id="bpm-slider"
        type="range"
        min={MIN_BPM}
        max={MAX_BPM}
        step="1"
        value={gameState.bpm}
        oninput={(e) => onSetBpm(Number(e.currentTarget.value))}
      />
      <div class="bpm-scale muted-text tabular">
        <span>{MIN_BPM}</span>
        <span>Sweet Spot ≤ {metrics.optimalBpm}</span>
        <span>{MAX_BPM}</span>
      </div>
    </div>

    <div class="modes-block">
      <span class="modes-label">Musical Mode</span>
      <div class="mode-grid" role="radiogroup" aria-label="Musical Mode">
        {#each MODE_ORDER as modeId (modeId)}
          {@const mode = MODES[modeId]}
          {@const selected = gameState.mode === modeId}
          <button
            type="button"
            role="radio"
            aria-checked={selected}
            class="mode-pill"
            class:selected
            onclick={() => onSetMode(modeId)}
          >
            <span class="mode-head">
              <strong class="mode-name">{mode.name}</strong>
              <span class="mode-tag">{mode.tag}</span>
            </span>
            <span class="mode-summary">{mode.summary}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="forms-block">
      <span class="modes-label">Musical Form</span>
      <div class="form-grid" role="group" aria-label="Musical Form">
        {#each FORM_ORDER as formId (formId)}
          {@const form = FORMS[formId]}
          {@const unlocked = gameState.unlockedForms.includes(formId)}
          {@const selected = gameState.form === formId}
          {@const affordable = !unlocked && gameState.resonance >= form.unlockCost}
          <button
            type="button"
            aria-pressed={unlocked ? selected : undefined}
            class="form-pill"
            class:selected
            class:locked={!unlocked}
            class:unlockable={affordable}
            disabled={!unlocked && !affordable}
            onclick={() => (unlocked ? onSelectForm(formId) : onUnlockForm(formId))}
          >
            <span class="form-head">
              <strong class="form-name">{form.name}</strong>
              {#if selected}
                <span class="form-tag">Active</span>
              {:else if unlocked}
                <span class="form-tag">{form.tag}</span>
              {:else}
                <span class="form-cost tabular" class:affordable>
                  Unlock · {formatNumber(form.unlockCost)} Res
                </span>
              {/if}
            </span>
            <span class="form-summary">{form.summary}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="articulation-block">
      <span class="modes-label">Articulation</span>
      <div class="articulation-grid" role="group" aria-label="Articulation">
        {#each ARTICULATION_ORDER as artId (artId)}
          {@const art = ARTICULATIONS[artId]}
          {@const unlocked = gameState.unlockedArticulations.includes(artId)}
          {@const selected = gameState.articulation === artId}
          {@const affordable = !unlocked && gameState.resonance >= art.unlockCost}
          <button
            type="button"
            aria-pressed={unlocked ? selected : undefined}
            class="articulation-pill"
            class:selected
            class:locked={!unlocked}
            class:unlockable={affordable}
            disabled={!unlocked && !affordable}
            onclick={() => (unlocked ? onSelectArticulation(artId) : onUnlockArticulation(artId))}
          >
            <span class="articulation-name">{art.name}</span>
            {#if selected}
              <span class="articulation-meta active">Active</span>
            {:else if unlocked}
              <span class="articulation-meta">{art.tag}</span>
            {:else}
              <span class="articulation-meta tabular" class:affordable>
                {formatNumber(art.unlockCost)} Res
              </span>
            {/if}
          </button>
        {/each}
      </div>
      <span class="articulation-caption muted-text tabular">
        {articulationDef.name} · {articulationDef.summary}
      </span>
    </div>
  </section>

  <h2 class="section-label">Orchestra Voices</h2>

  <div class="voice-list">
    {#each VOICE_ORDER as voiceId (voiceId)}
      {@const def = VOICES[voiceId]}
      {@const level = gameState.voices[voiceId] ?? 0}
      {@const cost = getVoiceCost(gameState, voiceId)}
      {@const affordable = gameState.resonance >= cost}
      {@const chair = getVoiceChair(voiceId)}
      {@const chairUnlocked = chair ? gameState.unlockedChairs.includes(chair.id) : false}
      {@const chairActivePref = chair ? gameState.activeChairs.includes(chair.id) : false}
      {@const chairEngaged = chair ? metrics.activeChairs.includes(chair.id) : false}
      {@const effectiveBaseOutput =
        def.baseOutput * (chairEngaged && chair ? chair.voiceOutputMult : 1)}
      {@const totalBase = level * effectiveBaseOutput}
      {@const celloChairMult = chairEngaged && chair ? chair.celloGroundingMult : 1}
      <article class="card voice-card">
        <div class="voice-main">
          <div class="voice-info">
            <div class="voice-title-row">
              <h3 class="voice-name">{def.name}</h3>
              <span class="badge tabular" class:accent={level >= 1}>
                {level >= 1 ? `Lv. ${level}` : 'Locked'}
              </span>
            </div>
            <p class="voice-role muted-text">{def.role}</p>
            <div class="voice-badges">
              <span class="badge tabular">+{formatNumber(effectiveBaseOutput)}/s base</span>
              {#if level >= 1}
                <span class="badge slate tabular">{formatNumber(totalBase)}/s total</span>
              {/if}

              {#if voiceId === 'flute'}
                <span class="badge" class:positive={metrics.polyrhythmActive}>
                  3:2 Polyrhythm
                </span>
                {#if metrics.canonActive}
                  <span class="badge positive">Canon Echo</span>
                {/if}
              {:else if voiceId === 'cello' || voiceId === 'violin'}
                {#if stringsSynergyActive}
                  <span class="badge positive">String Synergy</span>
                {/if}
                {#if voiceId === 'violin' && metrics.canonActive}
                  <span class="badge positive">Canon Echo</span>
                {/if}
                {#if voiceId === 'cello'}
                  <span class="badge slate tabular">
                    +{(
                      def.groundingWeight *
                      formDef.celloGroundingMult *
                      celloChairMult *
                      articulationDef.celloGroundingMult
                    ).toFixed(1)} Grounding
                  </span>
                {/if}
              {:else if voiceId === 'horn'}
                <span class="badge" class:warning={metrics.brassMud > 0}>
                  +{def.brassWeight} Brass Weight
                </span>
              {:else if voiceId === 'harp'}
                <span class="badge accent">+8% Mastery / Lv</span>
              {/if}
            </div>
          </div>

          <button
            type="button"
            class="btn buy-btn tabular"
            class:btn-primary={affordable}
            disabled={!affordable}
            onclick={() => onBuyVoice(voiceId)}
          >
            <span class="buy-action">{level === 0 ? 'Unlock' : 'Add'}</span>
            <span class="buy-cost">{formatNumber(cost)} Res</span>
          </button>
        </div>

        {#if chair && (level >= 1 || chairUnlocked)}
          <div
            class="chair-strip"
            class:engaged={chairEngaged}
            class:standby={chairUnlocked && level === 0}
          >
            <div class="chair-info">
              <div class="chair-head">
                <span class="chair-name">{chair.name}</span>
                <span class="chair-tag">{chair.tag}</span>
              </div>
              <span class="chair-summary muted-text">{chair.summary}</span>
            </div>
            {#if !chairUnlocked}
              {@const chairAffordable = gameState.resonance >= chair.unlockCost}
              <button
                type="button"
                class="btn btn-sm chair-btn tabular"
                class:btn-primary={chairAffordable}
                disabled={!chairAffordable}
                onclick={() => onUnlockChair(chair.id)}
              >
                Unlock {formatNumber(chair.unlockCost)} Res
              </button>
            {:else}
              <button
                type="button"
                role="switch"
                aria-checked={chairActivePref}
                aria-label={`Toggle ${chair.name}`}
                class="btn btn-sm chair-switch tabular"
                class:active={chairActivePref && level >= 1}
                class:standby-on={chairActivePref && level === 0}
                onclick={() => onToggleChair(chair.id)}
              >
                {#if level >= 1}
                  {chairActivePref ? 'Active' : 'Off'}
                {:else}
                  {chairActivePref ? 'Standby · On' : 'Standby · Off'}
                {/if}
              </button>
            {/if}
          </div>
        {/if}
      </article>
    {/each}
  </div>
</div>

<style>
  .tab-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .bpm-control {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 12px;
  }

  .bpm-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .bpm-label {
    font-size: 0.85rem;
  }

  .bpm-scale {
    display: flex;
    justify-content: space-between;
    font-size: 0.7rem;
  }

  .modes-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .modes-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--muted);
  }

  .mode-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 7px;
  }

  .mode-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 8px 10px;
    min-height: 54px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    text-align: left;
  }

  .mode-pill.selected {
    border-color: var(--accent);
    background-color: var(--accent-soft);
  }

  .mode-head {
    width: 100%;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px;
  }

  .mode-name {
    font-size: 0.84rem;
    color: var(--ink);
  }

  .mode-tag {
    font-size: 0.67rem;
    font-weight: 600;
    color: var(--accent);
  }

  .mode-summary {
    font-size: 0.72rem;
    color: var(--muted);
  }

  .forms-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 12px;
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 7px;
  }

  .form-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    padding: 8px 10px;
    min-height: 54px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    text-align: left;
  }

  .form-pill.selected {
    border-color: var(--accent);
    background-color: var(--accent-soft);
  }

  .form-pill.unlockable {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--border) 45%);
  }

  .form-pill.locked:not(.unlockable) {
    opacity: 0.62;
  }

  .form-head {
    width: 100%;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px;
  }

  .form-name {
    font-size: 0.82rem;
    color: var(--ink);
  }

  .form-tag {
    font-size: 0.67rem;
    font-weight: 600;
    color: var(--accent);
  }

  .form-cost {
    font-size: 0.67rem;
    font-weight: 600;
    color: var(--muted);
  }

  .form-cost.affordable {
    color: var(--accent);
  }

  .form-summary {
    font-size: 0.7rem;
    line-height: 1.3;
    color: var(--muted);
  }

  .articulation-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 12px;
  }

  .articulation-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 7px;
  }

  .articulation-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    padding: 7px 9px;
    min-height: 46px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    text-align: left;
  }

  .articulation-pill.selected {
    border-color: var(--accent);
    background-color: var(--accent-soft);
  }

  .articulation-pill.unlockable {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--border) 45%);
  }

  .articulation-pill.locked:not(.unlockable) {
    opacity: 0.62;
  }

  .articulation-name {
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.2;
    color: var(--ink);
  }

  .articulation-meta {
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.2;
    color: var(--muted);
  }

  .articulation-meta.active,
  .articulation-meta.affordable {
    color: var(--accent);
  }

  .articulation-caption {
    font-size: 0.72rem;
    line-height: 1.3;
  }

  .voice-list {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .voice-card {
    padding: 12px;
  }

  .voice-main {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .voice-info {
    flex: 1;
    min-width: 0;
  }

  .voice-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-bottom: 3px;
  }

  .voice-name {
    margin: 0;
    font-size: 0.94rem;
    font-weight: 700;
  }

  .voice-role {
    margin: 0 0 7px;
    font-size: 0.76rem;
    line-height: 1.3;
  }

  .voice-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .buy-btn {
    flex-shrink: 0;
    min-width: 92px;
    flex-direction: column;
    gap: 1px;
    padding: 7px 10px;
  }

  .buy-action {
    font-size: 0.75rem;
    font-weight: 700;
  }

  .buy-cost {
    font-size: 0.72rem;
    opacity: 0.92;
  }

  .chair-strip {
    margin-top: 10px;
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background-color: var(--card-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .chair-strip.engaged {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border) 55%);
    background-color: color-mix(in srgb, var(--accent-soft) 55%, var(--card-subtle) 45%);
  }

  .chair-strip.standby {
    opacity: 0.82;
  }

  .chair-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .chair-head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chair-name {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ink);
  }

  .chair-tag {
    font-size: 0.66rem;
    font-weight: 600;
    color: var(--accent);
  }

  .chair-summary {
    font-size: 0.7rem;
    line-height: 1.3;
  }

  .chair-btn,
  .chair-switch {
    flex-shrink: 0;
    min-width: 88px;
    font-size: 0.74rem;
  }

  .chair-switch.active {
    border-color: var(--accent);
    background-color: var(--accent-soft);
    color: var(--accent);
  }

  .chair-switch.standby-on {
    border-color: color-mix(in srgb, var(--slate) 45%, var(--border) 55%);
    background-color: var(--slate-soft);
    color: var(--slate);
  }
</style>
