import { REWARDED_BOOST_CHUNK_SEC } from '../engine/data';

export interface RewardedBoostResult {
  granted: boolean;
  durationSec: number;
}

export interface PatronPurchaseResult {
  purchased: boolean;
}

export interface RestorePurchasesResult {
  patronUnlocked: boolean;
}

export interface MonetizationService {
  readonly isMock: boolean;
  readonly patronPriceLabel: string;
  watchRewardedBoost(): Promise<RewardedBoostResult>;
  purchasePatronPass(): Promise<PatronPurchaseResult>;
  restorePurchases(currentUnlocked: boolean): Promise<RestorePurchasesResult>;
}

/**
 * Local development mock for ethical monetization.
 *
 * Production integration points:
 * - Rewarded Boost: plug in AdMob Rewarded Ads (@capacitor-community/admob)
 *   reward callback inside `watchRewardedBoost()`.
 * - Concert Patron Pass (non-consumable IAP, Remove Ads + Permanent 2x Boost):
 *   plug in Google Play Billing / RevenueCat (@revenuecat/purchases-capacitor)
 *   product purchase & customerInfo entitlement check inside `purchasePatronPass()`
 *   and `restorePurchases()`.
 */
export class DevMockMonetizationService implements MonetizationService {
  readonly isMock = true;
  readonly patronPriceLabel = '$4.99';

  async watchRewardedBoost(): Promise<RewardedBoostResult> {
    return {
      granted: true,
      durationSec: REWARDED_BOOST_CHUNK_SEC,
    };
  }

  async purchasePatronPass(): Promise<PatronPurchaseResult> {
    return {
      purchased: true,
    };
  }

  async restorePurchases(currentUnlocked: boolean): Promise<RestorePurchasesResult> {
    return {
      patronUnlocked: Boolean(currentUnlocked),
    };
  }
}

export function createMonetizationService(): MonetizationService {
  return new DevMockMonetizationService();
}
