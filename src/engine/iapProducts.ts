/**
 * In-App Purchase catalogue (server-authoritative).
 * Quantities are defined ONLY here: the app never sends amounts or prices. Prices are set in App Store
 * Connect and shown to the player in their own currency by StoreKit.
 * Changing a grant here affects future purchases only (already granted transactions keep their record).
 */
export interface IapProductDefinition {
  productId: string;
  type: 'Consumable';
  coins: number;
  bonusCoins: number;
  hints: number;
  titleAr: string;
}

export const IAP_PRODUCTS: Record<string, IapProductDefinition> = {
  'com.fatteshha.coins100': { productId: 'com.fatteshha.coins100', type: 'Consumable', coins: 100, bonusCoins: 0, hints: 0, titleAr: '100 عملة' },
  'com.fatteshha.coins500': { productId: 'com.fatteshha.coins500', type: 'Consumable', coins: 500, bonusCoins: 50, hints: 0, titleAr: '550 عملة' },
  'com.fatteshha.coins1000': { productId: 'com.fatteshha.coins1000', type: 'Consumable', coins: 1000, bonusCoins: 150, hints: 0, titleAr: '1,150 عملة' },
  'com.fatteshha.coins2500': { productId: 'com.fatteshha.coins2500', type: 'Consumable', coins: 2500, bonusCoins: 500, hints: 0, titleAr: '3,000 عملة' },
  'com.fatteshha.hints15': { productId: 'com.fatteshha.hints15', type: 'Consumable', coins: 0, bonusCoins: 0, hints: 15, titleAr: '15 تلميحاً' }
};

export function iapGrantFor(productId: string): { coins: number; hints: number } | null {
  const def = IAP_PRODUCTS[productId];
  if (!def) return null;
  return { coins: def.coins + def.bonusCoins, hints: def.hints };
}
