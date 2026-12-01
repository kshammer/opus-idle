<script lang="ts">
  import {
    BASE_OFFLINE_CAP_SEC,
    HALLS,
    HALL_ORDER,
    OFFSTAGE_CAP_BONUS_SEC,
    UPGRADES,
    UPGRADE_ORDER,
  } from '../engine/data';
  import { formatDuration, formatNumber, getUpgradeCost } from '../engine/sim';
  import type { GameState, HallId, Metrics, UpgradeId } from '../engine/types';

  interface Props {
    gameState: GameState;
    metrics: Metrics;
    onBuyUpgrade: (id: UpgradeId) => void;
    onUnlockHall: (id: HallId) => void;
    onSelectHall: (id: HallId) => void;
  }

  let { gameState, metrics, onBuyUpgrade, onUnlockHall, onSelectHall }: Props = $props();

  function formatUpgradeBonus(id: UpgradeId, level: number): string {
    switch (id) {
      case 'precision':
        return `+${level * 8} BPM limit`;
      case 'acoustics':
        return `+${(level * 3.5).toFixed(1)} Grounding`;
      case 'counterpoint':
        return `+${level * 15}% Harmony`;
      case 'dynamics':
        return `+${level * 20}% Mastery speed`;
      case 'offstage': {
        const capSec = BASE_OFFLINE_CAP_SEC + level * OFFSTAGE_CAP_BONUS_SEC;
        return `+${level * 2}h (${formatDuration(capSec)} cap)`;
      }
      case 'baton':
        return `+${level * 15}% Acclaim`;
    }
  }
</script>

<div class="tab-stack">
  <section class="card hall-summary" aria-label="Hall Acoustics and Capacity">
    <div class="summary-grid tabular">
      <div class="summary-item">
        <span class="muted-text">Grounding vs Brass</span>
        <strong class:warn={metrics.brassMud > 0}>
          {metrics.groundingWeight.toFixed(1)} / {metrics.brassWeight.toFixed(1)}
        </strong>
      </div>
      <div class="summary-item">
        <span class="muted-text">Optimal Tempo</span>
        <strong>{metrics.optimalBpm} BPM</strong>
      </div>
      <div class="summary-item">
        <span class="muted-text">Offline Cap</span>
        <strong>{formatDuration(metrics.offlineCapSec)}</strong>
      </div>
    </div>
  </section>

  <h2 class="section-label">Acoustic Venues</h2>

  <div class="venue-list" aria-label="Acoustic Venues">
    {#each HALL_ORDER as hallId (hallId)}
      {@const def = HALLS[hallId]}
      {@const unlocked = gameState.unlockedHalls.includes(hallId)}
      {@const selected = gameState.hall === hallId}
      {@const affordable = !unlocked && gameState.resonance >= def.unlockCost}
      <article class="card venue-card" class:selected>
        <div class="venue-row">
          <div class="venue-info">
            <div class="venue-head">
              <h3 class="venue-name">{def.name}</h3>
              <span class="badge" class:accent={selected} class:slate={!selected}>{def.tag}</span>
            </div>
            <p class="venue-desc muted-text">{def.summary}</p>
          </div>

          {#if selected}
            <button
              type="button"
              class="btn btn-primary venue-btn venue-active tabular"
              disabled
              aria-pressed="true"
            >
              <span class="buy-action">Active</span>
            </button>
          {:else if unlocked}
            <button
              type="button"
              class="btn btn-secondary venue-btn tabular"
              onclick={() => onSelectHall(hallId)}
            >
              <span class="buy-action">Select</span>
            </button>
          {:else}
            <button
              type="button"
              class="btn venue-btn tabular"
              class:btn-primary={affordable}
              disabled={!affordable}
              onclick={() => onUnlockHall(hallId)}
            >
              <span class="buy-action">Unlock</span>
              <span class="buy-cost">{formatNumber(def.unlockCost)} Res</span>
            </button>
          {/if}
        </div>
      </article>
    {/each}
  </div>

  <h2 class="section-label">Hall & Technique Upgrades</h2>

  <div class="upgrade-list">
    {#each UPGRADE_ORDER as upgradeId (upgradeId)}
      {@const def = UPGRADES[upgradeId]}
      {@const level = gameState.upgrades[upgradeId] ?? 0}
      {@const maxed = level >= def.maxLevel}
      {@const cost = getUpgradeCost(gameState, upgradeId)}
      {@const affordable = !maxed && gameState.resonance >= cost}
      <article class="card upgrade-card">
        <div class="upgrade-row">
          <div class="upgrade-info">
            <div class="upgrade-head">
              <h3 class="upgrade-name">{def.name}</h3>
              <span class="badge" class:slate={def.category === 'Hall'} class:accent={def.category === 'Technique'}>
                {def.category}
              </span>
            </div>
            <p class="upgrade-desc muted-text">{def.description}</p>
            <div class="upgrade-meta tabular">
              <span class="badge">Lv. {level} / {def.maxLevel}</span>
              <span class="badge positive">{formatUpgradeBonus(upgradeId, level)}</span>
            </div>
          </div>

          <button
            type="button"
            class="btn buy-btn tabular"
            class:btn-primary={affordable}
            disabled={maxed || !affordable}
            onclick={() => onBuyUpgrade(upgradeId)}
          >
            {#if maxed}
              <span class="buy-action">Maxed</span>
            {:else}
              <span class="buy-action">Upgrade</span>
              <span class="buy-cost">{formatNumber(cost)} Res</span>
            {/if}
          </button>
        </div>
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

  .hall-summary {
    padding: 11px 13px;
  }

  .summary-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    text-align: center;
  }

  .summary-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 0.78rem;
  }

  .summary-item strong {
    font-size: 0.88rem;
  }

  .summary-item strong.warn {
    color: var(--warning);
  }

  .venue-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .venue-card {
    padding: 11px 12px;
  }

  .venue-card.selected {
    border-color: var(--accent);
    background-color: color-mix(in srgb, var(--accent-soft) 70%, var(--card));
  }

  .venue-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .venue-info {
    flex: 1;
    min-width: 0;
  }

  .venue-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 3px;
  }

  .venue-name {
    margin: 0;
    font-size: 0.93rem;
    font-weight: 700;
  }

  .venue-desc {
    margin: 0;
    font-size: 0.76rem;
    line-height: 1.3;
  }

  .venue-btn {
    flex-shrink: 0;
    min-width: 92px;
    min-height: 44px;
    flex-direction: column;
    gap: 1px;
    padding: 7px 10px;
  }

  .venue-btn.venue-active:disabled {
    opacity: 1;
    cursor: default;
  }

  .upgrade-list {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .upgrade-card {
    padding: 12px;
  }

  .upgrade-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .upgrade-info {
    flex: 1;
    min-width: 0;
  }

  .upgrade-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 3px;
  }

  .upgrade-name {
    margin: 0;
    font-size: 0.93rem;
    font-weight: 700;
  }

  .upgrade-desc {
    margin: 0 0 7px;
    font-size: 0.76rem;
    line-height: 1.3;
  }

  .upgrade-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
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
  }
</style>
