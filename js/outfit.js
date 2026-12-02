// Generator stylizacji: reguły + punktacja (pogoda, okazja, rotacja, oceny, kolory).
import { harmony, paletteFit, SEASONS } from './colors.js';
import { OCCASIONS, seasonForDate } from './catalog.js';
import { dressTemp } from './weather.js';

const DAY = 86400_000;
export const toISO = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / DAY);

const FACE_SLOTS = new Set(['top', 'mid', 'dress', 'scarf']);
const NO_ROTATION_SLOTS = new Set(['outer', 'shoes', 'scarf', 'hat']);
const WATERPROOF = /nieprzemak|wodoodp|przeciwdeszcz|gore|membran/i;
const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

// Korekta odczuwania temperatury nauczona z ocen „za zimno / za ciepło”.
export function learnedOffset(outfits) {
  let off = 0;
  const recent = [...outfits].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 60);
  for (const o of recent) {
    if (o.reasons?.includes('cold')) off -= 1;
    if (o.reasons?.includes('warm')) off += 1;
  }
  return Math.max(-6, Math.min(6, off * 0.7));
}

export function itemStats(outfits) {
  const stats = new Map();
  const pairs = new Map();
  const get = (id) => { if (!stats.has(id)) stats.set(id, { score: 0, n: 0, lastWorn: null, worn: 0, with: new Map() }); return stats.get(id); };
  for (const o of outfits) {
    const val = o.rating === 'super' ? 1 : o.rating === 'ok' ? 0.2 : o.rating === 'meh' ? -0.8 : 0;
    const style = o.reasons?.includes('style') ? -0.6 : 0;
    for (const id of o.itemIds) {
      const s = get(id);
      s.worn++;
      if (!s.lastWorn || o.date > s.lastWorn) s.lastWorn = o.date;
      if (o.rating) { s.score += val + style; s.n++; }
      for (const other of o.itemIds) if (other !== id) s.with.set(other, (s.with.get(other) || 0) + 1);
    }
    if (o.rating === 'super') {
      for (let i = 0; i < o.itemIds.length; i++) for (let j = i + 1; j < o.itemIds.length; j++) {
        const k = [o.itemIds[i], o.itemIds[j]].sort().join('|');
        pairs.set(k, (pairs.get(k) || 0) + 1);
      }
    }
  }
  for (const s of stats.values()) s.avg = s.n ? s.score / s.n : 0;
  return { stats, pairs };
}

function slotsFor(item) {
  switch (item.category) {
    case 'top': return ['top'];
    case 'knit': return ['top', 'mid'];
    case 'bottom': return ['bottom'];
    case 'dress': return ['dress'];
    case 'outer': return ['outer'];
    case 'shoes': return ['shoes'];
    case 'accessory':
      if (item.type === 'szalik') return ['scarf'];
      if (item.type === 'czapka') return ['hat'];
      return [];
    default: return [];
  }
}

export function generate({ items, outfits, settings, day, occasion, date, locked = {}, banned = new Set(), seen = new Set() }) {
  const t = Math.round((dressTemp(day) + learnedOffset(outfits) + (settings.tempOffset || 0)) * 10) / 10;
  const rain = day.precipProb >= 50 || day.precip >= 2;
  const season = seasonForDate(new Date(date + 'T12:00'));
  const { stats, pairs } = itemStats(outfits);
  const seasonKey = settings.colorType;

  const shoeTarget = t >= 22 ? 1 : t >= 13 ? 2 : t >= 4 ? 3 : 4;
  const outerTarget = t >= 15 ? 2 : t >= 8 ? 3 : t >= 0 ? 4 : 5;
  const outerMode = t < 13 ? 'required' : t < 19 ? 'optional' : rain ? 'optional-light' : 'none';
  const midAllowed = t < 14;

  const lastWorn = (it) => stats.get(it.id)?.lastWorn || it.lastWorn || null;

  function baseScore(it, slot) {
    let s = 0;
    const why = {};
    if (it.seasons?.length && !it.seasons.includes(season)) s -= 2.5;
    if (it.occasions?.length && !it.occasions.includes(occasion)) s -= NO_ROTATION_SLOTS.has(slot) ? 1 : 3;
    const lw = lastWorn(it);
    const since = lw ? daysBetween(lw, date) : null;
    if (!NO_ROTATION_SLOTS.has(slot) && since !== null && since >= 0 && since < 7) s -= 1.5 + (7 - since) * 0.6;
    if (since === null ? daysBetween(toISO(it.createdAt || Date.now()), date) >= 14 : since >= 30) {
      s += 0.8; why.unworn = since;
    }
    const st = stats.get(it.id);
    if (st) s += st.avg * 0.8;
    if (it.favorite) s += 0.3;
    if (FACE_SLOTS.has(slot) && seasonKey && it.colors?.[0]) {
      const fit = paletteFit(it.colors[0].hex, seasonKey);
      s += fit * 1.2;
      if (fit === 1) why.palette = true;
    }
    const w = it.warmth || 2;
    if (slot === 'shoes') {
      s -= Math.abs(w - shoeTarget) * 0.9;
      if (rain && it.type === 'sandały') s -= 1.5;
    }
    if (slot === 'outer') {
      if (outerMode === 'optional-light' && w > 3) s -= 3;
      s -= Math.abs(w - outerTarget) * 1.1;
    }
    if ((slot === 'outer' || slot === 'shoes') && rain && WATERPROOF.test((it.tags || []).join(' ') + ' ' + it.name)) { s += 0.8; why.waterproof = true; }
    if (slot === 'bottom' && w <= 1 && t < 16) s -= 2.5;
    if (slot === 'dress' && w <= 1 && t < 14) s -= 1.5;
    if (slot === 'top' && t >= 24 && w >= 3) s -= 2.5;
    return { s, why };
  }

  // kandydaci na każdy slot
  const pool = {};
  for (const it of items) {
    if (banned.has(it.id)) continue;
    for (const slot of slotsFor(it)) {
      const { s, why } = baseScore(it, slot);
      (pool[slot] ||= []).push({ it, s: s + Math.random() * 0.8, why });
    }
  }
  for (const slot of Object.keys(pool)) pool[slot].sort((a, b) => b.s - a.s).splice(10);
  for (const [slot, id] of Object.entries(locked)) {
    const it = items.find((x) => x.id === id);
    if (!it) continue;
    const { s, why } = baseScore(it, slot);
    pool[slot] = [{ it, s, why, locked: true }];
  }

  const hasTops = pool.top?.length, hasBottoms = pool.bottom?.length, hasDress = pool.dress?.length;
  if (!(hasTops && hasBottoms) && !hasDress) {
    return { error: 'Dodaj do szafy przynajmniej jedną górę i jeden dół (albo sukienkę), żeby dostać stylizację.' };
  }

  const lockedDress = locked.dress, lockedTopOrBottom = locked.top || locked.bottom;
  const bases = [];
  if (hasTops && hasBottoms && !lockedDress) for (const a of pool.top) for (const b of pool.bottom) bases.push({ top: a, bottom: b });
  if (hasDress && !lockedTopOrBottom) for (const d of pool.dress) bases.push({ dress: d });

  const outers = pool.outer || [];
  const outerOpts = outerMode === 'none' && !locked.outer ? [null]
    : outerMode === 'required' && outers.length ? outers
      : locked.outer ? outers : [null, ...outers];
  const shoesOpts = pool.shoes?.length ? pool.shoes : [null];
  const mids = midAllowed ? pool.mid || [] : [];
  const target = 1.5 + (25 - Math.max(-8, Math.min(30, t))) * 0.317;

  let best = null;
  const consider = (combo) => {
    const parts = Object.entries(combo).filter(([, v]) => v);
    const key = parts.map(([, v]) => v.it.id).sort().join('|');
    if (seen.has(key)) return;
    let s = parts.reduce((acc, [, v]) => acc + v.s, 0);
    // ciepło całego zestawu
    const w = (x) => x?.it.warmth || 2;
    let W = combo.dress ? w(combo.dress) * 1.4 : w(combo.top) + w(combo.bottom) * 0.5;
    if (combo.mid) W += w(combo.mid) * 0.9;
    if (combo.outer) W += w(combo.outer) * 1.3;
    s -= Math.abs(W - target) * 0.9;
    if (outerMode === 'required' && outers.length && !combo.outer) s -= 4;
    // kolory i wzory
    const colorItems = ['top', 'mid', 'bottom', 'dress', 'outer', 'shoes'].map((k) => combo[k]?.it.colors?.[0]).filter(Boolean);
    const h = harmony(colorItems);
    s += h.score * 2.2;
    const patterned = ['top', 'mid', 'bottom', 'dress'].filter((k) => combo[k] && combo[k].it.pattern && combo[k].it.pattern !== 'gładki').length;
    if (patterned > 1) s -= 1.5 * (patterned - 1);
    // pary ocenione na „Super”
    const ids = parts.map(([, v]) => v.it.id);
    let pairBonus = 0;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (pairs.has([ids[i], ids[j]].sort().join('|'))) pairBonus += 0.6;
    s += Math.min(1.5, pairBonus);
    if (!best || s > best.s) best = { s, combo, key, harmony: h, pairBonus, W };
  };

  for (const base of bases) {
    const midOpts = base.top && base.top.it.category === 'top' ? [null, ...mids] : [null];
    for (const mid of midOpts) {
      if (mid && base.top && mid.it.id === base.top.it.id) continue;
      for (const outer of outerOpts) for (const shoes of shoesOpts) consider({ ...base, mid, outer, shoes });
    }
  }
  if (!best) return { error: 'Brak nowych kombinacji — zablokowane elementy nie dają już innych zestawów.' };

  // szalik i czapka przy chłodzie
  const combo = { ...best.combo };
  if (t < 6) {
    for (const slot of ['scarf', 'hat']) {
      const opts = pool[slot];
      if (!opts?.length) continue;
      const colors = Object.values(combo).filter(Boolean).map((v) => v.it.colors?.[0]).filter(Boolean);
      let pick = null, ps = -Infinity;
      for (const o of opts) { const sc = o.s + harmony([...colors, o.it.colors?.[0]]).score * 2; if (sc > ps) { ps = sc; pick = o; } }
      combo[slot] = pick;
    }
  }

  const slots = {};
  for (const [k, v] of Object.entries(combo)) if (v) slots[k] = v.it.id;
  const reasons = buildReasons({ combo, best, t, rain, day, occasion, seasonKey, date });
  return { slots, key: best.key, reasons, t, rain };
}

function buildReasons({ combo, best, t, rain, day, occasion, seasonKey, date }) {
  const out = [];
  const T = Math.round(t);
  const it = (k) => combo[k]?.it;
  if (it('outer')) out.push({ p: 3, text: `Odczuwalnie ok. ${T}°C, więc wierzchnia warstwa: ${lower(it('outer').name)}.` });
  else if (t >= 22) out.push({ p: 3, text: `Odczuwalnie ok. ${T}°C — lekko i przewiewnie.` });
  else if (it('mid')) out.push({ p: 3, text: `Odczuwalnie ok. ${T}°C — na wierzch ${lower(it('mid').name)}, bez kurtki.` });
  else out.push({ p: 3, text: `Odczuwalnie ok. ${T}°C — obejdzie się bez kurtki.` });

  if (rain) {
    const wp = Object.values(combo).find((v) => v?.why?.waterproof);
    out.push({ p: 4, text: `Szansa opadów ${day.precipProb}% — weź parasol${wp ? `; ${lower(wp.it.name)} nie przemoknie` : ''}.` });
  }
  const pal = ['top', 'dress', 'mid', 'scarf'].map((k) => combo[k]).find((v) => v?.why?.palette);
  if (pal && seasonKey) out.push({ p: 2.6, text: `${pal.it.name} ma kolor z Twojej palety (${SEASONS[seasonKey].name}).` });

  const h = best.harmony;
  if (h.kind === 'neutral') out.push({ p: 2, text: 'Neutralna baza kolorystyczna — wszystko ze sobą gra.' });
  else if (h.kind === 'accent') out.push({ p: 2.1, text: `Jeden akcent (${h.names[0]}) na spokojnej, neutralnej bazie.` });
  else if (h.kind === 'analogous') out.push({ p: 2.1, text: `Kolory pokrewne: ${h.names[0]} i ${h.names[1]} — spójnie i harmonijnie.` });
  else if (h.kind === 'complementary') out.push({ p: 2.1, text: `Kolory dopełniające: ${h.names[0]} + ${h.names[1]} — ciekawy kontrast.` });

  const unworn = Object.values(combo).find((v) => v?.why && 'unworn' in v.why && !v.locked);
  if (unworn) {
    const n = unworn.why.unworn;
    out.push({ p: 2.3, text: n == null ? `${unworn.it.name} jeszcze ani razu nie wyszło z szafy — czas to zmienić.` : `${unworn.it.name} czeka w szafie od ${n} dni.` });
  }
  if (best.pairBonus > 0) out.push({ p: 2.4, text: 'Podobne połączenia oceniasz na „Super”.' });
  out.push({ p: 1, text: `Pasuje na okazję: ${OCCASIONS[occasion].toLowerCase()}.` });
  return out.sort((a, b) => b.p - a.p).slice(0, 3).map((r) => r.text);
}
