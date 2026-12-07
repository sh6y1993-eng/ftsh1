// Adaptive layout checks (no server needed): npx tsx tests/verify-adaptive-layout.mjs
import fs from 'fs';
import path from 'path';
import { classifyViewport } from '../src/utils/deviceClass.ts';

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) {
    passed++;
    console.log(`✅ PASS [Adaptive] ${name}${detail ? ' -> ' + detail : ''}`);
  } else {
    failed++;
    console.log(`❌ FAIL [Adaptive] ${name}${detail ? ' -> ' + detail : ''}`);
  }
};

const devices = [
  ['iPhone SE (375x667)', 375, 667, 'compact'],
  ['iPhone 13 mini (375x812)', 375, 812, 'compact'],
  ['iPhone 14 (390x844)', 390, 844, 'regular'],
  ['iPhone 15 Pro (393x852)', 393, 852, 'regular'],
  ['iPhone 15 Pro Max (430x932)', 430, 932, 'large'],
  ['iPhone 16 Pro Max (440x956)', 440, 956, 'large'],
  ['iPad portrait (820x1180)', 820, 1180, 'tablet'],
  ['iPad mini portrait (744x1133)', 744, 1133, 'tablet']
];
for (const [name, w, h, expected] of devices) {
  const got = classifyViewport(w, h);
  check(`${name} is "${expected}"`, got === expected, got);
}

const css = fs.readFileSync(path.resolve('src/index.css'), 'utf-8');
check('index.css scales rem by viewport width and height on phones only', /@media \(max-width: 639px\)\s*\{\s*html\s*\{\s*font-size:\s*clamp\(13px, min\(calc\(100vw \/ 24\.5\), calc\(100dvh \/ 53\)\), 17px\)/.test(css));
const main = fs.readFileSync(path.resolve('src/main.tsx'), 'utf-8');
check('main.tsx starts device class tracking', main.includes('startDeviceClassTracking()'));

// the scale formula must give 16px on the reference phone and never leave 13-17px
const px = (w, h) => Math.min(17, Math.max(13, Math.min(w / 24.5, h / 53)));
check('393x852 gives about 16px', Math.abs(px(393, 852) - 16) < 0.2, px(393, 852).toFixed(2));
check('iPhone SE stays readable (>= 13px) and smaller than the reference', px(375, 667) >= 13 && px(375, 667) < 16, px(375, 667).toFixed(2));
check('Pro Max is capped at 17px', px(440, 956) <= 17, px(440, 956).toFixed(2));

console.log(`\n=== ADAPTIVE LAYOUT SUMMARY: ${passed}/${passed + failed} PASSED ===`);
process.exit(failed ? 1 : 0);
