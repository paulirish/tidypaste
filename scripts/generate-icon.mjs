#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import pw from '../node_modules/@playwright/test/index.js';
const { chromium } = pw;

const repoRoot = path.resolve(import.meta.dirname, '..');
const destIcns = path.join(repoRoot, 'mac/AppIcon.icns');
const tmpDir = '/tmp/tidypaste-icon-build';

export const iconSvg = `
<svg width="1024" height="1024" viewBox="0 0 1024 1024" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <!-- macOS App Icon Drop Shadows (Apple HIG Specification) -->
    <filter id="f-app-shadow" x="0" y="0" width="1024" height="1024" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="28" stdDeviation="30" flood-color="#02091a" flood-opacity="0.5" />
      <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#02091a" flood-opacity="0.32" />
    </filter>

    <!-- Deep Vibrant macOS Blue Squircle Gradient -->
    <linearGradient id="f-bg" x1="100" y1="100" x2="924" y2="924" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3182f6" />
      <stop offset="35%" stop-color="#1662e0" />
      <stop offset="75%" stop-color="#0d46b8" />
      <stop offset="100%" stop-color="#062e88" />
    </linearGradient>

    <!-- Subtle Top Sheen -->
    <linearGradient id="f-sheen" x1="512" y1="100" x2="512" y2="560" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>

    <!-- Squircle Rim Bevel -->
    <linearGradient id="f-rim" x1="100" y1="100" x2="924" y2="924" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.8" />
      <stop offset="25%" stop-color="#ffffff" stop-opacity="0.25" />
      <stop offset="75%" stop-color="#ffffff" stop-opacity="0.05" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0.4" />
    </linearGradient>

    <!-- Clipboard Board Shadow -->
    <filter id="f-board-shadow" x="160" y="150" width="704" height="760" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="24" stdDeviation="26" flood-color="#020918" flood-opacity="0.55" />
      <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#020918" flood-opacity="0.35" />
    </filter>

    <!-- Clipboard Board: Translucent Deep Blue Glass / Acrylic -->
    <linearGradient id="f-board" x1="240" y1="210" x2="784" y2="840" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1e4eab" stop-opacity="0.95" />
      <stop offset="100%" stop-color="#0b2460" stop-opacity="0.98" />
    </linearGradient>

    <!-- Clipboard Board Border Stroke -->
    <linearGradient id="f-board-stroke" x1="240" y1="210" x2="784" y2="840" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#93c5fd" stop-opacity="0.8" />
      <stop offset="100%" stop-color="#1e40af" stop-opacity="0.8" />
    </linearGradient>

    <!-- Paper Sheet Shadow -->
    <filter id="f-paper-shadow" x="240" y="230" width="544" height="620" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#020a1c" flood-opacity="0.35" />
      <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#020a1c" flood-opacity="0.2" />
    </filter>

    <!-- Paper Sheet Gradient -->
    <linearGradient id="f-paper" x1="274" y1="250" x2="750" y2="810" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="85%" stop-color="#f8fafc" />
      <stop offset="100%" stop-color="#eef2f6" />
    </linearGradient>

    <!-- Metallic Clip Gradient -->
    <linearGradient id="f-clip" x1="370" y1="150" x2="654" y2="260" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="18%" stop-color="#e2e8f0" />
      <stop offset="48%" stop-color="#94a3b8" />
      <stop offset="78%" stop-color="#e2e8f0" />
      <stop offset="100%" stop-color="#64748b" />
    </linearGradient>

    <!-- Sparkle Radial Glows -->
    <radialGradient id="f-glow-cyan" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.95" />
      <stop offset="35%" stop-color="#38bdf8" stop-opacity="0.5" />
      <stop offset="70%" stop-color="#38bdf8" stop-opacity="0.15" />
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
    </radialGradient>

    <radialGradient id="f-glow-pink" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#f472b6" stop-opacity="0.85" />
      <stop offset="40%" stop-color="#f472b6" stop-opacity="0.4" />
      <stop offset="80%" stop-color="#f472b6" stop-opacity="0.1" />
      <stop offset="100%" stop-color="#f472b6" stop-opacity="0" />
    </radialGradient>

    <!-- Diamond Sparkle Gradients -->
    <linearGradient id="f-sparkle-cyan" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="30%" stop-color="#a5f3fc" />
      <stop offset="70%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#0284c7" />
    </linearGradient>

    <linearGradient id="f-sparkle-pink" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="30%" stop-color="#fbcfe8" />
      <stop offset="70%" stop-color="#f472b6" />
      <stop offset="100%" stop-color="#db2777" />
    </linearGradient>
  </defs>

  <!-- BASE SQUIRCLE -->
  <g filter="url(#f-app-shadow)">
    <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#f-bg)" />
    <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#f-sheen)" />
    <rect x="100.5" y="100.5" width="823" height="823" rx="184.5" stroke="url(#f-rim)" stroke-width="2.5" />
  </g>

  <!-- CLIPBOARD BASE BOARD -->
  <g filter="url(#f-board-shadow)">
    <rect x="238" y="210" width="548" height="626" rx="46" fill="url(#f-board)" stroke="url(#f-board-stroke)" stroke-width="3" />
  </g>

  <!-- PRISTINE WHITE PAPER SHEET -->
  <g filter="url(#f-paper-shadow)">
    <rect x="274" y="254" width="476" height="548" rx="26" fill="url(#f-paper)" />

    <!-- TIDY FORMATTED CONTENT -->
    <!-- Heading / Title (Rich Blue & Muted Grey) -->
    <rect x="328" y="340" width="46" height="34" rx="10" fill="#0284c7" />
    <rect x="384" y="340" width="168" height="34" rx="17" fill="#0284c7" />
    <rect x="562" y="340" width="134" height="34" rx="17" fill="#cbd5e1" />

    <line x1="328" y1="400" x2="696" y2="400" stroke="#e2e8f0" stroke-width="4" stroke-linecap="round" />

    <!-- List item 1 (Clean bullet) -->
    <circle cx="348" cy="452" r="12" fill="#0284c7" />
    <rect x="380" y="440" width="280" height="24" rx="12" fill="#334155" />

    <!-- List item 2 (Clean bullet) -->
    <circle cx="348" cy="516" r="12" fill="#0284c7" />
    <rect x="380" y="504" width="220" height="24" rx="12" fill="#334155" />

    <!-- Clean Syntax Tag Pills (Markdown / HTML transformed!) -->
    <g transform="translate(328, 570)">
      <rect x="0" y="0" width="105" height="42" rx="14" fill="#f59e0b" />
      <rect x="12" y="14" width="81" height="14" rx="7" fill="#ffffff" opacity="0.92" />

      <rect x="118" y="0" width="125" height="42" rx="14" fill="#3b82f6" />
      <rect x="130" y="14" width="101" height="14" rx="7" fill="#ffffff" opacity="0.92" />

      <rect x="256" y="0" width="112" height="42" rx="14" fill="#10b981" />
      <rect x="268" y="14" width="88" height="14" rx="7" fill="#ffffff" opacity="0.92" />
    </g>

    <!-- Bottom tidy paragraph lines -->
    <rect x="328" y="644" width="340" height="20" rx="10" fill="#94a3b8" />
    <rect x="328" y="682" width="260" height="20" rx="10" fill="#cbd5e1" />
  </g>

  <!-- 3D METALLIC CHROME CLIP -->
  <g filter="drop-shadow(0 12px 16px rgba(2,8,24,0.45))">
    <!-- Clip Arch Loop -->
    <path d="M 462 188 C 462 158 562 158 562 188" stroke="url(#f-clip)" stroke-width="26" stroke-linecap="round" fill="none" />
    <path d="M 462 188 C 462 162 562 162 562 188" stroke="#ffffff" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.9" />

    <!-- Main Clip Bracket Bar -->
    <rect x="370" y="182" width="284" height="82" rx="22" fill="url(#f-clip)" stroke="#ffffff" stroke-width="2.5" stroke-opacity="0.9" />
    <!-- Center Beveled Inset -->
    <rect x="424" y="202" width="176" height="28" rx="14" fill="#0f172a" opacity="0.85" />
    <!-- Center Grip Knob / Rivet -->
    <circle cx="512" cy="216" r="9" fill="#f8fafc" />
    <circle cx="512" cy="216" r="4.5" fill="#475569" />
  </g>

  <!-- THE TIDY MAGIC SPARKLES -->
  <!-- Sparkle 1: Primary Cyan Gem (Top Right) -->
  <circle cx="735" cy="245" r="120" fill="url(#f-glow-cyan)" />
  <path d="M 735 150 Q 735 245 830 245 Q 735 245 735 340 Q 735 245 640 245 Q 735 245 735 150 Z" fill="url(#f-sparkle-cyan)" />
  <circle cx="735" cy="245" r="14" fill="#ffffff" />

  <!-- Sparkle 2: Pink / Rose Starlet (Upper companion) -->
  <circle cx="658" cy="176" r="70" fill="url(#f-glow-pink)" />
  <path d="M 658 131 Q 658 176 703 176 Q 658 176 658 221 Q 658 176 613 176 Q 658 176 658 131 Z" fill="url(#f-sparkle-pink)" />
  <circle cx="658" cy="176" r="9" fill="#ffffff" />

  <!-- Sparkle 3: Tiny Bright White Starlet (Right edge) -->
  <g transform="translate(805, 305) scale(0.38)">
    <path d="M 0,-60 Q 0,0 60,0 Q 0,0 0,60 Q 0,0 -60,0 Q 0,0 0,-60 Z" fill="#ffffff" />
  </g>

  <!-- Sparkle 4: Tiny Gold Starlet (Above clip) -->
  <g transform="translate(680, 285) scale(0.28)">
    <path d="M 0,-60 Q 0,0 60,0 Q 0,0 0,60 Q 0,0 -60,0 Q 0,0 0,-60 Z" fill="#fde047" />
  </g>
</svg>
`;

async function main() {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const iconsetDir = path.join(tmpDir, 'AppIcon.iconset');
  fs.mkdirSync(iconsetDir, { recursive: true });

  console.log('Rendering 1024x1024 master icon via Playwright...');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent;overflow:hidden;">${iconSvg}</body></html>`);
  const masterPng = path.join(tmpDir, 'icon_1024.png');
  await page.screenshot({ path: masterPng, omitBackground: true });
  await browser.close();

  /** @type {readonly [string, number][]} */
  const sizes = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024],
  ];

  console.log('Downsampling iconset resolutions with sips...');
  for (const [name, size] of sizes) {
    const dest = path.join(iconsetDir, name);
    if (size === 1024) {
      fs.copyFileSync(masterPng, dest);
    } else {
      execSync(`sips -z ${size} ${size} "${masterPng}" --out "${dest}"`, { stdio: 'ignore' });
    }
  }

  console.log('Compiling AppIcon.icns with iconutil...');
  execSync(`iconutil -c icns "${iconsetDir}" -o "${destIcns}"`);
  console.log(`Successfully updated ${destIcns}`);

  fs.rmSync(tmpDir, { recursive: true, force: true });
}

main().catch(console.error);
