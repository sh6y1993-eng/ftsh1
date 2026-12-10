// Store economy: online cards + modes are bought with coins (real money stays only for the coin packs), promo code "ajm93".
// Runs the REAL server engine (bundled in memory) and checks the wiring in server.ts / UI by source inspection.
// Run: npm run test:store
import { build } from 'esbuild';
import fs from 'node:fs';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`✅ PASS [Store] ${name}`); }
  else { failed++; console.log(`❌ FAIL [Store] ${name} ${detail}`); }
};

const bundled = await build({
  entryPoints: ['src/engine/serverAuthoritativeEngine.ts'],
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent'
});
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const { executeServerStoreAction } = mod;
const cats = await build({ entryPoints: ['src/engine/gameCategories.ts'], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent' });
const G = await import('data:text/javascript;base64,' + Buffer.from(cats.outputFiles[0].text).toString('base64'));

const fresh = (extra = {}) => ({ username: 'player1', coins: 1000, hintsRemaining: 0, battleCards: { CARD_FREEZE_OPPONENT: 0, CARD_SANDSTORM: 0, CARD_BLIND_WORDS: 0, CARD_STEAL_POINTS: 0, CARD_SHIELD: 0 }, ...extra });
const run = (u, action, payload = {}) => executeServerStoreAction(u, action, payload, '2026-12-07');

// --- every online card has a coin price and costs coins
check('all 5 battle cards have a positive coin price', G.BATTLE_CARD_ITEMS.length === 5 && G.BATTLE_CARD_ITEMS.every(c => c.coinPrice > 0));
check('speed mode has a positive coin price', G.ONLINE_MODE_ITEMS.every(m => m.coinPrice > 0));
{
  const u = fresh(); const card = G.BATTLE_CARD_ITEMS[0];
  const r = run(u, 'BUY_BATTLE_CARD', { itemId: card.id });
  check('buying a card deducts its price and adds one card', r.ok && u.coins === 1000 - card.coinPrice && u.battleCards[card.id] === 1);
}
{
  const u = fresh({ coins: 10 }); const card = G.BATTLE_CARD_ITEMS[0];
  const r = run(u, 'BUY_BATTLE_CARD', { itemId: card.id });
  check('not enough coins => rejected, nothing granted', !r.ok && r.status === 400 && u.coins === 10 && u.battleCards[card.id] === 0);
}
check('unknown card id rejected', run(fresh(), 'BUY_BATTLE_CARD', { itemId: 'CARD_NOPE' }).status === 404);
{
  const u = fresh();
  const r = run(u, 'BUY_BATTLE_CARD_BUNDLE');
  check('bundle costs coins and gives freeze+sandstorm+shield', r.ok && u.coins === 1000 - G.BATTLE_CARD_BUNDLE_PRICE && u.battleCards.CARD_FREEZE_OPPONENT === 1 && u.battleCards.CARD_SANDSTORM === 1 && u.battleCards.CARD_SHIELD === 1);
  const u2 = fresh({ coins: 5 });
  check('bundle rejected without coins', run(u2, 'BUY_BATTLE_CARD_BUNDLE').status === 400 && u2.coins === 5);
  const single = ['CARD_FREEZE_OPPONENT', 'CARD_SANDSTORM', 'CARD_SHIELD'].reduce((a, id) => a + G.BATTLE_CARD_ITEMS.find(c => c.id === id).coinPrice, 0);
  check('bundle is cheaper than buying the 3 cards one by one', G.BATTLE_CARD_BUNDLE_PRICE < single);
}

// --- online mode
{
  const mode = G.ONLINE_MODE_ITEMS[0];
  const u = fresh({ unlockedOnlineModes: [] });
  const r = run(u, 'BUY_ONLINE_MODE', { modeId: mode.id });
  check('mode purchase deducts coins and unlocks it', r.ok && u.coins === 1000 - mode.coinPrice && u.unlockedOnlineModes.includes(mode.id));
  const again = run(u, 'BUY_ONLINE_MODE', { modeId: mode.id });
  check('buying the mode twice is rejected (no double charge)', again.status === 409 && u.coins === 1000 - mode.coinPrice);
  const poor = fresh({ coins: 100, unlockedOnlineModes: [] });
  check('mode not unlocked without enough coins', run(poor, 'BUY_ONLINE_MODE', { modeId: mode.id }).status === 400 && !poor.unlockedOnlineModes.includes(mode.id));
  const newUser = fresh({ unlockedOnlineModes: [] });
  run(newUser, 'CLAIM_DAILY_PACK');
  check('any store action no longer auto-unlocks the mode', !newUser.unlockedOnlineModes.includes(mode.id));
}

// --- promo code
{
  const u = fresh({ coins: 200 });
  const r = run(u, 'REDEEM_CODE', { code: 'ajm93' });
  check('ajm93 gives 20,000 coins', r.ok && u.coins === 20200);
  const again = run(u, 'REDEEM_CODE', { code: 'ajm93' });
  check('code works once per account', again.status === 409 && u.coins === 20200);
  const u2 = fresh({ coins: 0 });
  check('code is case-insensitive and trimmed', run(u2, 'REDEEM_CODE', { code: '  AJM93 ' }).ok && u2.coins === 20000);
  const u4 = fresh({ coins: 0 });
  check('3my ajm93 gives 20,000 coins (extra spaces ok)', run(u4, 'REDEEM_CODE', { code: ' 3MY   ajm93 ' }).ok && u4.coins === 20000);
  const u3 = fresh({ coins: 0 });
  check('wrong code rejected', run(u3, 'REDEEM_CODE', { code: 'ajm94' }).status === 400 && u3.coins === 0);
  check('empty code rejected', run(fresh(), 'REDEEM_CODE', { code: '' }).status === 400);
  const g = fresh({ username: 'guest_abc', coins: 0 });
  check('guests cannot redeem codes', run(g, 'REDEEM_CODE', { code: 'ajm93' }).status === 403 && g.coins === 0);
}
check('the code is never shipped in client code', !fs.readdirSync('src', { recursive: true }).filter(f => /\.(tsx?|css)$/.test(String(f)) && !String(f).startsWith('engine')).some(f => /ajm93/i.test(fs.readFileSync(`src/${f}`, 'utf8'))));

// --- wiring
const server = fs.readFileSync('server.ts', 'utf8');
check('server spends a card from stock on every WS use (no stock => refused)', server.includes('BATTLE_CARD_NO_STOCK') && server.includes('cardOwner.battleCards![cardId] = stockBefore - 1'));
check('rooms: speed mode creation is blocked unless unlocked (HTTP + WS)', (server.match(/consumeOnlineModeAccess\(/g) || []).length >= 4 && server.includes("code: 'MODE_LOCKED'"));
check('server no longer force-unlocks the speed mode', !/unlockedOnlineModes\.push\('SPEED_REVEAL_20S'\)/.test(server));
check('promo code attempts are rate limited', server.includes('redeemCodeRateMap'));
const store = fs.readFileSync('src/components/StoreModal.tsx', 'utf8');
check('store has the promo code box', store.includes('promo-code-input') && store.includes("'REDEEM_CODE'"));
check('store sells cards, bundle and mode with coins', store.includes('buy-card-') && store.includes('buy-card-bundle') && store.includes('buy-mode-'));
check('store no longer calls cards/modes free', !/مجاني ومفتوح|مفتوح مجاناً|مجاني للجميع/.test(store));
check('real-money store (coin packs) is untouched', fs.existsSync('src/components/RealMoneyStore.tsx') && fs.readFileSync('src/engine/iapProducts.ts', 'utf8').includes('com.fatteshha.coins100'));
const lobby = fs.readFileSync('src/screens/OnlineLobbyScreen.tsx', 'utf8');
check('lobby: speed mode shows a lock + price and opens the store when locked', lobby.includes('isSpeedModeUnlocked') && !lobby.includes('const isSpeedModeUnlocked = true'));
const og = fs.readFileSync('src/screens/OnlineGameScreen.tsx', 'utf8');
check('online game: card buttons show owned count and open the store at 0', og.includes('BATTLE_CARD_INVENTORY') && og.includes('×${owned}'));


// --- speed mode: one free trial, then 500 coins or the "free" code
{
  const u = fresh({ coins: 0 });
  const f = run(u, 'REDEEM_CODE', { code: ' FREE ' });
  check('code "free" unlocks the speed mode (no coins)', f.ok && u.unlockedOnlineModes.includes('SPEED_REVEAL_20S') && u.coins === 0);
  check('code "free" works once per account', run(u, 'REDEEM_CODE', { code: 'free' }).status === 409);
  const owner = fresh({ coins: 0, unlockedOnlineModes: ['SPEED_REVEAL_20S'] });
  check('code "free" does not burn the code when the mode is already owned', run(owner, 'REDEEM_CODE', { code: 'free' }).status === 409 && !(owner.redeemedPromoCodes || []).includes('free'));
  const g = fresh({ username: 'guest_x', coins: 0 });
  check('guests cannot use "free"', run(g, 'REDEEM_CODE', { code: 'free' }).status === 403);
  const buyer = fresh({ coins: 500 });
  check('speed mode can be bought with 500 coins', run(buyer, 'BUY_ONLINE_MODE', { modeId: 'SPEED_REVEAL_20S' }).ok && buyer.coins === 0 && buyer.unlockedOnlineModes.includes('SPEED_REVEAL_20S'));
}
check('server: one free speed-mode trial per account, consumed on room creation, then locked', server.includes('speedTrialUsed') && server.includes('function consumeOnlineModeAccess') && server.includes('user.speedTrialUsed = true'));
check('server: quick match also checks the speed-mode access', /case 'QUICK_MATCH'[\s\S]{0,1800}consumeOnlineModeAccess\(/.test(server));
check('server: old free speed-mode grants are removed once (speedModeMigrated)', server.includes('speedModeMigrated') && server.includes("filter(m => m !== 'SPEED_REVEAL_20S')"));
check('lobby: new players see a free-trial badge, then the lock', lobby.includes('speedTrialAvailable') && lobby.includes('تجربة مجانية'));

console.log(`\n=== STORE ECONOMY SUMMARY: ${passed}/${passed + failed} PASSED ===`);
process.exit(failed ? 1 : 0);
