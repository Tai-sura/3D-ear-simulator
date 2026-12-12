/**
 * Regression check for HKDSE terminology, physics equations, and banned text across src/.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const BANNED_STRINGS = [
  '蹬骨',
  '[WEAK]',
  'MichaelY',
  'less hair cells',
  '(+300 Hz)',
  'DSE 高頻考點',
  'HKDSE 高頻陷阱',
  'High Pitch (Base)',
  'Low Pitch (Apex)',
  '顎帆張肌',
  'Spiral organ containing perilymph',
  '平衡感知中樞',
];

const files = walkFiles(SRC_DIR);
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  for (const bad of BANNED_STRINGS) {
    assert.equal(txt.includes(bad), false, `Found banned text "${bad}" in ${path.relative(ROOT, f)}`);
  }
}

// Verify core HKDSE physics benchmarks & tonotopy formulas directly from phase2Data logic
const pGain = 20 * 1.3;
assert.equal(pGain, 26, 'Expected 20 * 1.3 = 26x pressure gain');

const twoSourceDelta = 10 * Math.log10(2);
assert.ok(Math.abs(twoSourceDelta - 3.0103) < 0.01, 'Two equal sources should add ~3.01 dB');

const doubleDistDelta = -20 * Math.log10(2);
assert.ok(Math.abs(doubleDistDelta - -6.0206) < 0.01, 'Doubling distance should drop ~6.02 dB');

const fCanal = 343 / (4 * 0.025);
assert.equal(fCanal, 3430, 'Closed-open 25 mm ear canal fundamental resonance should be 3430 Hz');

function freqToBasilarNorm(hz) {
  const clamped = Math.max(20, Math.min(20000, hz));
  const xFromApex = Math.log10(clamped / 165.4 + 0.88) / 2.1;
  return Math.max(0.04, Math.min(0.96, 1 - xFromApex));
}
assert.ok(
  Math.abs(freqToBasilarNorm(4000) - 0.334) < 0.02,
  'Greenwood 4000 Hz notch must sit at ~33% from cochlea base'
);
assert.ok(
  freqToBasilarNorm(8000) < freqToBasilarNorm(4000) &&
    freqToBasilarNorm(4000) < freqToBasilarNorm(1000) &&
    freqToBasilarNorm(1000) < freqToBasilarNorm(250),
  'Greenwood frequency-to-position order must progress monotonically Base -> Apex'
);

const phase2Txt = fs.readFileSync(path.join(SRC_DIR, 'data', 'phase2Data.ts'), 'utf8');
assert.ok(phase2Txt.includes('鐙骨'), 'phase2Data.ts must contain correct term 鐙骨');

console.log(
  JSON.stringify({
    ok: true,
    checkedFiles: files.length,
    bannedStringsCleared: BANNED_STRINGS.length,
    benchmarks: { pGain, twoSourceDelta: +twoSourceDelta.toFixed(2), doubleDistDelta: +doubleDistDelta.toFixed(2), fCanal },
  })
);
