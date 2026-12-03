// Obróbka zdjęć: zmniejszanie, usuwanie tła (lokalnie, w przeglądarce) i wykrywanie kolorów.
import { rgbToHex, rgbToLab, nearestNamed, deltaE } from './colors.js';

const MAX_SIDE = 900;
const BG_REMOVAL_URL = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';

export async function fileToCanvas(file, max = MAX_SIDE) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

export function canvasToBlob(canvas, type = 'image/webp', quality = 0.9) {
  return new Promise((res) => canvas.toBlob((b) => res(b), type, quality));
}

export async function blobToCanvas(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

let bgLib;
// Jakość wycinania: 'fast' = mały, skompresowany model (ok. 44 MB),
// 'good' = ten sam model w pełnej precyzji fp16 (ok. 88 MB),
// 'best' = pełny model fp32 (ok. 176 MB, najwolniejszy).
export const BG_MODELS = {
  fast: { model: 'isnet_quint8', label: 'Szybko', size: '44 MB' },
  good: { model: 'isnet_fp16', label: 'Dokładnie', size: '88 MB' },
  best: { model: 'isnet', label: 'Najdokładniej', size: '176 MB' },
};

export async function removeBackground(canvas, onProgress, quality = 'good') {
  if (!bgLib) bgLib = await import(BG_REMOVAL_URL);
  const input = await canvasToBlob(canvas, 'image/png');
  const out = await bgLib.removeBackground(input, {
    model: (BG_MODELS[quality] || BG_MODELS.good).model,
    output: { format: 'image/png' },
    progress: (key, current, total) => {
      if (onProgress && total) onProgress(key.startsWith('fetch') ? 'Pobieram model (tylko za pierwszym razem)…' : 'Usuwam tło…', current / total);
    },
  });
  return trimTransparent(cleanAlpha(await blobToCanvas(out)));
}

// Sprząta maskę: zeruje prawie przezroczyste piksele i usuwa małe „wysepki”
// tła, które model czasem zostawia, nie ruszając miękkich krawędzi ubrania.
function cleanAlpha(canvas, floor = 24, minShare = 0.02) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  for (let i = 0; i < n; i++) if (d[i * 4 + 3] < floor) d[i * 4 + 3] = 0;
  // spójne obszary (4-sąsiedztwo) widocznych pikseli
  const label = new Int32Array(n);
  const areas = [0];
  const stack = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (label[start] || !d[start * 4 + 3]) continue;
    const id = areas.length;
    let top = 0, area = 0;
    stack[top++] = start; label[start] = id;
    while (top) {
      const p = stack[--top]; area++;
      const x = p % w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const q of nb) {
        if (q < 0 || q >= n || label[q] || !d[q * 4 + 3]) continue;
        label[q] = id; stack[top++] = q;
      }
    }
    areas.push(area);
  }
  const biggest = areas.reduce((m, a) => (a > m ? a : m), 0);
  const keep = areas.map((a) => a >= biggest * minShare);
  for (let i = 0; i < n; i++) if (label[i] && !keep[label[i]]) d[i * 4 + 3] = 0;
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Przycina przezroczyste brzegi i dodaje mały margines.
export function trimTransparent(canvas, pad = 12) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return canvas;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const c = document.createElement('canvas');
  c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
  c.getContext('2d').drawImage(canvas, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

export function hasTransparency(canvas) {
  const ctx = canvas.getContext('2d');
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let transparent = 0;
  for (let i = 3; i < d.length; i += 4 * 16) if (d[i] < 128) transparent++;
  return transparent > d.length / (4 * 16) * 0.05;
}

// Kolory dominujące metodą k-średnich na pikselach przedmiotu.
export function dominantColors(canvas, k = 4) {
  const small = document.createElement('canvas');
  const scale = Math.min(1, 120 / Math.max(canvas.width, canvas.height));
  small.width = Math.max(1, Math.round(canvas.width * scale));
  small.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = small.getContext('2d');
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);
  const transparent = hasTransparency(canvas);
  const px = [];
  const W = small.width, H = small.height;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (data[i + 3] < 200) continue;
      // Bez usuniętego tła bierzemy środek kadru, gdzie zwykle jest ubranie.
      if (!transparent && (x < W * 0.22 || x > W * 0.78 || y < H * 0.18 || y > H * 0.82)) continue;
      const rgb = [data[i], data[i + 1], data[i + 2]];
      px.push({ rgb, lab: rgbToLab(rgb) });
    }
  }
  if (!px.length) return [];
  // inicjalizacja k-means++ (deterministyczna: kolejne najdalsze punkty)
  const centers = [px[Math.floor(px.length / 2)].lab.slice()];
  while (centers.length < k) {
    let best = null, bestD = -1;
    for (let i = 0; i < px.length; i += 3) {
      const d = Math.min(...centers.map((c) => dist(c, px[i].lab)));
      if (d > bestD) { bestD = d; best = px[i]; }
    }
    centers.push(best.lab.slice());
  }
  let assign = new Array(px.length).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    for (let i = 0; i < px.length; i++) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) { const d = dist(centers[c], px[i].lab); if (d < bd) { bd = d; bi = c; } }
      assign[i] = bi;
    }
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < px.length; i++) { const s = sums[assign[i]]; s[0] += px[i].lab[0]; s[1] += px[i].lab[1]; s[2] += px[i].lab[2]; s[3]++; }
    sums.forEach((s, c) => { if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const clusters = centers.map(() => ({ n: 0, rgb: [0, 0, 0] }));
  for (let i = 0; i < px.length; i++) {
    const cl = clusters[assign[i]]; cl.n++;
    cl.rgb[0] += px[i].rgb[0]; cl.rgb[1] += px[i].rgb[1]; cl.rgb[2] += px[i].rgb[2];
  }
  let result = clusters.filter((c) => c.n).map((c) => ({ share: c.n / px.length, hex: rgbToHex(c.rgb.map((v) => v / c.n)) }));
  result.sort((a, b) => b.share - a.share);
  // scalanie podobnych i odrzucanie drobnych
  const merged = [];
  for (const c of result) {
    const same = merged.find((m) => deltaE(m.hex, c.hex) < 14);
    if (same) same.share += c.share; else merged.push(c);
  }
  return merged.filter((c) => c.share >= 0.12).slice(0, 3).map((c) => ({ hex: c.hex, name: nearestNamed(c.hex).name, share: c.share }));
}

function dist(a, b) { return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; }

// JPEG na białym tle (dla AI) jako base64 bez prefiksu.
export async function canvasToJpegBase64(canvas, max = 768) {
  const scale = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * scale); c.height = Math.round(canvas.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export function blobToDataUrl(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}

export async function dataUrlToBlob(url) { return (await fetch(url)).blob(); }
