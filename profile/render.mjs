import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_PATH = path.join(ROOT, 'profile', 'data', 'github.json');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const FONT_REGULAR_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-400-normal.woff2'
);
const FONT_BOLD_PATH = path.join(
  ROOT,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-700-normal.woff2'
);

const FONT_REGULAR_BUF = await fs.readFile(FONT_REGULAR_PATH);
const FONT_BOLD_BUF = await fs.readFile(FONT_BOLD_PATH);
const fontCache = new Map();

const LOOP_SECONDS = 12;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function esc(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function r(n) {
  return Number(n.toFixed(2));
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stringSeed(str) {
  const buf = crypto.createHash('sha256').update(str).digest();
  return buf.readUInt32LE(0);
}

function wrapText(text, maxChars, maxLines = 3) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(' ');
  if (remaining) {
    if (remaining.length <= maxChars) {
      lines.push(remaining);
    } else {
      lines.push(remaining.slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…');
    }
  }
  return lines.slice(0, maxLines);
}

function formatNumber(n) {
  return Number(n).toLocaleString('en-US');
}

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatFullDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function colorDist(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function rgbLuminance([red, green, blue]) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function rgbSaturation([red, green, blue]) {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  if (max === 0) return 0;
  return (max - min) / max;
}

function getRelativeLuminance(hex) {
  const [red, green, blue] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// ---------------------------------------------------------------------------
// Font Subsetting (JetBrains Mono embedded as base64 WOFF2)
// ---------------------------------------------------------------------------

async function getSubsetFontCss(text, weights = [400, 700]) {
  const uniqueChars = [...new Set((text + ' ').split(''))].sort().join('');
  const parts = [];

  for (const weight of weights) {
    const key = `${weight}:${uniqueChars}`;
    let b64 = fontCache.get(key);
    if (!b64) {
      const source = weight >= 600 ? FONT_BOLD_BUF : FONT_REGULAR_BUF;
      const subset = await subsetFont(source, uniqueChars, { targetFormat: 'woff2' });
      b64 = Buffer.from(subset).toString('base64');
      fontCache.set(key, b64);
    }
    parts.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format('woff2');}`
    );
  }

  return parts.join('');
}

// ---------------------------------------------------------------------------
// Vector Icons (simple-icons + crisp fallbacks for missing icons)
// ---------------------------------------------------------------------------

const CUSTOM_ICONS = {
  java: {
    color: '#F89820',
    viewBox: '0 0 24 24',
    content: `<path fill="#F89820" d="M8.851 18.56s-.917.534.653.714c1.902.218 2.874.187 4.969-.211 0 0 .552.346 1.321.646-4.699 2.013-10.633-.118-6.943-1.149M8.276 15.933s-1.028.761.542.924c2.032.209 3.636.227 6.413-.308 0 0 .384.389.987.602-5.679 1.661-12.007.13-7.942-1.218M13.116 11.475c1.158 1.333-.304 2.533-.304 2.533s2.939-1.518 1.589-3.418c-1.261-1.772-2.228-2.652 3.007-5.688 0 0-8.216 2.051-4.292 6.573M19.33 20.504s.679.559-.747.991c-2.712.822-11.288 1.069-13.669.033-.856-.373.75-.89 1.254-.998.527-.114.828-.093.828-.093-.953-.671-6.156 1.317-2.643 1.887 9.58 1.553 17.462-.7 14.977-1.82M9.292 13.21s-4.362 1.036-1.544 1.412c1.189.159 3.561.123 5.77-.062 1.806-.152 3.618-.477 3.618-.477s-.637.272-1.098.587c-4.429 1.165-12.986.623-10.522-.568 2.082-1.006 3.776-.892 3.776-.892M17.116 17.584c4.503-2.34 2.421-4.589.968-4.285-.355.074-.515.138-.515.138s.132-.207.385-.297c2.875-1.011 5.086 2.981-.928 4.562 0 0 .07-.062.09-.118M14.401 0s2.494 2.494-2.365 6.33c-3.896 3.077-.888 4.832-.001 6.836-2.274-2.053-3.943-3.858-2.824-5.539 1.644-2.469 6.197-3.665 5.19-7.627M9.734 23.924c4.322.277 10.959-.153 11.116-2.198 0 0-.302.775-3.572 1.391-3.688.694-8.239.613-10.937.168 0 0 .553.457 3.393.639"/>`,
  },
  aws: {
    color: '#FF9900',
    viewBox: '0 0 24 24',
    content: `<path fill="currentColor" d="M6.763 10.036c0 .296.032.535.088.71.064.176.144.368.256.576.04.063.056.127.056.183 0 .08-.048.16-.152.24l-.503.335a.383.383 0 0 1-.208.072c-.08 0-.16-.04-.239-.112a2.47 2.47 0 0 1-.287-.375 6.18 6.18 0 0 1-.248-.471c-.622.734-1.405 1.101-2.347 1.101-.67 0-1.205-.191-1.596-.574-.391-.384-.59-.894-.59-1.533 0-.678.239-1.23.726-1.644.487-.415 1.133-.623 1.955-.623.272 0 .551.024.846.064.296.04.6.104.918.176v-.583c0-.607-.127-1.03-.375-1.277-.255-.248-.686-.367-1.3-.367-.28 0-.568.031-.863.103-.295.072-.583.16-.862.272a2.287 2.287 0 0 1-.28.104.488.488 0 0 1-.127.023c-.112 0-.168-.08-.168-.247v-.391c0-.128.016-.224.056-.28a.597.597 0 0 1 .224-.167c.279-.144.614-.264 1.005-.36a4.84 4.84 0 0 1 1.246-.151c.95 0 1.644.216 2.091.647.439.43.662 1.085.662 1.963v2.586zm-3.24 1.214c.263 0 .534-.048.822-.144.287-.096.543-.271.758-.51.128-.152.224-.32.272-.512.047-.191.08-.423.08-.694v-.335a6.66 6.66 0 0 0-.735-.136 6.02 6.02 0 0 0-.75-.048c-.535 0-.926.104-1.19.32-.263.215-.39.518-.39.917 0 .375.095.655.295.846.191.2.47.296.838.296zm6.41.862c-.144 0-.24-.024-.304-.08-.064-.048-.12-.16-.168-.311L7.586 5.55a1.398 1.398 0 0 1-.072-.32c0-.128.064-.2.191-.2h.783c.151 0 .255.025.31.08.065.048.113.16.16.312l1.342 5.284 1.245-5.284c.04-.16.088-.264.151-.312a.549.549 0 0 1 .32-.08h.638c.152 0 .256.025.32.08.063.048.12.16.151.312l1.261 5.348 1.381-5.348c.048-.16.104-.264.16-.312a.52.52 0 0 1 .311-.08h.743c.127 0 .2.065.2.2 0 .04-.009.08-.017.128a1.137 1.137 0 0 1-.056.2l-1.923 6.17c-.048.16-.104.263-.168.311a.51.51 0 0 1-.303.08h-.687c-.151 0-.255-.024-.32-.08-.063-.056-.119-.16-.15-.32l-1.238-5.148-1.23 5.14c-.04.16-.087.264-.15.32-.065.056-.177.08-.32.08zm10.256.215c-.415 0-.83-.048-1.229-.143-.399-.096-.71-.2-.918-.32-.128-.071-.215-.151-.247-.223a.563.563 0 0 1-.048-.224v-.407c0-.167.064-.247.183-.247.048 0 .096.008.144.024.048.016.12.048.2.08.271.12.566.215.878.279.319.064.63.096.95.096.502 0 .894-.088 1.165-.264a.86.86 0 0 0 .415-.758.777.777 0 0 0-.215-.559c-.144-.151-.416-.287-.807-.415l-1.157-.36c-.583-.183-1.014-.454-1.277-.813a1.902 1.902 0 0 1-.4-1.158c0-.335.073-.63.216-.886.144-.255.335-.479.575-.654.24-.184.51-.32.83-.415.32-.096.655-.136 1.006-.136.175 0 .359.008.535.032.183.024.35.056.518.088.16.04.312.08.455.127.144.048.256.096.336.144a.69.69 0 0 1 .24.2.43.43 0 0 1 .071.263v.375c0 .168-.064.256-.184.256a.83.83 0 0 1-.303-.096 3.652 3.652 0 0 0-1.532-.311c-.455 0-.815.071-1.062.223-.248.152-.375.383-.375.71 0 .224.08.416.24.567.159.152.454.304.878.44l1.134.358c.574.184.99.44 1.237.767.247.327.367.702.367 1.117 0 .343-.072.655-.207.926-.144.272-.336.511-.583.703-.248.2-.543.343-.886.447-.36.111-.734.167-1.142.167z"/><path fill="#FF9900" d="M21.653 16.843c-2.62 1.933-6.421 2.963-9.694 2.963-4.588 0-8.719-1.696-11.84-4.516-.246-.222-.026-.525.27-.352 3.37 1.961 7.535 3.141 11.838 3.141 2.902 0 6.093-.601 9.033-1.848.443-.189.814.29.393.612z"/><path fill="#FF9900" d="M22.742 15.6c-.335-.429-2.216-.203-3.063-.102-.257.031-.296-.193-.064-.355 1.5-1.055 3.961-.751 4.247-.398.287.356-.076 2.82-1.482 3.997-.216.181-.422.084-.326-.155.316-.79 1.024-2.559.688-2.987z"/>`,
  },
  linkedin: {
    color: '#0A66C2',
    viewBox: '0 0 24 24',
    content: `<rect x="2" y="2" width="20" height="20" rx="3.5" fill="#0A66C2"/><path fill="#FFFFFF" d="M7.12 9.42h2.46v7.92H7.12V9.42zm1.23-3.93c.79 0 1.43.64 1.43 1.43s-.64 1.43-1.43 1.43-1.43-.64-1.43-1.43.64-1.43 1.43-1.43zm2.78 3.93h2.36v1.08h.03c.33-.62 1.13-1.28 2.33-1.28 2.49 0 2.95 1.64 2.95 3.77v4.35h-2.46v-3.86c0-.92-.02-2.1-1.28-2.1-1.28 0-1.48 1-1.48 2.03v3.93h-2.45V9.42z"/>`,
  },
  globe: {
    color: '#FF6A13',
    viewBox: '0 0 24 24',
    content: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path fill="none" stroke="currentColor" stroke-width="1.6" d="M3.2 9h17.6M3.2 15h17.6M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/>`,
  },
};

function getIconSvg(key, palette, mode, size = 34, x = 0, y = 0) {
  if (CUSTOM_ICONS[key]) {
    const ic = CUSTOM_ICONS[key];
    const strokeOrFillColor = key === 'aws' ? palette.text : key === 'globe' ? palette.accent : ic.color;
    return `<g transform="translate(${r(x)} ${r(y)})" color="${strokeOrFillColor}"><svg width="${size}" height="${size}" viewBox="${ic.viewBox}">${ic.content}</svg></g>`;
  }

  const si = simpleIcons[key];
  if (!si) {
    return `<g transform="translate(${r(x)} ${r(y)})"><rect width="${size}" height="${size}" rx="6" fill="none" stroke="${palette.accent}" stroke-width="1.8"/><circle cx="${r(size / 2)}" cy="${r(size / 2)}" r="${r(size / 6)}" fill="${palette.accent}"/></g>`;
  }

  let fill = `#${si.hex}`;
  const lum = getRelativeLuminance(fill);
  if (mode === 'dark' && lum < 0.08) {
    fill = palette.text;
  } else if (mode === 'light' && lum > 0.86) {
    fill = palette.text;
  }

  const scale = size / 24;
  return `<g transform="translate(${r(x)} ${r(y)}) scale(${r(scale)})"><path d="${si.path}" fill="${fill}"/></g>`;
}

// ---------------------------------------------------------------------------
// 5x7 Pixel Font for Header Name (uppercase A-Z, 0-9, space, ., -)
// ---------------------------------------------------------------------------

const PIXEL_FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

// ---------------------------------------------------------------------------
// Avatar 40x40 Grid Builder (supports both NK. logo and real portraits)
// ---------------------------------------------------------------------------

async function buildAvatarGrid(avatarPath) {
  const { data, info } = await sharp(avatarPath)
    .resize(40, 40, { fit: 'cover', position: 'attention', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = [];
  for (let i = 0; i < data.length; i += info.channels) {
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }

  // Average the 4 corners to detect the plain background color
  const corners = [pixels[0], pixels[39], pixels[39 * 40], pixels[39 * 40 + 39]];
  const bg = [
    Math.round(corners.reduce((s, c) => s + c[0], 0) / 4),
    Math.round(corners.reduce((s, c) => s + c[1], 0) / 4),
    Math.round(corners.reduce((s, c) => s + c[2], 0) / 4),
  ];
  const bgIsDark = rgbLuminance(bg) < 128;

  // Detect whether image is a crisp graphic logo (few saturated accent pixels + neutral fg)
  let fgCount = 0;
  let accentCount = 0;
  let neutralFgCount = 0;
  for (const p of pixels) {
    if (colorDist(p, bg) > 26) {
      fgCount += 1;
      const sat = rgbSaturation(p);
      if (sat > 0.45 && p[0] > p[2] + 60) {
        accentCount += 1;
      } else if (sat < 0.22) {
        neutralFgCount += 1;
      }
    }
  }
  const isLogo = fgCount > 0 && accentCount > 0 && (accentCount + neutralFgCount) / fgCount > 0.72;

  const grid = [];
  for (let y = 0; y < 40; y++) {
    const row = [];
    for (let x = 0; x < 40; x++) {
      const p = pixels[y * 40 + x];
      const dist = colorDist(p, bg);
      if (dist <= (isLogo ? 32 : 24)) {
        row.push({ kind: 'bg', level: 0 });
        continue;
      }
      if (isLogo) {
        const sat = rgbSaturation(p);
        if (sat > 0.18 && p[0] > p[2] + 18) {
          row.push({ kind: 'accent', level: 6, alpha: Math.min(1, dist / 90) });
        } else {
          // Crisp anti-aliased edge detection for logo lettering
          const lum = rgbLuminance(p);
          const bgLum = rgbLuminance(bg);
          const contrast = Math.min(1, Math.abs(lum - bgLum) / Math.max(1, bgIsDark ? 210 - bgLum : bgLum - 25));
          row.push({ kind: contrast > 0.62 ? 'logo' : 'logoSoft', level: contrast > 0.62 ? 5 : 3 });
        }
      } else {
        // Real portrait photo: map luminance to 7 shades (1..6, 0 reserved for empty bg)
        const lum = rgbLuminance(p) / 255;
        const intensity = bgIsDark ? lum : 1 - lum;
        const shade = Math.max(1, Math.min(6, Math.round(intensity * 5.6) + 1));
        row.push({ kind: 'ramp', level: shade });
      }
    }
    grid.push(row);
  }
  return { grid, isLogo };
}

// ---------------------------------------------------------------------------
// Sample Data Fallback (strictly labeled "Sample data" when used)
// ---------------------------------------------------------------------------

function buildSampleData(username) {
  const rand = mulberry32(stringSeed(`${username}:sample-2026`));
  const weeks = [];
  const end = new Date('2026-12-20T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 370);
  // Align start to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const flat = [];
  let cursor = new Date(start);
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10);
    const dayOfWeek = cursor.getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const p = rand();
    let count = 0;
    if (p > (isWeekend ? 0.45 : 0.25)) {
      count = Math.floor(rand() * rand() * 14) + 1;
    }
    flat.push({ date: iso, contributionCount: count });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // Embed a realistic longest streak run (18 days)
  const streakStartIdx = Math.max(0, flat.length - 140);
  for (let i = 0; i < 18 && streakStartIdx + i < flat.length; i++) {
    flat[streakStartIdx + i].contributionCount = Math.max(2, Math.floor(rand() * 9) + 2);
  }
  // Embed a small current streak (5 days)
  for (let i = Math.max(0, flat.length - 5); i < flat.length; i++) {
    flat[i].contributionCount = Math.max(1, Math.floor(rand() * 6) + 1);
  }

  for (let i = 0; i < flat.length; i += 7) {
    weeks.push({ contributionDays: flat.slice(i, i + 7) });
  }

  let longestLen = 0, longestStart = null, longestEnd = null;
  let runLen = 0, runStart = null;
  for (const d of flat) {
    if (d.contributionCount > 0) {
      if (runLen === 0) runStart = d.date;
      runLen++;
      if (runLen >= longestLen) {
        longestLen = runLen;
        longestStart = runStart;
        longestEnd = d.date;
      }
    } else {
      runLen = 0;
      runStart = null;
    }
  }

  const totalContributions = flat.reduce((s, d) => s + d.contributionCount, 0);

  return {
    fetchedAt: null,
    isSample: true,
    username,
    followers: 6,
    stats: {
      commits: 642,
      pullRequests: 28,
      issues: 14,
      stars: 18,
      repos: 34,
    },
    languages: [
      { name: 'Java', color: '#E76F00', percent: 34 },
      { name: 'TypeScript', color: '#3178C6', percent: 26 },
      { name: 'Python', color: '#3776AB', percent: 18 },
      { name: 'JavaScript', color: '#F7DF1E', percent: 11 },
      { name: 'C++', color: '#00599C', percent: 7 },
      { name: 'Other', color: '#8B949E', percent: 4 },
    ],
    calendar: {
      totalContributions,
      weeks,
    },
    streaks: {
      current: {
        length: 5,
        start: flat[flat.length - 5]?.date ?? null,
        end: flat[flat.length - 1]?.date ?? null,
      },
      longest: {
        length: longestLen,
        start: longestStart,
        end: longestEnd,
      },
    },
  };
}

// Largest-remainder rounding so language squares sum to exactly 100
function allocateLanguageSquares(languages) {
  const top = languages.slice(0, 6);
  const restSum = languages.slice(6).reduce((s, l) => s + l.percent, 0);
  const items = top.map((l) => ({ ...l }));
  if (restSum > 0.01) {
    const existingOther = items.find((l) => l.name.toLowerCase() === 'other');
    if (existingOther) {
      existingOther.percent += restSum;
    } else {
      items.push({ name: 'Other', color: '#8B949E', percent: restSum });
    }
  }

  const total = items.reduce((s, l) => s + l.percent, 0) || 1;
  const scaled = items.map((l) => {
    const exact = (l.percent / total) * 100;
    return {
      ...l,
      pct: Math.floor(exact),
      rem: exact - Math.floor(exact),
    };
  });

  let remaining = 100 - scaled.reduce((s, l) => s + l.pct, 0);
  const byRem = [...scaled].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remaining; i++) {
    byRem[i % byRem.length].pct += 1;
  }

  return scaled.filter((l) => l.pct > 0);
}

// ---------------------------------------------------------------------------
// Shared SVG Frame & Card Header Helpers
// ---------------------------------------------------------------------------

function svgShell({ width, height, title, palette, fontCss, extraCss, body }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
    ${fontCss}
    .mono { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    .card-bg { fill: ${palette.card}; stroke: ${palette.border}; stroke-width: 1.5; }
    .title { font-weight: 700; font-size: 16px; fill: ${palette.text}; }
    .cmd { font-weight: 400; font-size: 13px; fill: ${palette.muted}; }
    .txt { font-weight: 400; font-size: 14px; fill: ${palette.text}; }
    .txt-bold { font-weight: 700; font-size: 14px; fill: ${palette.text}; }
    .muted { font-weight: 400; font-size: 12px; fill: ${palette.muted}; }
    .accent { fill: ${palette.accent}; }
    .accent-txt { fill: ${palette.accentText}; }
    .badge-bg { fill: ${palette.surface}; stroke: ${palette.border}; stroke-width: 1; }
    .badge-txt { font-size: 11px; fill: ${palette.muted}; font-weight: 500; }
    ${extraCss}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
      .anim-reset {
        opacity: 1 !important;
        transform: none !important;
      }
    }
  </style>
  <rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="12"/>
  ${body}
</svg>
`;
}

function sectionHeader(x, y, label, cmd, palette, sampleBadgeX = null) {
  const labelW = label.length * 10 + 16;
  let badge = '';
  if (sampleBadgeX !== null) {
    const bw = 96;
    badge = `
      <g>
        <rect class="badge-bg" x="${sampleBadgeX - bw}" y="${y - 16}" width="${bw}" height="22" rx="6"/>
        <text class="mono badge-txt" x="${sampleBadgeX - bw / 2}" y="${y - 1}" text-anchor="middle">Sample data</text>
      </g>
    `;
  }
  return `
    <rect x="${x}" y="${y - 11}" width="10" height="10" rx="2.5" fill="${palette.accent}"/>
    <text class="mono title" x="${x + 18}" y="${y}">${esc(label)}</text>
    <text class="mono cmd" x="${x + 18 + labelW}" y="${y}">${esc(cmd)}</text>
    ${badge}
  `;
}

function delayClasses(kfName, durationSec, buckets = 16, startSec = 0.08, spreadSec = 1.6) {
  let css = '';
  for (let i = 0; i < buckets; i++) {
    const delay = startSec + (i / Math.max(1, buckets - 1)) * spreadSec;
    css += `.d${i}{animation:${kfName} ${durationSec}s ease-out ${r(delay)}s infinite backwards;}`;
  }
  return css;
}

// ---------------------------------------------------------------------------
// Card 1: Header (1280 x 420)
// ---------------------------------------------------------------------------

async function renderHeaderCard(config, avatarData, palette, mode) {
  const W = 1280;
  const H = 420;
  const nameUpper = config.displayName.toUpperCase().slice(0, 8);
  const role = config.role;
  const location = config.location;

  const textForFont = `${nameUpper}${role}${location}`;
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  // Left: 40x40 rounded square grid
  const avSize = 336;
  const avX = 48;
  const avY = 42;
  const cell = avSize / 40; // 8.4
  const sq = 6.9;
  const off = (cell - sq) / 2;

  const avatarRects = [];
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const cellInfo = avatarData.grid[y][x];
      let fill = palette.squares[0];
      if (cellInfo.kind === 'accent') {
        fill = palette.accent;
      } else if (cellInfo.kind === 'logo') {
        fill = palette.logoFg;
      } else if (cellInfo.kind === 'logoSoft') {
        fill = palette.logoFgSoft;
      } else if (cellInfo.kind === 'ramp') {
        fill = palette.avatarRamp[cellInfo.level];
      }
      const rx = r(avX + x * cell + off);
      const ry = r(avY + y * cell + off);

      if (cellInfo.kind === 'bg') {
        avatarRects.push(`<rect x="${rx}" y="${ry}" width="${sq}" height="${sq}" rx="1.6" fill="${fill}"/>`);
      } else {
        const wave = Math.min(15, Math.floor(((x + y) / 78) * 16));
        const cls = cellInfo.kind === 'accent' ? `av-dot` : `av d${wave}`;
        avatarRects.push(
          `<rect class="${cls}" x="${rx}" y="${ry}" width="${sq}" height="${sq}" rx="1.6" fill="${fill}"/>`
        );
      }
    }
  }

  // Right: 5x7 pixel font name on contribution grid
  const letters = nameUpper.split('').map((ch) => PIXEL_FONT_5X7[ch] || PIXEL_FONT_5X7[' ']);
  const textCols = letters.length * 5 + Math.max(0, letters.length - 1);
  const padCols = 2;
  const cols = textCols + padCols * 2;
  const padRows = 1;
  const rows = 7 + padRows * 2;

  const gridAreaX = 432;
  const gridAreaW = 798;
  const gridAreaY = 58;
  const gridStep = Math.min(gridAreaW / cols, 226 / rows);
  const gSq = gridStep * 0.82;
  const gOff = (gridStep - gSq) / 2;
  const totalGridW = cols * gridStep;
  const startGX = gridAreaX + (gridAreaW - totalGridW) / 2;
  const totalGridH = rows * gridStep;
  const startGY = gridAreaY + (226 - totalGridH) / 2;

  const rand = mulberry32(stringSeed(`${config.username}:name-grid`));
  const nameRects = [];

  const litSet = new Set();
  let colCursor = padCols;
  for (const glyph of letters) {
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] === '1') {
          litSet.add(`${colCursor + gx},${gy + padRows}`);
        }
      }
    }
    colCursor += 6;
  }

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const rx = r(startGX + col * gridStep + gOff);
      const ry = r(startGY + row * gridStep + gOff);
      const isLit = litSet.has(`${col},${row}`);
      const noiseLvl = rand() > 0.72 ? (rand() > 0.55 ? 2 : 1) : 0;
      const noiseFill = palette.squares[noiseLvl];

      if (isLit) {
        const b = Math.min(15, Math.floor((col / Math.max(1, cols - 1)) * 16));
        nameRects.push(
          `<rect x="${rx}" y="${ry}" width="${r(gSq)}" height="${r(gSq)}" rx="4" fill="${noiseFill}"/>` +
            `<rect class="nm n${b}" x="${rx}" y="${ry}" width="${r(gSq)}" height="${r(gSq)}" rx="4" fill="${palette.accent}"/>`
        );
      } else {
        const nFill = noiseLvl > 0 ? (mode === 'dark' ? '#2B1D15' : '#EBDDD3') : palette.squares[0];
        nameRects.push(
          `<rect class="bg-sq" x="${rx}" y="${ry}" width="${r(gSq)}" height="${r(gSq)}" rx="4" fill="${nFill}"/>`
        );
      }
    }
  }

  let nameDelayCss = '';
  for (let i = 0; i < 16; i++) {
    const startPct = 6 + i * 1.1; // 6% -> 22.5%
    const peakPct = startPct + 4;
    const sweepStart = 32 + i * 1.2;
    const sweepPeak = sweepStart + 3.5;
    const sweepEnd = sweepPeak + 4;
    const kf = `nmPop${i}`;
    nameDelayCss += `
      @keyframes ${kf} {
        0%, ${r(startPct)}% { opacity: 0.14; transform: scale(0.76); }
        ${r(peakPct)}%, ${r(sweepStart)}% { opacity: 1; transform: scale(1); filter: brightness(1); }
        ${r(sweepPeak)}% { opacity: 1; transform: scale(1.05); filter: brightness(1.38); }
        ${r(sweepEnd)}%, 89% { opacity: 1; transform: scale(1); filter: brightness(1); }
        95%, 100% { opacity: 0.14; transform: scale(0.76); }
      }
      .n${i} { animation: ${kf} ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) infinite; transform-box: fill-box; transform-origin: center; }
    `;
  }

  const extraCss = `
    .av, .av-dot { transform-box: fill-box; transform-origin: center; }
    .role { font-weight: 700; font-size: 18px; fill: ${palette.text}; }
    .loc { font-weight: 400; font-size: 15px; fill: ${palette.muted}; }
    @keyframes avPop {
      0%, 2% { opacity: 0.15; transform: scale(0.45); }
      10%, 89% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0.15; transform: scale(0.45); }
    }
    @keyframes dotPulse {
      0%, 10% { opacity: 0.15; transform: scale(0.35); }
      18%, 32% { opacity: 1; transform: scale(1.06); }
      38%, 89% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0.15; transform: scale(0.35); }
    }
    @keyframes fadeMeta {
      0%, 18% { opacity: 0; transform: translateY(8px); }
      26%, 89% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(8px); }
    }
    @media (prefers-reduced-motion: no-preference) {
      ${Array.from({ length: 16 }, (_, i) => {
        const d = r(i * 0.07);
        return `.d${i} { animation: avPop ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) ${d}s infinite both; }`;
      }).join('\n')}
      .av-dot { animation: dotPulse ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) 0.5s infinite both; }
      ${nameDelayCss}
      .meta { animation: fadeMeta ${LOOP_SECONDS}s ease-out infinite; }
    }
  `;

  // Subtle decorative divider dot + subtle frame around avatar grid
  const body = `
    <g>
      <rect x="${avX - 10}" y="${avY - 10}" width="${avSize + 20}" height="${avSize + 20}" rx="12" fill="${palette.surface}" fill-opacity="0.45" stroke="${palette.border}" stroke-width="1"/>
      ${avatarRects.join('')}
    </g>
    <g>
      ${nameRects.join('')}
    </g>
    <g class="meta anim-reset">
      <text class="mono role" x="${r(startGX)}" y="330">${esc(role)}</text>
      <rect x="${r(startGX)}" y="352" width="10" height="10" rx="2.5" fill="${palette.accent}"/>
      <text class="mono loc" x="${r(startGX + 20)}" y="362">${esc(location)}</text>
    </g>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `${config.fullName} — ${config.role}`,
    palette,
    fontCss,
    extraCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 2: About (git log --graph) (1280 x height)
// ---------------------------------------------------------------------------

async function renderAboutCard(config, palette) {
  const W = 1280;
  const commits = config.about;
  const rowH = 44;
  const topY = 92;
  const H = topY + commits.length * rowH + 26;

  const textForFont =
    'about git log --graph (HEAD -> main) ' +
    commits.map((c) => `${shortHash(c.message)} ${c.message} ${c.date}`).join(' ');
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const branchX = 52;
  const lineStartY = topY - 4;
  const lineEndY = topY + (commits.length - 1) * rowH - 4;
  const lineLen = Math.max(1, lineEndY - lineStartY);

  const rowsSvg = commits
    .map((c, idx) => {
      const y = topY + idx * rowH;
      const hash = shortHash(c.message);
      const isHead = Boolean(c.head || idx === 0);
      const node = isHead
        ? `<circle cx="${branchX}" cy="${y - 4}" r="6" fill="${palette.card}" stroke="${palette.accent}" stroke-width="2.6"/>`
        : `<circle cx="${branchX}" cy="${y - 4}" r="4.8" fill="${palette.accent}"/>`;

      const headPrefix = isHead
        ? `<tspan fill="${palette.accentText}" font-weight="700">(HEAD -&gt; main)</tspan><tspan dx="8">${esc(c.message)}</tspan>`
        : esc(c.message);
      return `
        <g class="row r${idx} anim-reset">
          ${node}
          <text class="mono hash" x="${branchX + 26}" y="${y}">${esc(hash)}</text>
          <text class="mono msg" x="${branchX + 102}" y="${y}">${headPrefix}</text>
          <text class="mono muted" x="${W - 44}" y="${y}" text-anchor="end">${esc(c.date)}</text>
        </g>
      `;
    })
    .join('');

  const rowKfs = commits
    .map((_, idx) => {
      const startPct = 5 + idx * 4.2;
      const endPct = startPct + 5;
      return `
        @keyframes rowIn${idx} {
          0%, ${r(startPct)}% { opacity: 0; transform: translateX(-10px); }
          ${r(endPct)}%, 89% { opacity: 1; transform: translateX(0); }
          95%, 100% { opacity: 0; transform: translateX(-10px); }
        }
        .r${idx} { animation: rowIn${idx} ${LOOP_SECONDS}s ease-out infinite; }
      `;
    })
    .join('\n');

  const extraCss = `
    .hash { font-size: 13.5px; fill: ${palette.accentText}; font-weight: 700; }
    .msg { font-size: 14px; fill: ${palette.text}; }
    @keyframes drawLine {
      0%, 4% { stroke-dashoffset: ${lineLen}; }
      32%, 89% { stroke-dashoffset: 0; }
      95%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .branch-line { stroke-dasharray: ${lineLen}; animation: drawLine ${LOOP_SECONDS}s ease-out infinite; }
      ${rowKfs}
    }
  `;

  const body = `
    ${sectionHeader(38, 44, 'about', 'git log --graph', palette)}
    <line class="branch-line" x1="${branchX}" y1="${lineStartY}" x2="${branchX}" y2="${lineEndY}" stroke="${palette.accent}" stroke-width="2.5" stroke-linecap="round"/>
    ${rowsSvg}
  `;

  return svgShell({ width: W, height: H, title: 'About — git log', palette, fontCss, extraCss, body });
}

// ---------------------------------------------------------------------------
// Card 3: Stack (8 square tiles per row) (1280 x 344)
// ---------------------------------------------------------------------------

async function renderStackCard(config, palette, mode) {
  const W = 1280;
  const cols = 8;
  const tools = config.stack.slice(0, 16);
  const rows = Math.ceil(tools.length / cols);
  const padX = 38;
  const gap = 16;
  const tileW = (W - padX * 2 - gap * (cols - 1)) / cols;
  const tileH = 112;
  const topY = 74;
  const H = topY + rows * tileH + (rows - 1) * gap + 30;

  const textForFont = `stack ls ~/stack | wc -l ${tools.length} ` + tools.map((t) => t.name).join(' ');
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const tilesSvg = tools
    .map((tool, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = padX + col * (tileW + gap);
      const y = topY + row * (tileH + gap);
      const iconSize = 40;
      const ix = x + (tileW - iconSize) / 2;
      const iy = y + 20;

      return `
        <g class="tile t${i} anim-reset">
          <rect x="${r(x)}" y="${r(y)}" width="${r(tileW)}" height="${tileH}" rx="12" fill="${palette.surface}" stroke="${palette.border}" stroke-width="1"/>
          ${getIconSvg(tool.icon, palette, mode, iconSize, ix, iy)}
          <text class="mono tool-name" x="${r(x + tileW / 2)}" y="${r(y + tileH - 18)}" text-anchor="middle">${esc(tool.name)}</text>
        </g>
      `;
    })
    .join('');

  const kfs = tools
    .map((_, i) => {
      const s = 3 + i * 1.45;
      const m = s + 2.4;
      const e = s + 5;
      return `
        @keyframes tileFlip${i} {
          0%, ${r(s)}% { opacity: 0; transform: scaleX(0.08); }
          ${r(m)}% { opacity: 1; transform: scaleX(1.06); }
          ${r(e)}%, 89% { opacity: 1; transform: scaleX(1); }
          95%, 100% { opacity: 0; transform: scaleX(0.08); }
        }
        .t${i} { animation: tileFlip${i} ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) infinite; transform-box: fill-box; transform-origin: center; }
      `;
    })
    .join('\n');

  const extraCss = `
    .tool-name { font-size: 12px; font-weight: 500; fill: ${palette.text}; }
    @media (prefers-reduced-motion: no-preference) {
      ${kfs}
    }
  `;

  const body = `
    ${sectionHeader(38, 44, 'stack', `ls ~/stack | wc -l ${tools.length}`, palette)}
    ${tilesSvg}
  `;

  return svgShell({ width: W, height: H, title: 'Tech stack', palette, fontCss, extraCss, body });
}

// ---------------------------------------------------------------------------
// Card 4: Stats (half width 630 x 340, stacked towers with log scale)
// ---------------------------------------------------------------------------

async function renderStatsCard(data, palette) {
  const W = 630;
  const H = 340;
  const items = [
    { label: 'Commits', value: data.stats.commits },
    { label: 'PRs', value: data.stats.pullRequests },
    { label: 'Issues', value: data.stats.issues },
    { label: 'Stars', value: data.stats.stars },
    { label: 'Repos', value: data.stats.repos },
  ];

  const textForFont =
    'stats gh api /user Sample data ' + items.map((i) => `${i.label} ${formatNumber(i.value)}`).join(' ');
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const maxLog = Math.max(1, ...items.map((i) => Math.log10(Math.max(1, i.value) + 1)));
  const maxBlocks = 10;
  const baseY = 276;
  const blockW = 72;
  const blockH = 14;
  const blockGap = 4;
  const colGap = 32;
  const totalW = items.length * blockW + (items.length - 1) * colGap;
  const startX = (W - totalW) / 2;

  const towers = [];
  let kfCss = '';

  items.forEach((item, colIdx) => {
    const count =
      item.value === 0
        ? 0
        : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(item.value + 1) / maxLog) * maxBlocks)));
    const x = startX + colIdx * (blockW + colGap);

    for (let b = 0; b < maxBlocks; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      if (b < count) {
        const lvl = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
        const fill = palette.squares[lvl];
        const s = 4 + colIdx * 3 + b * 0.9;
        const e = s + 4;
        const k = `st_${colIdx}_${b}`;
        kfCss += `
          @keyframes ${k} {
            0%, ${r(s)}% { opacity: 0; transform: translateY(-28px); }
            ${r(e)}%, 89% { opacity: 1; transform: translateY(0); }
            95%, 100% { opacity: 0; transform: translateY(-10px); }
          }
          .${k} { animation: ${k} ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) infinite; }
        `;
        towers.push(`<rect class="${k} anim-reset" x="${r(x)}" y="${r(y)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${fill}"/>`);
      } else {
        towers.push(`<rect x="${r(x)}" y="${r(y)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${palette.squares[0]}" opacity="0.55"/>`);
      }
    }

    const numY = baseY - count * (blockH + blockGap) - 10;
    const ns = 10 + colIdx * 3 + count * 0.9;
    const nk = `sn_${colIdx}`;
    kfCss += `
      @keyframes ${nk} {
        0%, ${r(ns)}% { opacity: 0; transform: translateY(6px); }
        ${r(ns + 4)}%, 89% { opacity: 1; transform: translateY(0); }
        95%, 100% { opacity: 0; transform: translateY(6px); }
      }
      .${nk} { animation: ${nk} ${LOOP_SECONDS}s ease-out infinite; }
    `;
    towers.push(`
      <text class="mono val ${nk} anim-reset" x="${r(x + blockW / 2)}" y="${r(numY)}" text-anchor="middle">${esc(formatNumber(item.value))}</text>
      <text class="mono lbl" x="${r(x + blockW / 2)}" y="${baseY + 24}" text-anchor="middle">${esc(item.label)}</text>
    `);
  });

  const extraCss = `
    .val { font-size: 15px; font-weight: 700; fill: ${palette.text}; }
    .lbl { font-size: 12px; fill: ${palette.muted}; }
    @media (prefers-reduced-motion: no-preference) {
      ${kfCss}
    }
  `;

  const body = `
    ${sectionHeader(30, 42, 'stats', 'gh api /user', palette, data.isSample ? W - 26 : null)}
    <line x1="30" y1="${baseY}" x2="${W - 30}" y2="${baseY}" stroke="${palette.border}" stroke-width="1"/>
    ${towers.join('')}
  `;

  return svgShell({ width: W, height: H, title: 'GitHub stats', palette, fontCss, extraCss, body });
}

// ---------------------------------------------------------------------------
// Card 5: Languages (half width 630 x 340, 10x10 grid = 100 squares)
// ---------------------------------------------------------------------------

async function renderLanguagesCard(data, palette) {
  const W = 630;
  const H = 340;
  const alloc = allocateLanguageSquares(data.languages);

  const textForFont =
    'languages du -sh Sample data ' + alloc.map((l) => `${l.name} ${l.pct}%`).join(' ');
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const cells = [];
  for (const lang of alloc) {
    for (let i = 0; i < lang.pct; i++) {
      cells.push({ name: lang.name, color: lang.color });
    }
  }

  const gridX = 36;
  const gridY = 72;
  const sq = 19;
  const gap = 4.5;

  const rects = cells.slice(0, 100).map((cell, i) => {
    const col = i % 10;
    const row = Math.floor(i / 10);
    const x = r(gridX + col * (sq + gap));
    const y = r(gridY + row * (sq + gap));
    const bucket = Math.min(19, Math.floor(i / 5));
    return `<rect class="ls l${bucket} anim-reset" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.8" fill="${cell.color}"/>`;
  });

  const legX = 304;
  const legY = 92;
  const legRowH = 34;
  const legend = alloc
    .map((l, idx) => {
      const y = legY + idx * legRowH;
      return `
        <g class="lg g${idx} anim-reset">
          <rect x="${legX}" y="${y - 11}" width="13" height="13" rx="3" fill="${l.color}"/>
          <text class="mono lname" x="${legX + 24}" y="${y}">${esc(l.name)}</text>
          <text class="mono lpct" x="${W - 36}" y="${y}" text-anchor="end">${l.pct}%</text>
          <line x1="${legX}" y1="${y + 12}" x2="${W - 36}" y2="${y + 12}" stroke="${palette.border}" stroke-width="1" opacity="0.5"/>
        </g>
      `;
    })
    .join('');

  let kfCss = '';
  for (let i = 0; i < 20; i++) {
    const s = 3 + i * 1.15;
    const e = s + 3.2;
    kfCss += `
      @keyframes lgSq${i} {
        0%, ${r(s)}% { opacity: 0.1; transform: scale(0.5); }
        ${r(e)}%, 89% { opacity: 1; transform: scale(1); }
        95%, 100% { opacity: 0.1; transform: scale(0.5); }
      }
      .l${i} { animation: lgSq${i} ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) infinite; transform-box: fill-box; transform-origin: center; }
    `;
  }
  alloc.forEach((_, idx) => {
    const s = 6 + idx * 2.5;
    kfCss += `
      @keyframes lgRow${idx} {
        0%, ${r(s)}% { opacity: 0; transform: translateX(8px); }
        ${r(s + 5)}%, 89% { opacity: 1; transform: translateX(0); }
        95%, 100% { opacity: 0; transform: translateX(8px); }
      }
      .g${idx} { animation: lgRow${idx} ${LOOP_SECONDS}s ease-out infinite; }
    `;
  });

  const extraCss = `
    .lname { font-size: 13.5px; font-weight: 500; fill: ${palette.text}; }
    .lpct { font-size: 13.5px; font-weight: 700; fill: ${palette.text}; }
    @media (prefers-reduced-motion: no-preference) {
      ${kfCss}
    }
  `;

  const body = `
    ${sectionHeader(30, 42, 'languages', 'du -sh', palette, data.isSample ? W - 26 : null)}
    <g>${rects.join('')}</g>
    <g>${legend}</g>
  `;

  return svgShell({ width: W, height: H, title: 'Languages breakdown', palette, fontCss, extraCss, body });
}

// ---------------------------------------------------------------------------
// Card 6: Streak (full width 1280 x 284, year calendar + longest streak highlight)
// ---------------------------------------------------------------------------

function contributionLevel(count, maxCount) {
  if (count <= 0) return 0;
  const ratio = count / Math.max(1, maxCount);
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

async function renderStreakCard(data, palette) {
  const W = 1280;
  const H = 284;
  const weeks = data.calendar.weeks.slice(-53);
  const allDays = weeks.flatMap((w) => w.contributionDays);
  const maxCount = Math.max(1, ...allDays.map((d) => d.contributionCount));

  const totalStr = formatNumber(data.calendar.totalContributions);
  const curStr = `${data.streaks.current.length}d`;
  const longStr = `${data.streaks.longest.length}d`;
  const curRange =
    data.streaks.current.length > 0
      ? `${formatShortDate(data.streaks.current.start)} – ${formatShortDate(data.streaks.current.end)}`
      : 'No active streak';
  const longRange =
    data.streaks.longest.length > 0
      ? `${formatShortDate(data.streaks.longest.start)} – ${formatShortDate(data.streaks.longest.end)}`
      : '—';
  const firstDay = allDays[0]?.date ?? null;
  const lastDay = allDays[allDays.length - 1]?.date ?? null;
  const yearRange = `${formatShortDate(firstDay)} – ${formatFullDate(lastDay)}`;

  const textForFont = `streak cal --year Sample data Total contributions Current streak Longest streak ${totalStr} ${curStr} ${longStr} ${curRange} ${longRange} ${yearRange} Mon Wed Fri`;
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const gridX = 68;
  const gridY = 86;
  const sq = 13;
  const gap = 3;

  const lsStart = data.streaks.longest.start;
  const lsEnd = data.streaks.longest.end;

  const squares = [];
  const streakDays = [];
  weeks.forEach((week, wi) => {
    week.contributionDays.forEach((day, di) => {
      const x = r(gridX + wi * (sq + gap));
      const y = r(gridY + di * (sq + gap));
      const lvl = contributionLevel(day.contributionCount, maxCount);
      const fill = palette.squares[lvl];
      const inLongest = Boolean(lsStart && lsEnd && day.date >= lsStart && day.date <= lsEnd);
      const bucket = Math.min(15, Math.floor((wi / Math.max(1, weeks.length - 1)) * 16));

      squares.push(`<rect class="cd c${bucket} anim-reset" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${fill}"/>`);
      if (inLongest) {
        streakDays.push({ x, y, date: day.date });
      }
    });
  });

  streakDays.sort((a, b) => a.date.localeCompare(b.date));
  const highlightRects = streakDays.map((d, i) => {
    const cls = `sh h${Math.min(19, i)}`;
    return `<rect class="${cls} anim-reset" x="${d.x}" y="${d.y}" width="${sq}" height="${sq}" rx="2.8" fill="${palette.accent}" stroke="${palette.text}" stroke-width="1.2"/>`;
  });

  let kfCss = '';
  for (let i = 0; i < 16; i++) {
    const s = 3 + i * 0.9;
    kfCss += `
      @keyframes calIn${i} {
        0%, ${r(s)}% { opacity: 0.12; transform: scale(0.6); }
        ${r(s + 4)}%, 89% { opacity: 1; transform: scale(1); }
        95%, 100% { opacity: 0.12; transform: scale(0.6); }
      }
      .c${i} { animation: calIn${i} ${LOOP_SECONDS}s ease-out infinite; transform-box: fill-box; transform-origin: center; }
    `;
  }
  const maxHL = Math.min(20, Math.max(1, streakDays.length));
  for (let i = 0; i < maxHL; i++) {
    const s = 26 + i * 1.15;
    kfCss += `
      @keyframes hlDay${i} {
        0%, ${r(s)}% { opacity: 0; transform: scale(0.5); }
        ${r(s + 2.5)}%, 89% { opacity: 1; transform: scale(1.06); }
        95%, 100% { opacity: 0; transform: scale(0.5); }
      }
      .h${i} { animation: hlDay${i} ${LOOP_SECONDS}s cubic-bezier(0.22,1,0.36,1) infinite; transform-box: fill-box; transform-origin: center; }
    `;
  }

  const statsX = 964;
  const sideStats = [
    { label: 'Total contributions', value: totalStr, sub: yearRange, y: 98 },
    { label: 'Current streak', value: curStr, sub: curRange, y: 168 },
    { label: 'Longest streak', value: longStr, sub: longRange, y: 238, accent: true },
  ];

  const statsSvg = sideStats
    .map(
      (s, i) => `
      <g>
        ${i > 0 ? `<line x1="${statsX}" y1="${s.y - 34}" x2="${W - 38}" y2="${s.y - 34}" stroke="${palette.border}" stroke-width="1"/>` : ''}
        <text class="mono stat-lbl" x="${statsX}" y="${s.y - 12}">${esc(s.label)}</text>
        <text class="mono stat-sub" x="${statsX}" y="${s.y + 8}">${esc(s.sub)}</text>
        <text class="mono ${s.accent ? 'stat-val-accent' : 'stat-val'}" x="${W - 38}" y="${s.y + 4}" text-anchor="end">${esc(s.value)}</text>
      </g>
    `
    )
    .join('');

  const extraCss = `
    .day-lbl { font-size: 10px; fill: ${palette.muted}; }
    .stat-lbl { font-size: 13px; font-weight: 700; fill: ${palette.text}; }
    .stat-sub { font-size: 11px; fill: ${palette.muted}; }
    .stat-val { font-size: 24px; font-weight: 700; fill: ${palette.text}; }
    .stat-val-accent { font-size: 24px; font-weight: 700; fill: ${palette.accentText}; }
    @media (prefers-reduced-motion: no-preference) {
      ${kfCss}
    }
  `;

  const body = `
    ${sectionHeader(38, 44, 'streak', 'cal --year', palette, data.isSample ? W - 36 : null)}
    <text class="mono day-lbl" x="38" y="${r(gridY + 1 * (sq + gap) + 10)}">Mon</text>
    <text class="mono day-lbl" x="38" y="${r(gridY + 3 * (sq + gap) + 10)}">Wed</text>
    <text class="mono day-lbl" x="38" y="${r(gridY + 5 * (sq + gap) + 10)}">Fri</text>
    <g>${squares.join('')}</g>
    <g>${highlightRects.join('')}</g>
    <line x1="934" y1="74" x2="934" y2="${H - 30}" stroke="${palette.border}" stroke-width="1"/>
    ${statsSvg}
    <text class="mono muted" x="${gridX}" y="${r(gridY + 7 * (sq + gap) + 22)}">Less</text>
    ${palette.squares
      .map(
        (c, i) => `<rect x="${gridX + 38 + i * 16}" y="${r(gridY + 7 * (sq + gap) + 11)}" width="12" height="12" rx="2.5" fill="${c}"/>`
      )
      .join('')}
    <text class="mono muted" x="${gridX + 124}" y="${r(gridY + 7 * (sq + gap) + 22)}">More</text>
    <rect x="${gridX + 190}" y="${r(gridY + 7 * (sq + gap) + 11)}" width="12" height="12" rx="2.5" fill="${palette.accent}" stroke="${palette.text}" stroke-width="1.2"/>
    <text class="mono muted" x="${gridX + 208}" y="${r(gridY + 7 * (sq + gap) + 22)}">Longest streak</text>
  `;

  return svgShell({ width: W, height: H, title: 'Contribution streak', palette, fontCss, extraCss, body });
}

// ---------------------------------------------------------------------------
// Card 7: Projects heading + 4 half-width Project cards
// ---------------------------------------------------------------------------

async function renderProjectsHeading(config, palette) {
  const W = 1280;
  const H = 68;
  const count = config.projects.length;
  const textForFont = `projects ls ~/featured (${count})`;
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const squares = Array.from({ length: 6 }, (_, i) => {
    const x = W - 38 - (6 - i) * 14;
    return `<rect class="ph p${i} anim-reset" x="${x}" y="29" width="10" height="10" rx="2.5" fill="${palette.squares[Math.min(4, Math.max(1, i - 1))]}"/>`;
  }).join('');

  const extraCss = `
    @keyframes phSq {
      0%, 4% { opacity: 0.2; transform: scale(0.5); }
      18%, 89% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0.2; transform: scale(0.5); }
    }
    @media (prefers-reduced-motion: no-preference) {
      ${Array.from({ length: 6 }, (_, i) => `.p${i}{animation:phSq ${LOOP_SECONDS}s ease-out ${r(i * 0.12)}s infinite;transform-box:fill-box;transform-origin:center;}`).join('')}
    }
  `;

  const body = `
    ${sectionHeader(38, 40, 'projects', `ls ~/featured (${count})`, palette)}
    ${squares}
  `;

  return svgShell({ width: W, height: H, title: 'Featured projects', palette, fontCss, extraCss, body });
}

async function renderProjectCard(project, index, palette) {
  const W = 630;
  const H = 196;
  const lines = wrapText(project.description, 52, 2);
  const textForFont = `${project.name} ${lines.join(' ')} ${project.language} ${project.tags.join(' ')} ↗`;
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  let tagX = 180;
  const tagsSvg = project.tags
    .slice(0, 3)
    .map((tag) => {
      const tw = tag.length * 7.6 + 22;
      const svg = `
        <rect x="${r(tagX)}" y="142" width="${r(tw)}" height="24" rx="6" fill="${palette.surface}" stroke="${palette.border}" stroke-width="1"/>
        <text class="mono tag" x="${r(tagX + tw / 2)}" y="158" text-anchor="middle">${esc(tag)}</text>
      `;
      tagX += tw + 8;
      return svg;
    })
    .join('');

  const accentSquares = Array.from({ length: 4 }, (_, i) => {
    return `<rect class="ps ps${i} anim-reset" x="${30 + i * 14}" y="26" width="10" height="10" rx="2.5" fill="${palette.squares[Math.min(4, i + 1)]}"/>`;
  }).join('');

  const startPct = 4 + index * 4;
  const extraCss = `
    .pname { font-size: 18px; font-weight: 700; fill: ${palette.text}; }
    .pdesc { font-size: 13.5px; fill: ${palette.muted}; }
    .plang { font-size: 12.5px; font-weight: 700; fill: ${palette.text}; }
    .tag { font-size: 11px; fill: ${palette.muted}; font-weight: 500; }
    .arrow { font-size: 18px; fill: ${palette.accentText}; font-weight: 700; }
    @keyframes prIn {
      0%, ${r(startPct)}% { opacity: 0; transform: translateY(8px); }
      ${r(startPct + 6)}%, 89% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(8px); }
    }
    @keyframes psPop {
      0%, ${r(startPct)}% { opacity: 0.15; transform: scale(0.4); }
      ${r(startPct + 5)}%, 89% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0.15; transform: scale(0.4); }
    }
    @media (prefers-reduced-motion: no-preference) {
      .pr-body { animation: prIn ${LOOP_SECONDS}s ease-out infinite; }
      ${Array.from({ length: 4 }, (_, i) => `.ps${i}{animation:psPop ${LOOP_SECONDS}s ease-out ${r(i * 0.08)}s infinite;transform-box:fill-box;transform-origin:center;}`).join('')}
    }
  `;

  const body = `
    <g>${accentSquares}</g>
    <text class="mono arrow" x="${W - 30}" y="38" text-anchor="end">↗</text>
    <g class="pr-body anim-reset">
      <text class="mono pname" x="30" y="72">${esc(project.name)}</text>
      ${lines.map((line, i) => `<text class="mono pdesc" x="30" y="${100 + i * 21}">${esc(line)}</text>`).join('')}
      <line x1="30" y1="132" x2="${W - 30}" y2="132" stroke="${palette.border}" stroke-width="1" opacity="0.65"/>
      <circle cx="37" cy="154" r="5.5" fill="${project.languageColor || palette.accent}"/>
      <text class="mono plang" x="50" y="158">${esc(project.language)}</text>
      ${tagsSvg}
    </g>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `${project.name} — ${project.description}`,
    palette,
    fontCss,
    extraCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 8: Links (4 small button cards 305 x 88)
// ---------------------------------------------------------------------------

async function renderLinkCard(link, index, palette, mode) {
  const W = 305;
  const H = 88;
  const textForFont = `${link.label} ${link.handle} ↗`;
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const startPct = 4 + index * 3.5;
  const extraCss = `
    .lbl { font-size: 16px; font-weight: 700; fill: ${palette.text}; }
    .hdl { font-size: 11.5px; fill: ${palette.muted}; }
    .arr { font-size: 15px; fill: ${palette.accentText}; font-weight: 700; }
    @keyframes lkIn {
      0%, ${r(startPct)}% { opacity: 0; transform: translateY(6px); }
      ${r(startPct + 6)}%, 89% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(6px); }
    }
    @keyframes lkBar {
      0%, ${r(startPct)}% { opacity: 0.2; transform: scaleX(0); }
      ${r(startPct + 7)}%, 89% { opacity: 1; transform: scaleX(1); }
      95%, 100% { opacity: 0.2; transform: scaleX(0); }
    }
    @media (prefers-reduced-motion: no-preference) {
      .lk-body { animation: lkIn ${LOOP_SECONDS}s ease-out infinite; }
      .lk-bar { animation: lkBar ${LOOP_SECONDS}s ease-out infinite; transform-box: fill-box; transform-origin: left center; }
    }
  `;

  const body = `
    <rect class="lk-bar anim-reset" x="16" y="1" width="${W - 32}" height="3" rx="1.5" fill="${palette.accent}"/>
    <g class="lk-body anim-reset">
      <rect x="20" y="20" width="48" height="48" rx="10" fill="${palette.surface}" stroke="${palette.border}" stroke-width="1"/>
      ${getIconSvg(link.icon, palette, mode, 26, 31, 31)}
      <text class="mono lbl" x="82" y="42">${esc(link.label)}</text>
      <text class="mono hdl" x="82" y="61">${esc(link.handle)}</text>
      <text class="mono arr" x="${W - 22}" y="42" text-anchor="end">↗</text>
    </g>
  `;

  return svgShell({
    width: W,
    height: H,
    title: `${link.label} — ${link.handle}`,
    palette,
    fontCss,
    extraCss,
    body,
  });
}

// ---------------------------------------------------------------------------
// Card 9: Footer (git push origin main + square progress bar)
// ---------------------------------------------------------------------------

async function renderFooterCard(palette) {
  const W = 1280;
  const H = 104;
  const textForFont = '$ git push origin main Everything up-to-date 100%';
  const fontCss = await getSubsetFontCss(textForFont, [400, 700]);

  const bars = 46;
  const barX = 38;
  const barY = 58;
  const sq = 16;
  const gap = 5;

  const rects = Array.from({ length: bars }, (_, i) => {
    const x = barX + i * (sq + gap);
    const lvl = i > bars - 6 ? 4 : i > bars - 16 ? 3 : 2;
    return (
      `<rect x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="3.2" fill="${palette.squares[0]}"/>` +
      `<rect class="fp f${i} anim-reset" x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="3.2" fill="${palette.squares[lvl]}"/>`
    );
  }).join('');

  const kfs = Array.from({ length: bars }, (_, i) => {
    const s = 4 + (i / bars) * 28;
    return `
      @keyframes fp_${i} {
        0%, ${r(s)}% { opacity: 0; transform: scale(0.4); }
        ${r(s + 2)}%, 89% { opacity: 1; transform: scale(1); }
        95%, 100% { opacity: 0; transform: scale(0.4); }
      }
      .f${i} { animation: fp_${i} ${LOOP_SECONDS}s ease-out infinite; transform-box: fill-box; transform-origin: center; }
    `;
  }).join('\n');

  const extraCss = `
    .prompt { font-size: 14px; font-weight: 700; fill: ${palette.accentText}; }
    .cmd-main { font-size: 14px; font-weight: 700; fill: ${palette.text}; }
    .done { font-size: 14px; font-weight: 700; fill: ${palette.accentText}; }
    @keyframes donePop {
      0%, 34% { opacity: 0; transform: translateX(8px); }
      40%, 89% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; transform: translateX(8px); }
    }
    @media (prefers-reduced-motion: no-preference) {
      ${kfs}
      .done-msg { animation: donePop ${LOOP_SECONDS}s ease-out infinite; }
    }
  `;

  const body = `
    <text class="mono prompt" x="38" y="38">$</text>
    <text class="mono cmd-main" x="56" y="38">git push origin main</text>
    <g>${rects}</g>
    <g class="done-msg anim-reset">
      <rect x="${W - 238}" y="59" width="12" height="12" rx="3" fill="${palette.accent}"/>
      <text class="mono done" x="${W - 38}" y="71" text-anchor="end">Everything up-to-date</text>
    </g>
  `;

  return svgShell({ width: W, height: H, title: 'git push origin main — Everything up-to-date', palette, fontCss, extraCss, body });
}

// ---------------------------------------------------------------------------
// README.md Generator (<picture> with prefers-color-scheme)
// ---------------------------------------------------------------------------

function pictureTag(baseName, alt, width) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${baseName}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards/${baseName}-light.svg"><img alt="${esc(alt)}" src="profile/cards/${baseName}-dark.svg" width="${width}"></picture>`;
}

function generateReadme(config) {
  const projectPair1 = config.projects.slice(0, 2);
  const projectPair2 = config.projects.slice(2, 4);

  const lines = [
    pictureTag('header', `${config.fullName} — ${config.role}`, '100%'),
    '',
    pictureTag('about', `About ${config.fullName} formatted as git log`, '100%'),
    '',
    pictureTag('stack', `Tech stack: ${config.stack.map((s) => s.name).join(', ')}`, '100%'),
    '',
    `<p align="center">${pictureTag('stats', 'GitHub stats', '49%')} ${pictureTag('languages', 'Language breakdown', '49%')}</p>`,
    '',
    pictureTag('streak', 'Contribution graph and streaks', '100%'),
    '',
    pictureTag('projects-heading', 'Featured projects', '100%'),
    '',
    `<p align="center">${projectPair1
      .map((p, i) => `<a href="${p.url}">${pictureTag(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%')}</a>`)
      .join(' ')}</p>`,
    `<p align="center">${projectPair2
      .map((p, i) => `<a href="${p.url}">${pictureTag(`project-${i + 3}`, `${p.name}: ${p.description}`, '49%')}</a>`)
      .join(' ')}</p>`,
    '',
    `<p align="center">${config.links
      .map((l, i) => `<a href="${l.url}">${pictureTag(`link-${i + 1}`, `${l.label}: ${l.handle}`, '23%')}</a>`)
      .join(' ')}</p>`,
    '',
    pictureTag('footer', 'git push origin main — Everything up-to-date', '100%'),
    '',
  ];

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function loadData(username) {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSample: false };
  } catch {
    console.log('No profile/data/github.json found — rendering Stats, Languages, and Streak with Sample data.');
    return buildSampleData(username);
  }
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = await loadData(config.username);
  const avatarData = await buildAvatarGrid(path.join(ROOT, config.avatar));

  console.log(`Avatar mode detected: ${avatarData.isLogo ? 'crisp logo (dual-tone NK + safety orange dot)' : 'portrait (7-shade ramp)'}`);

  await fs.mkdir(CARDS_DIR, { recursive: true });

  const outputs = [];
  for (const mode of ['light', 'dark']) {
    const palette = config.theme[mode];

    outputs.push([`header-${mode}.svg`, await renderHeaderCard(config, avatarData, palette, mode)]);
    outputs.push([`about-${mode}.svg`, await renderAboutCard(config, palette)]);
    outputs.push([`stack-${mode}.svg`, await renderStackCard(config, palette, mode)]);
    outputs.push([`stats-${mode}.svg`, await renderStatsCard(data, palette)]);
    outputs.push([`languages-${mode}.svg`, await renderLanguagesCard(data, palette)]);
    outputs.push([`streak-${mode}.svg`, await renderStreakCard(data, palette)]);
    outputs.push([`projects-heading-${mode}.svg`, await renderProjectsHeading(config, palette)]);

    for (let i = 0; i < config.projects.length; i++) {
      outputs.push([`project-${i + 1}-${mode}.svg`, await renderProjectCard(config.projects[i], i, palette)]);
    }
    for (let i = 0; i < config.links.length; i++) {
      outputs.push([`link-${i + 1}-${mode}.svg`, await renderLinkCard(config.links[i], i, palette, mode)]);
    }

    outputs.push([`footer-${mode}.svg`, await renderFooterCard(palette)]);
  }

  for (const [filename, content] of outputs) {
    await fs.writeFile(path.join(CARDS_DIR, filename), content, 'utf8');
  }

  await fs.writeFile(README_PATH, generateReadme(config), 'utf8');
  console.log(`Rendered ${outputs.length} SVG cards to profile/cards/ and updated README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
