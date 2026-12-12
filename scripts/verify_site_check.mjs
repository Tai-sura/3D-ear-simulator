/**
 * Multi-viewport headless WebGL + DOM + Performance verification (`site-check` grade)
 * across Desktop (1440x900), Tablet (768x1024), Phone (390x844), and prefers-reduced-motion.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('C:\\Users\\surat\\AppData\\Roaming\\npm\\node_modules\\hyperframes\\node_modules\\puppeteer-core');

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_DIR = path.join(ROOT, 'assets', 'renders');
const CHROME_PATH =
  'C:\\Users\\surat\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1255\\chrome-headless-shell-win64\\chrome-headless-shell.exe';
const USER_DATA_DIR =
  'C:\\Users\\surat\\.gemini\\antigravity\\brain\\8ae1673c-969d-4a68-9149-048b9439ae66\\scratch\\chrome_profile_sitecheck';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, rel);
      if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function probeMetrics(page, measureFrames = false) {
  return await page.evaluate(async (doFrames) => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const canvas = document.querySelector('canvas');
    const cRect = canvas ? canvas.getBoundingClientRect() : null;
    const perf = window.__app?.getPerfInfo ? window.__app.getPerfInfo() : null;

    // Sample rendered canvas pixels (40x40 center grid) to guarantee non-blank WebGL output
    let pixelVariance = 0;
    let glRenderer = 'unknown';
    if (canvas) {
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        glRenderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : String(gl.getParameter(gl.RENDERER));
      }
      const tmp = document.createElement('canvas');
      tmp.width = 40;
      tmp.height = 40;
      const ctx = tmp.getContext('2d');
      if (ctx) {
        ctx.drawImage(canvas, 0, 0, 40, 40);
        const data = ctx.getImageData(0, 0, 40, 40).data;
        let sum = 0;
        let sumSq = 0;
        const n = 40 * 40;
        for (let i = 0; i < data.length; i += 4) {
          const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          sum += lum;
          sumSq += lum * lum;
        }
        const mean = sum / n;
        pixelVariance = Math.round((sumSq / n - mean * mean) * 100) / 100;
      }
    }

    // Check if any visible callout label overlaps InspectorPanel (<aside>)
    let labelPanelOverlaps = 0;
    const aside = document.querySelector('aside');
    if (aside) {
      const aRect = aside.getBoundingClientRect();
      const buttons = Array.from(document.querySelectorAll('button')).filter(
        (b) => b.style.transform === 'translate(-50%, -50%)'
      );
      for (const b of buttons) {
        const r = b.getBoundingClientRect();
        if (r.right > aRect.left + 2 && r.left < aRect.right && r.bottom > aRect.top && r.top < aRect.bottom) {
          labelPanelOverlaps++;
        }
      }
    }

    let msPerFrame = null;
    if (doFrames) {
      msPerFrame = await new Promise((resolve) => {
        let count = 0;
        const t0 = performance.now();
        const step = () => {
          if (++count < 60) requestAnimationFrame(step);
          else resolve(Math.round(((performance.now() - t0) / 60) * 100) / 100);
        };
        requestAnimationFrame(step);
      });
    }

    return {
      width: window.innerWidth,
      height: window.innerHeight,
      overflow,
      hasCanvas: Boolean(cRect && cRect.width > 40 && cRect.height > 40),
      blankCanvas: pixelVariance < 1.5,
      pixelVariance,
      glRenderer,
      perf,
      msPerFrame,
      labelPanelOverlaps,
    };
  }, measureFrames);
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  const { server, port } = await startServer();
  let browser;
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const shots = {};

  try {
    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: true,
      userDataDir: USER_DATA_DIR,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-gpu-sandbox',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    const page = await browser.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('requestfailed', (req) => failedRequests.push(`${req.url()} (${req.failure()?.errorText})`));
    page.on('response', (res) => {
      if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
    });

    // 1. Desktop 1440x900
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 850));

    shots.desktop_cutaway = await probeMetrics(page, true);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_cutaway.png') });

    // 1b. Desktop Exterior Mode (Coronal angle matching intact bone specimen)
    await page.evaluate(() => {
      window.__app.setLabelsVisible(false);
      window.__app.setViewMode('exterior');
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_exterior = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_exterior.png') });

    // 1c. Desktop Exterior 3/4 Hero (Pinna + Real BodyParts3D Temporal Bone)
    await page.evaluate(() => {
      window.__app.setPreset('heroThreeQuarter');
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_exterior_hero34 = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_exterior_hero34.png') });

    // 1d. Desktop X-Ray Mode (Glassy BodyParts3D Temporal Bone Shell)
    await page.evaluate(() => {
      window.__app.setViewMode('xray');
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_xray = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_xray.png') });

    // Restore cutaway mode before isolated nobone shot
    await page.evaluate(() => {
      window.__app.setViewMode('cutaway');
    });

    // 2. Desktop Hero Isolated (Bone & Tissue Hidden)
    await page.evaluate(() => {
      window.__app.setLabelsVisible(false);
      window.__app.setBoneVisible(false);
      window.__app.setPreset('heroThreeQuarter');
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_nobone = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_nobone.png') });

    // 3. Desktop Pinna Lateral (Thickness-Driven SSS + Fine Pores)
    await page.evaluate(() => window.__app.setPreset('pinnaLateral'));
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_pinna = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_pinna.png') });

    // 4. Desktop Ossicles Macro (Frosted Radial Eardrum + Bone Back On)
    await page.evaluate(() => {
      window.__app.setBoneVisible(true);
      window.__app.setPreset('ossiclesMacro');
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_ossicles = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_ossicles.png') });

    // 5. Desktop Cochlea & Labyrinth Macro
    await page.evaluate(() => window.__app.setPreset('cochleaMacro'));
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_cochlea = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_cochlea.png') });

    // 6. Desktop Staged Exploded View via URL deep-link (65% staged peel)
    await page.goto(`http://127.0.0.1:${port}/?view=heroThreeQuarter&explode=0.65&labels=0&bone=1`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 850));
    shots.desktop_exploded = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_exploded.png') });

    // 7. Reduced-motion state check
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(`http://127.0.0.1:${port}/?view=coronalCutaway`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 400));
    shots.reduced_motion = await probeMetrics(page, false);

    // 8. Tablet 768x1024
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.setViewport({ width: 768, height: 1024, deviceScaleFactor: 2 });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 700));
    shots.tablet_768 = await probeMetrics(page, true);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_tablet_768.png') });

    // 9. Phone 390x844
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 700));
    shots.phone_390 = await probeMetrics(page, true);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_phone_390.png') });

    // 10. Phase 2 Tab: Transduction (Desktop 1440x900)
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${port}/?tab=transduction`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 850));
    shots.tab_transduction = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_p2_transduction.png') });

    // 11. Phase 2 Tab: Pressure Amplification 26x & Moment Diagram (Desktop 1440x900)
    await page.goto(`http://127.0.0.1:${port}/?tab=pressure&view=ossiclesMacro`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 850));
    shots.tab_pressure = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_p2_pressure.png') });

    // 12. Phase 2 Tab: Cochlea Pitch Map (Desktop 1440x900)
    await page.goto(`http://127.0.0.1:${port}/?tab=cochlea&view=cochleaMacro`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 850));
    shots.tab_cochlea = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_p2_cochlea.png') });

    // 12b. Toggle 3-Chamber Cross-Section View inside CochleaPitchPanel
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent && (b.textContent.includes('三腔橫切面') || b.textContent.includes('Cross-Section'))
      );
      if (btn) btn.click();
    });
    await new Promise((r) => setTimeout(r, 350));
    shots.tab_cochlea_cross = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_p2_cochlea_cross.png') });

    // 13. Phase 2 Tab: Pathologies (Desktop 1440x900, click Bone Conduction card)
    await page.goto(`http://127.0.0.1:${port}/?tab=pathology`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 850));
    shots.tab_pathology = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_p2_pathology.png') });

    // 13b. New Dynamic 3D Upgrades (Desktop 1440x900)
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 600));

    // A: Ear Canal Fly-Through -> Fibrous Eardrum
    await page.evaluate(() => {
      window.__app.setLabelsVisible(false);
      window.__app.setSpotlightParts(['Pinna', 'Auditory_Canal', 'Eardrum']);
      window.__app.flyAlongSpline(
        [
          [-0.62, 0.08, 1.12],
          [-0.36, 0.06, 0.96],
        ],
        [
          [0.06, -0.03, -0.13],
          [0.14, -0.03, -0.14],
        ],
        0.55
      );
    });
    await new Promise((r) => setTimeout(r, 750));
    shots.flythrough_eardrum = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_flythrough.png') });

    // B: 3D Organ of Corti & Stereocilia Micro-Scene
    await page.evaluate(() => {
      window.__app.setSpotlightParts(null);
      window.__app.setMicroView('corti');
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.corti_micro = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_corti_micro.png') });

    // C: 3D Brain, Brainstem & Temporal Lobe Auditory Cortex
    await page.evaluate(() => {
      window.__app.setMicroView('ear');
      window.__app.setBrainVisible(true);
      window.__app.setSpotlightParts(['Auditory_Nerve']);
      window.__app.flyAlongSpline(
        [
          [1.04, 0.34, 4.72],
          [1.06, 0.34, 4.75],
        ],
        [
          [1.20, 0.22, 0.06],
          [1.22, 0.22, 0.06],
        ],
        0.55
      );
    });
    await page.waitForFunction(() => (window.__app?.getPerfInfo?.()?.triangles ?? 0) > 950000, { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 850));
    shots.brain_cortex = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_brain_cortex.png') });

    // D: 3-Axis Semicircular Canal Endolymph Flow + Vestibular Nerve
    await page.evaluate(() => {
      window.__app.setBrainVisible(false);
      window.__app.setSpotlightParts(['Anterior_Semicircular_Canal', 'Lateral_Semicircular_Canal', 'Vestibular_Nerve']);
      window.__app.setBalanceAxis('pitch');
      window.__app.flyAlongSpline(
        [
          [0.68, 0.40, 1.56],
          [0.70, 0.42, 1.58],
        ],
        [
          [0.66, 0.27, -0.24],
          [0.68, 0.28, -0.24],
        ],
        0.55
      );
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.balance_canals = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_balance_canals.png') });

    // E: Eustachian Dual-Chamber Pressure Particles + Equalized Airflow
    await page.evaluate(() => {
      window.__app.setBalanceAxis('none');
      window.__app.setPathology('blockedEustachian');
      window.__app.setEustachianMode('ascentOutward');
      window.__app.setSpotlightParts(['Eardrum', 'Eustachian_Tube']);
      window.__app.flyAlongSpline(
        [
          [0.50, -0.31, 3.02],
          [0.52, -0.32, 3.05],
        ],
        [
          [0.45, -0.35, -0.16],
          [0.46, -0.36, -0.16],
        ],
        0.55
      );
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.eustachian_air = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_eustachian_air.png') });

    // F: Posterior Vestibule + Lateral Semicircular Canal (Yaw) Zero-Overlap Check
    await page.evaluate(() => {
      window.__app.setPathology('normal');
      window.__app.setSpotlightParts(null);
      window.__app.setLabelsVisible(true);
      window.__app.setBalanceAxis('yaw');
      window.__app.flyAlongSpline(
        [
          [0.50, 0.44, -1.62],
          [0.52, 0.45, -1.65],
        ],
        [
          [0.46, 0.22, -0.35],
          [0.48, 0.22, -0.35],
        ],
        0.55
      );
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.balance_yaw_posterior = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_balance_yaw_posterior.png') });

    // F2: Isolated Posterior Vestibule + Lateral Semicircular Canal Check (Bone OFF)
    await page.evaluate(() => {
      window.__app.setBoneVisible(false);
    });
    await new Promise((r) => setTimeout(r, 500));
    shots.balance_yaw_posterior_nobone = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_balance_yaw_posterior_nobone.png') });

    // G: Eustachian-Eardrum Close-Up Zero-Overlap Check (Exterior Isolated)
    await page.evaluate(() => {
      window.__app.setBalanceAxis('none');
      window.__app.setViewMode('exterior');
      window.__app.setBoneVisible(false);
      window.__app.setLabelsVisible(true);
      window.__app.flyAlongSpline(
        [
          [0.32, -0.18, 1.52],
          [0.34, -0.18, 1.55],
        ],
        [
          [0.32, -0.22, -0.15],
          [0.34, -0.22, -0.15],
        ],
        0.55
      );
    });
    await new Promise((r) => setTimeout(r, 850));
    shots.eustachian_eardrum_closeup = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_eustachian_eardrum_closeup.png') });

    // 13c. Trigger Guided Tour to verify Cantonese & English MP3 requests load cleanly (HTTP 200)
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent && b.textContent.includes('導覽講解')
      );
      if (btn) btn.click();
    });
    await new Promise((r) => setTimeout(r, 700));
    await page.evaluate(() => {
      const enBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent && b.textContent.trim() === 'EN'
      );
      if (enBtn) enBtn.click();
    });
    await new Promise((r) => setTimeout(r, 700));
    shots.guided_tour_audio = await probeMetrics(page, false);

    // 14. Phase 2 Phone Split-Pane (390x844, ?tab=pressure)
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.goto(`http://127.0.0.1:${port}/?tab=pressure&view=ossiclesMacro`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__ready === true, { timeout: 25000 });
    await new Promise((r) => setTimeout(r, 750));
    shots.phone_pressure_390 = await probeMetrics(page, false);
    await page.screenshot({ path: path.join(OUT_DIR, 'web_p2_phone_pressure.png') });

    const allPass =
      pageErrors.length === 0 &&
      consoleErrors.length === 0 &&
      failedRequests.length === 0 &&
      Object.values(shots).every((s) => s.hasCanvas && !s.blankCanvas && !s.overflow && s.labelPanelOverlaps === 0);

    const report = {
      ok: allPass,
      pageErrors,
      consoleErrors,
      failedRequests,
      shots,
    };

    const reportPath = path.join(OUT_DIR, 'site_check_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!allPass) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

run();
