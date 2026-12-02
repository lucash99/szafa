// Kolory: konwersje, nazwy, harmonia i 12 typów kolorystycznych.

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function rgbToLab([r, g, b]) {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const labCache = new Map();
function lab(hex) {
  let v = labCache.get(hex);
  if (!v) { v = rgbToLab(hexToRgb(hex)); labCache.set(hex, v); }
  return v;
}

export function deltaE(hexA, hexB) {
  const a = lab(hexA), b = lab(hexB);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// Nazwy kolorów używane w szafie. `neutral` = kolor-baza, pasujący do wszystkiego.
export const NAMED_COLORS = [
  { name: 'czarny', hex: '#141414', neutral: true },
  { name: 'grafitowy', hex: '#3a3b3e', neutral: true },
  { name: 'szary', hex: '#8a8a8a', neutral: true },
  { name: 'jasnoszary', hex: '#c9c9c9', neutral: true },
  { name: 'biały', hex: '#f7f7f5', neutral: true },
  { name: 'kremowy', hex: '#f1e7d3', neutral: true },
  { name: 'ecru', hex: '#e4d8bf', neutral: true },
  { name: 'beżowy', hex: '#d6bf9c', neutral: true },
  { name: 'camel', hex: '#c09566', neutral: true },
  { name: 'brązowy', hex: '#6e4529', neutral: true },
  { name: 'czekoladowy', hex: '#3d2618', neutral: true },
  { name: 'granatowy', hex: '#1f2a44', neutral: true },
  { name: 'denim', hex: '#4a6788', neutral: true },
  { name: 'khaki', hex: '#8c8758', neutral: true },
  { name: 'oliwkowy', hex: '#5f6332', neutral: false },
  { name: 'niebieski', hex: '#2f6fd0', neutral: false },
  { name: 'błękitny', hex: '#93bce6', neutral: false },
  { name: 'turkusowy', hex: '#27aeb0', neutral: false },
  { name: 'morski', hex: '#1d6a70', neutral: false },
  { name: 'zielony', hex: '#2f8a55', neutral: false },
  { name: 'butelkowa zieleń', hex: '#11492f', neutral: false },
  { name: 'miętowy', hex: '#a9dbc4', neutral: false },
  { name: 'szałwiowy', hex: '#9caf92', neutral: false },
  { name: 'żółty', hex: '#f1c84b', neutral: false },
  { name: 'musztardowy', hex: '#c6971c', neutral: false },
  { name: 'pomarańczowy', hex: '#ec7a2c', neutral: false },
  { name: 'rdzawy', hex: '#a5481f', neutral: false },
  { name: 'terakota', hex: '#c0603f', neutral: false },
  { name: 'koralowy', hex: '#ef7d6b', neutral: false },
  { name: 'czerwony', hex: '#c42a2a', neutral: false },
  { name: 'bordowy', hex: '#6b1b2b', neutral: false },
  { name: 'różowy', hex: '#f2a5c0', neutral: false },
  { name: 'pudrowy róż', hex: '#e6c3c1', neutral: false },
  { name: 'fuksja', hex: '#c21a5e', neutral: false },
  { name: 'fioletowy', hex: '#6a3d9a', neutral: false },
  { name: 'lawendowy', hex: '#b8a6d8', neutral: false },
  { name: 'śliwkowy', hex: '#5a2a48', neutral: false },
  { name: 'złoty', hex: '#c8a33b', neutral: false },
  { name: 'srebrny', hex: '#b9b9be', neutral: true },
];

const NAMED_BY_NAME = new Map(NAMED_COLORS.map((c) => [c.name, c]));
export const colorByName = (name) => NAMED_BY_NAME.get(name);

export function nearestNamed(hex) {
  let best = NAMED_COLORS[0], bestD = Infinity;
  for (const c of NAMED_COLORS) {
    const d = deltaE(hex, c.hex);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

export function isNeutral(color) {
  if (!color) return true;
  const named = colorByName(color.name);
  if (named) return named.neutral;
  const [, s] = rgbToHsl(hexToRgb(color.hex));
  return s < 0.15;
}

// Ocena harmonii zestawu: neutralna baza + maks. 2 kolory akcentowe w zgodnej relacji.
export function harmony(colors) {
  const accents = [];
  for (const c of colors) {
    if (!c || isNeutral(c)) continue;
    const [h, s, l] = rgbToHsl(hexToRgb(c.hex));
    if (!accents.some((a) => Math.abs(a.h - h) < 12 && Math.abs(a.l - l) < 0.2)) accents.push({ h, s, l, name: c.name });
  }
  if (accents.length === 0) return { score: 0.8, kind: 'neutral' };
  if (accents.length === 1) return { score: 1, kind: 'accent', names: [accents[0].name] };
  if (accents.length === 2) {
    let d = Math.abs(accents[0].h - accents[1].h);
    if (d > 180) d = 360 - d;
    const names = accents.map((a) => a.name);
    if (d < 40) return { score: 0.8, kind: 'analogous', names };
    if (d > 150) return { score: 0.6, kind: 'complementary', names };
    if (d > 105 && d < 135) return { score: 0.2, kind: 'triad', names };
    return { score: -0.5, kind: 'clash', names };
  }
  return { score: -1, kind: 'busy', names: accents.map((a) => a.name) };
}

// ---------------- 12 typów kolorystycznych ----------------
export const SEASONS = {
  lightSpring: {
    name: 'Jasna Wiosna', group: 'Wiosna',
    desc: 'Ciepła, jasna i delikatna uroda. Najlepiej wyglądasz w jasnych, ciepłych i świeżych kolorach: brzoskwini, mięcie, maśle, jasnym koralu.',
    palette: ['#f7e7a1', '#ffd1a6', '#f8a98b', '#ffb7c5', '#9ed9c4', '#8fc8e8', '#b8d98b', '#f3d49b', '#e8d5b5', '#a7c7e7', '#f6c7a1', '#d4b483'],
    avoid: ['#141414', '#4b0f2e', '#1c2340', '#6e6e72', '#c2185b'],
  },
  warmSpring: {
    name: 'Ciepła Wiosna', group: 'Wiosna',
    desc: 'Złocisty, ciepły typ. Służą Ci soczyste, ciepłe barwy: złoty żółty, pomarańcz, koral, ciepła zieleń i turkus.',
    palette: ['#f2b134', '#f28c38', '#ff7f50', '#e8603c', '#c9a227', '#9acd32', '#3cb371', '#2aa198', '#d2a679', '#8b5a2b', '#fff1d6', '#5b8dd6'],
    avoid: ['#141414', '#708090', '#e6e6fa', '#6b1b2b', '#c0c0c0'],
  },
  brightSpring: {
    name: 'Czysta Wiosna', group: 'Wiosna',
    desc: 'Wyraźna, kontrastowa i ciepła uroda. Najlepiej wyglądasz w czystych, nasyconych barwach bez przygaszenia.',
    palette: ['#ff5a36', '#ff9f1c', '#ffd23f', '#00a86b', '#00bfb3', '#1e90ff', '#ff4f9a', '#7b4fd6', '#fffff0', '#2c3e50', '#c68e17', '#f4f1e8'],
    avoid: ['#c8b8a6', '#a3a380', '#b5a6a8', '#6e6e6e', '#8c8758'],
  },
  lightSummer: {
    name: 'Jasne Lato', group: 'Lato',
    desc: 'Chłodna, jasna i miękka uroda. Służą Ci pastele: pudrowy błękit, lawenda, chłodny róż, jasna szałwia.',
    palette: ['#b7c9e2', '#a8d5e2', '#c9b6e4', '#f4c2c2', '#e6a8b8', '#b5d6b2', '#9db4c0', '#d8d8d8', '#f5f5f0', '#8e9aaf', '#c3a6c8', '#7fa7c9'],
    avoid: ['#141414', '#f28c38', '#8b4513', '#ffd700', '#556b2f'],
  },
  coolSummer: {
    name: 'Chłodne Lato', group: 'Lato',
    desc: 'Wyraźnie chłodny, średnio jasny typ. Najlepiej wyglądasz w chłodnych błękitach, liliowym, malinowym i szaroniebieskim.',
    palette: ['#6a8eae', '#4f6d8f', '#a3b8d9', '#c8a2c8', '#9c6b98', '#d47fa6', '#e8aeb7', '#5f9ea0', '#7e8b9a', '#2f4f6f', '#f0f0f5', '#b03060'],
    avoid: ['#f28c38', '#d2691e', '#f5deb3', '#ffd700', '#808000'],
  },
  softSummer: {
    name: 'Zgaszone Lato', group: 'Lato',
    desc: 'Chłodna, stonowana uroda o niskim kontraście. Służą Ci przygaszone, przydymione kolory: szaroróż, szałwia, przydymiony błękit.',
    palette: ['#a2a9b0', '#8c9ead', '#b4a7b5', '#c9a9a6', '#9e7b8a', '#8fa89b', '#6e8b8c', '#7d7a8c', '#c8bfb4', '#5a6270', '#e8e2da', '#a6817a'],
    avoid: ['#141414', '#ff4500', '#ffff00', '#ff1493', '#00ff7f'],
  },
  softAutumn: {
    name: 'Zgaszona Jesień', group: 'Jesień',
    desc: 'Ciepła, miękka uroda o niskim kontraście. Najlepiej wyglądasz w ziemistych, przygaszonych kolorach: camel, mech, szałwia, łagodna terakota.',
    palette: ['#c8a97e', '#a88f6a', '#8f9779', '#6b7b5e', '#c68b77', '#d4a5a5', '#b38b6d', '#7a8b8b', '#e6d3b3', '#8b6f5c', '#a0785a', '#5e6b6b'],
    avoid: ['#141414', '#ff1493', '#00bfff', '#ffffff', '#4b0082'],
  },
  warmAutumn: {
    name: 'Ciepła Jesień', group: 'Jesień',
    desc: 'Wyraźnie ciepły, bogaty typ. Służą Ci rdza, dynia, musztarda, oliwka, ciepłe brązy i głęboki turkus.',
    palette: ['#c1652f', '#d2691e', '#daa520', '#b8860b', '#808000', '#556b2f', '#8b4513', '#a0522d', '#cd853f', '#2e6f6f', '#f5e6ca', '#a52a2a'],
    avoid: ['#ff69b4', '#e6e6fa', '#c0c0c0', '#000080', '#ffffff'],
  },
  deepAutumn: {
    name: 'Ciemna Jesień', group: 'Jesień',
    desc: 'Głęboka, ciepła uroda. Najlepiej wyglądasz w ciemnych, ciepłych i nasyconych barwach: czekoladzie, butelkowej zieleni, mahoniu, bronzie.',
    palette: ['#5c3317', '#800000', '#8b4513', '#b5651d', '#6b8e23', '#2f4f2f', '#004d4d', '#cc9933', '#4a3728', '#c04000', '#eedfcc', '#3b3b1f'],
    avoid: ['#f4c2c2', '#b0e0e6', '#e6e6fa', '#c0c0c0', '#ff69b4'],
  },
  deepWinter: {
    name: 'Ciemna Zima', group: 'Zima',
    desc: 'Głęboki, chłodny i kontrastowy typ. Służą Ci czerń, biel, burgund, szmaragd, granat i głęboka fuksja.',
    palette: ['#141414', '#1c1c3c', '#4b0082', '#800020', '#8b008b', '#00674f', '#b22222', '#ffffff', '#2f4f4f', '#191970', '#c71585', '#36454f'],
    avoid: ['#f5deb3', '#d2b48c', '#ffdab9', '#f0e68c', '#ffa500'],
  },
  coolWinter: {
    name: 'Chłodna Zima', group: 'Zima',
    desc: 'Wyraźnie chłodna, czysta uroda. Najlepiej wyglądasz w kobalcie, królewskim błękicie, purpurze, karmazynie i lodowych pastelach.',
    palette: ['#141414', '#ffffff', '#0047ab', '#4169e1', '#800080', '#c71585', '#dc143c', '#008080', '#50c878', '#708090', '#b0c4de', '#e0b0ff'],
    avoid: ['#f28c38', '#d2691e', '#daa520', '#808000', '#f5deb3'],
  },
  brightWinter: {
    name: 'Czysta Zima', group: 'Zima',
    desc: 'Bardzo kontrastowa, chłodna i jasna uroda. Służą Ci intensywne, czyste kolory: czerwień, fuksja, królewski błękit, szmaragd, czerń z bielą.',
    palette: ['#141414', '#ffffff', '#ff0040', '#ff1493', '#0033ff', '#00ced1', '#00a86b', '#8a2be2', '#ffff33', '#1c1c3c', '#e0ffff', '#c0c0c0'],
    avoid: ['#c8b8a6', '#a3a380', '#d2b48c', '#b38b6d', '#8c8758'],
  },
};

// Dopasowanie koloru do palety: >0 dobrze, <0 kolor do unikania.
export function paletteFit(hex, seasonKey) {
  const s = SEASONS[seasonKey];
  if (!s || !hex) return 0;
  const dGood = Math.min(...s.palette.map((p) => deltaE(hex, p)));
  const dBad = Math.min(...s.avoid.map((p) => deltaE(hex, p)));
  if (dBad < 12 && dBad < dGood) return -1;
  if (dGood < 14) return 1;
  if (dGood < 24) return 0.5;
  return 0;
}

// ---------------- Test kolorystyczny ----------------
// t = temperatura (ciepły +, chłodny −), v = jasność (jasny +, ciemny −), c = czystość (czysty +, zgaszony −)
export const QUIZ = [
  { q: 'Jakiego koloru są żyłki na wewnętrznej stronie nadgarstka (w dziennym świetle)?', a: [
    { t: 'Niebieskie lub fioletowe', s: { t: -2 } },
    { t: 'Zielonkawe lub oliwkowe', s: { t: 2 } },
    { t: 'Trudno powiedzieć, mieszane', s: {} },
  ] },
  { q: 'W której biżuterii wyglądasz lepiej?', a: [
    { t: 'W złotej', s: { t: 2 } },
    { t: 'W srebrnej', s: { t: -2 } },
    { t: 'W obu podobnie', s: {} },
  ] },
  { q: 'Jak reaguje Twoja skóra na słońce?', a: [
    { t: 'Łatwo łapię złotą opaleniznę', s: { t: 1 } },
    { t: 'Czerwienię się, opalam się z trudem', s: { t: -1, v: 1 } },
    { t: 'Szybko ciemnieję, mam ciemną karnację', s: { v: -2 } },
  ] },
  { q: 'Twój naturalny kolor włosów (albo z dzieciństwa, jeśli siwiejesz)?', a: [
    { t: 'Jasny blond / platyna', s: { v: 2 } },
    { t: 'Ciemny blond / jasny brąz', s: { c: -1 } },
    { t: 'Rudy / miedziany', s: { t: 3 } },
    { t: 'Ciemny brąz', s: { v: -2 } },
    { t: 'Czarny', s: { v: -3, c: 1 } },
  ] },
  { q: 'Jaki odcień mają Twoje włosy?', a: [
    { t: 'Złoty, miodowy, miedziany', s: { t: 1 } },
    { t: 'Popielaty, chłodny', s: { t: -1, c: -1 } },
    { t: 'Neutralny, trudno ocenić', s: {} },
  ] },
  { q: 'Jakie masz oczy?', a: [
    { t: 'Jasne, szare lub szaroniebieskie', s: { v: 1, t: -1 } },
    { t: 'Intensywnie niebieskie lub zielone, wyraźne', s: { c: 2 } },
    { t: 'Piwne, orzechowe, zielono-brązowe', s: { t: 1, c: -1 } },
    { t: 'Ciemnobrązowe lub prawie czarne', s: { v: -2, c: 1 } },
  ] },
  { q: 'Jak duży jest kontrast między Twoimi włosami, skórą i oczami?', a: [
    { t: 'Duży (np. ciemne włosy i jasna skóra)', s: { c: 2 } },
    { t: 'Średni', s: {} },
    { t: 'Mały, wszystko w podobnej tonacji', s: { c: -2 } },
  ] },
  { q: 'Co lepiej wygląda przy Twojej twarzy?', a: [
    { t: 'Śnieżnobiały', s: { t: -1, c: 1 } },
    { t: 'Złamana biel, ecru, krem', s: { t: 1, c: -1 } },
  ] },
  { q: 'W jakich kolorach najczęściej słyszysz komplementy?', a: [
    { t: 'Intensywnych, czystych', s: { c: 2 } },
    { t: 'Stonowanych, przygaszonych', s: { c: -2 } },
    { t: 'Jasnych, pastelowych', s: { v: 2 } },
    { t: 'Głębokich, ciemnych', s: { v: -2 } },
  ] },
];

const MAX = { t: 11, v: 7, c: 9 };

export function scoreQuiz(answers) {
  const sum = { t: 0, v: 0, c: 0 };
  answers.forEach((ai, qi) => {
    const s = QUIZ[qi]?.a[ai]?.s || {};
    for (const k of Object.keys(s)) sum[k] += s[k];
  });
  const n = { t: sum.t / MAX.t, v: sum.v / MAX.v, c: sum.c / MAX.c };
  const warm = n.t >= 0;
  const candidates = [
    { key: warm ? 'lightSpring' : 'lightSummer', w: n.v },
    { key: warm ? 'deepAutumn' : 'deepWinter', w: -n.v },
    { key: warm ? 'brightSpring' : 'brightWinter', w: n.c },
    { key: warm ? 'softAutumn' : 'softSummer', w: -n.c },
    { key: n.v >= 0 ? 'warmSpring' : 'warmAutumn', w: n.t },
    { key: n.v >= 0 ? 'coolSummer' : 'coolWinter', w: -n.t },
  ].sort((a, b) => b.w - a.w);
  const seen = new Set();
  const ranked = candidates.filter((c) => !seen.has(c.key) && seen.add(c.key));
  return { key: ranked[0].key, alternatives: ranked.slice(1, 3).map((c) => c.key), scores: n };
}
