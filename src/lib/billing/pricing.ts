import { FEATURE_CATALOG, withDependencies } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';
import { applyBps, type Paise } from '@/lib/money';

/** Pure pricing engine (isomorphic, so the feature picker can show live prices). */

export interface PricingSettings {
  currency: 'INR';
  baseFeePaise: Paise;
  /** Tax in basis points (1800 = 18%). 0 = tax-inclusive prices. */
  taxRateBps: number;
  /** Monthly price per feature (admin-set); missing keys fall back to the catalog default. */
  prices: Partial<Record<FeatureKey, Paise>>;
}

export interface PriceLine {
  key: FeatureKey;
  name: string;
  pricePaise: Paise;
  /** Added because another selected feature depends on it. */
  autoAdded: boolean;
}

export interface PriceBreakdown {
  currency: 'INR';
  lines: PriceLine[];
  basePaise: Paise;
  featuresPaise: Paise;
  subtotalPaise: Paise;
  taxRateBps: number;
  taxPaise: Paise;
  totalPaise: Paise;
}

export function priceOf(key: FeatureKey, settings: PricingSettings): Paise {
  return settings.prices[key] ?? FEATURE_CATALOG[key].defaultPricePaise;
}

/** Monthly cost of a selection (dependencies are added and priced). */
export function priceFor(selection: Iterable<FeatureKey>, settings: PricingSettings): PriceBreakdown {
  const requested = new Set(selection);
  const keys = withDependencies(requested);
  const lines = keys.map((key) => ({
    key,
    name: FEATURE_CATALOG[key].name,
    pricePaise: priceOf(key, settings),
    autoAdded: !requested.has(key),
  }));
  const featuresPaise = lines.reduce((sum, l) => sum + l.pricePaise, 0);
  const subtotalPaise = settings.baseFeePaise + featuresPaise;
  const taxPaise = applyBps(subtotalPaise, settings.taxRateBps);
  return {
    currency: 'INR',
    lines,
    basePaise: settings.baseFeePaise,
    featuresPaise,
    subtotalPaise,
    taxRateBps: settings.taxRateBps,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
  };
}

export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  currency: 'INR',
  baseFeePaise: 29_900,
  taxRateBps: 0,
  prices: {},
};

/**
 * Future payment integration (Razorpay/Stripe…). Not implemented yet: the platform only prices.
 */
export interface PaymentProvider {
  readonly name: string;
  createCustomer(input: { userId: string; email: string; name: string }): Promise<{ customerId: string }>;
  createSubscription(input: {
    customerId: string;
    breakdown: PriceBreakdown;
    /** Idempotency key for the provider. */
    key: string;
  }): Promise<{ subscriptionId: string; checkoutUrl: string | null }>;
  updateSubscription(input: {
    subscriptionId: string;
    breakdown: PriceBreakdown;
    key: string;
  }): Promise<void>;
  cancelSubscription(input: { subscriptionId: string; atPeriodEnd: boolean }): Promise<void>;
  /** Verify and parse a provider webhook. */
  parseWebhook(input: {
    headers: Headers;
    rawBody: string;
  }): Promise<
    | {
        type: 'subscription.active' | 'subscription.past_due' | 'subscription.cancelled';
        subscriptionId: string;
      }
    | { type: 'ignored' }
  >;
}
