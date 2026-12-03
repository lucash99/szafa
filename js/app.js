import { db, uid } from './db.js';
import { CATEGORIES, OCCASIONS, SEASON_LABELS, PATTERNS, WARMTH_LABELS, DEFAULT_WARMTH, categoryOfType, seasonForDate } from './catalog.js';
import { NAMED_COLORS, colorByName, deltaE, SEASONS, QUIZ, scoreQuiz, paletteFit } from './colors.js';
import * as W from './weather.js';
import { generate, itemStats, learnedOffset, toISO, daysBetween } from './outfit.js';
import * as IMG from './image.js';
import { tagWithClaude, testKey } from './ai.js';

// ---------------------------------------------------------------- stan
const DEFAULT_SETTINGS = { removeBg: true, bgQuality: 'good', tempOffset: 0, location: null, colorType: null, apiKey: '', lastOccasion: 'casual' };
const S = {
  items: [], outfits: [], settings: { ...DEFAULT_SETTINGS }, view: 'today',
  forecast: null, forecastErr: null,
  today: { dayIdx: 0, occasion: 'casual', result: null, locked: {}, banned: new Set(), seen: new Set(), editing: false },
  ward: { tab: 'items', cat: 'all', q: '', sort: 'new' },
};
let FORM = null; // edytowana rzecz
let QUIZ_STATE = null;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const todayISO = () => toISO(new Date());
const fmtLong = (iso) => new Date(iso + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = (iso) => new Date(iso + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtWeekday = (iso) => new Date(iso + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'long' });
const fmtMonth = (iso) => cap(new Date(iso + 'T12:00').toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' }));
const byId = (id) => S.items.find((i) => i.id === id);

// Polska odmiana: 1 raz, 2 razy, 5 razy / 1 dzień, 2 dni
const plural = (n, one, few, many) => (n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many);

const urls = new Map();
function photoUrl(item) {
  if (!item?.photo) return '';
  let u = urls.get(item.id);
  if (!u || u.blob !== item.photo) {
    if (u) URL.revokeObjectURL(u.url);
    u = { blob: item.photo, url: URL.createObjectURL(item.photo) };
    urls.set(item.id, u);
  }
  return u.url;
}

const SLOT_LABELS = { top: 'Góra', mid: 'Warstwa', bottom: 'Dół', dress: 'Sukienka', outer: 'Okrycie', shoes: 'Buty', scarf: 'Szalik', hat: 'Czapka' };
function slotOf(item) {
  if (!item) return null;
  if (item.category === 'knit') return 'top';
  if (item.category === 'accessory') return item.type === 'szalik' ? 'scarf' : item.type === 'czapka' ? 'hat' : null;
  return item.category;
}
function fitsSlot(item, slot) {
  if (slot === 'top') return item.category === 'top' || item.category === 'knit';
  if (slot === 'mid') return item.category === 'knit';
  if (slot === 'scarf') return item.category === 'accessory' && item.type === 'szalik';
  if (slot === 'hat') return item.category === 'accessory' && item.type === 'czapka';
  return item.category === slot;
}

// ---------------------------------------------------------------- start
async function init() {
  const [items, outfits, settings] = await Promise.all([db.all('items'), db.all('outfits'), db.get('kv', 'settings')]);
  S.items = items.sort((a, b) => b.createdAt - a.createdAt);
  S.outfits = outfits;
  S.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  S.today.occasion = S.settings.lastOccasion || 'casual';
  render();
  loadWeather();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function saveSettings() { await db.put('kv', S.settings, 'settings'); }

async function loadWeather(force = false) {
  const loc = S.settings.location;
  if (!loc) { S.forecast = null; render(); return; }
  const today = todayISO();
  const cache = await db.get('kv', 'forecast');
  const fresh = cache && cache.lat === loc.lat && cache.lon === loc.lon && Date.now() - cache.at < 3600_000;
  if (fresh && !force) {
    S.forecast = cache.days.filter((d) => d.date >= today);
  } else {
    try {
      const days = await W.forecast(loc);
      await db.put('kv', { lat: loc.lat, lon: loc.lon, at: Date.now(), days }, 'forecast');
      S.forecast = days.filter((d) => d.date >= today);
      S.forecastErr = null;
    } catch (e) {
      S.forecastErr = e.message;
      if (cache && cache.lat === loc.lat) S.forecast = cache.days.filter((d) => d.date >= today);
    }
  }
  S.today.result = null;
  if (S.view === 'today') render();
}

function currentDay() {
  const d = S.forecast?.[S.today.dayIdx];
  if (d) return d;
  const date = new Date(); date.setDate(date.getDate() + S.today.dayIdx);
  const [hi, lo] = { winter: [2, -3], spring: [14, 6], summer: [25, 16], autumn: [12, 5] }[seasonForDate(date)];
  return { date: toISO(date), code: null, feelsMax: hi, feelsMin: lo, tMax: hi, tMin: lo, precipProb: 0, precip: 0, fallback: true };
}

// ---------------------------------------------------------------- render
function render() {
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === S.view));
  const main = $('#main');
  main.innerHTML = VIEWS[S.view]();
}

const VIEWS = {
  today: viewToday,
  wardrobe: viewWardrobe,
  history: viewHistory,
  me: viewMe,
};

// ---------------------------------------------------------------- DZIŚ
function viewToday() {
  const day = currentDay();
  const date = day.date;
  const logged = S.outfits.find((o) => o.date === date);
  const title = S.today.dayIdx === 0 ? 'Stylizacja na dziś' : S.today.dayIdx === 1 ? 'Stylizacja na jutro' : `Stylizacja na ${fmtWeekday(date)}`;
  let html = `<header class="top"><p class="eyebrow">${esc(fmtLong(date))}</p><h1>${esc(title)}</h1></header>`;
  html += weatherCard(day) + dayChips();
  if (!S.items.length) return html + emptyWardrobe();
  if (logged && !S.today.editing) return html + loggedBlock(logged);
  html += occasionChips();
  if (!S.today.result || S.today.result.date !== date) computeOutfit();
  const r = S.today.result;
  if (r.error) return html + `<div class="card empty"><p>${esc(r.error)}</p><button class="btn" data-act="go" data-view="wardrobe">Przejdź do szafy</button></div>`;
  html += outfitCard(r.slots, { editable: true });
  html += `<button class="link center" data-act="pick-slot-menu">+ Wybierz element ręcznie</button>`;
  html += reasonsCard(r.reasons);
  html += `<div class="actions sticky"><button class="btn ghost" data-act="shuffle">↻ Inna propozycja</button><button class="btn primary" data-act="wear">Zakładam to</button></div>`;
  if (logged) html += `<button class="link center" data-act="cancel-edit">Wróć do zapisanego zestawu</button>`;
  return html;
}

function computeOutfit() {
  const day = currentDay();
  const args = { items: S.items, outfits: S.outfits, settings: S.settings, day, occasion: S.today.occasion, date: day.date, locked: S.today.locked, banned: S.today.banned, seen: S.today.seen };
  let res = generate(args);
  if (res.error && S.today.seen.size) { S.today.seen.clear(); res = generate(args); }
  res.date = day.date;
  if (res.key) S.today.seen.add(res.key);
  S.today.result = res;
}

function resetGenerator({ keepLocks = false } = {}) {
  S.today.result = null;
  S.today.seen = new Set();
  S.today.banned = new Set();
  if (!keepLocks) S.today.locked = {};
}

function weatherCard(day) {
  if (!S.settings.location) {
    return `<div class="card weather empty-w"><p>Ustaw miasto, żeby propozycje uwzględniały pogodę.</p><button class="btn small" data-act="location">Ustaw lokalizację</button></div>`;
  }
  if (day.fallback) {
    return `<div class="card weather"><p class="muted">${S.forecastErr ? esc(S.forecastErr) + '. ' : 'Wczytuję prognozę… '}Na razie przyjmuję typowe temperatury dla pory roku.</p></div>`;
  }
  const [desc, icon] = W.describe(day.code);
  return `<div class="card weather">
    <div class="w-icon">${icon}</div>
    <div class="w-main"><div class="w-temp">${Math.round(day.tMax)}°<span>/ ${Math.round(day.tMin)}°</span></div>
      <div class="w-desc">${esc(cap(desc))} · odczuwalnie ${Math.round(day.feelsMin)}…${Math.round(day.feelsMax)}°</div></div>
    <div class="w-side"><button class="w-loc" data-act="location">${esc(S.settings.location.name)}</button><div class="w-rain">☂ ${day.precipProb ?? 0}%</div></div>
  </div>`;
}

function dayChips() {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const d = S.forecast?.[i];
    const label = i === 0 ? 'Dziś' : i === 1 ? 'Jutro' : d ? cap(fmtWeekday(d.date)) : 'Pojutrze';
    const temp = d ? ` <span class="chip-sub">${Math.round(d.tMax)}°</span>` : '';
    out.push(`<button class="chip ${S.today.dayIdx === i ? 'on' : ''}" data-act="day" data-i="${i}">${label}${temp}</button>`);
  }
  return `<div class="chips row">${out.join('')}</div>`;
}

function occasionChips() {
  return `<div class="section-label">Plan dnia</div><div class="chips scroll">${Object.entries(OCCASIONS).map(([k, v]) =>
    `<button class="chip ${S.today.occasion === k ? 'on' : ''}" data-act="occasion" data-k="${k}">${esc(v)}</button>`).join('')}</div>`;
}

function emptyWardrobe() {
  return `<div class="card empty hero-empty">
    <div class="hanger">${ICONS.hanger}</div>
    <h2>Zacznij od szafy</h2>
    <p>Zrób zdjęcia kilku ubrań: górę, dół, buty i kurtkę. Tło usunę automatycznie, a kolory rozpoznam sam.</p>
    <button class="btn primary" data-act="add">Dodaj pierwsze ubrania</button>
  </div>`;
}

function tile(slot, id, { editable, locked }) {
  const it = byId(id);
  if (!it) return '';
  const attrs = editable ? `data-act="slot" data-slot="${slot}" data-id="${id}"` : `data-act="item" data-id="${id}"`;
  return `<button class="tile ${slot}" ${attrs}>
    <img src="${photoUrl(it)}" alt="${esc(it.name)}">
    <span class="tile-label">${esc(it.type || SLOT_LABELS[slot])}</span>
    ${locked ? `<span class="lock" title="Zablokowane">${ICONS.lock}</span>` : ''}
  </button>`;
}

function outfitCard(slots, { editable = false } = {}) {
  const L = S.today.locked;
  const t = (s) => (slots[s] ? tile(s, slots[s], { editable, locked: editable && L[s] === slots[s] }) : '');
  const left = [t('top'), t('mid'), t('bottom'), t('dress')].join('');
  const right = [t('outer'), t('shoes'), t('scarf'), t('hat')].join('');
  return `<div class="card outfit"><div class="collage ${right ? '' : 'single'}"><div class="col">${left}</div>${right ? `<div class="col">${right}</div>` : ''}</div></div>`;
}

function reasonsCard(reasons) {
  if (!reasons?.length) return '';
  return `<div class="card reasons"><h3>Dlaczego ta stylizacja</h3><ul>${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`;
}

const RATINGS = { super: 'Super', ok: 'OK', meh: 'Nie bardzo' };
const RATE_REASONS = { cold: 'Za zimno', warm: 'Za ciepło', style: 'Nie mój styl', comfort: 'Niewygodne' };

function ratingBlock(o) {
  return `<div class="card rate">
    <h3>Jak się w tym czujesz?</h3>
    <div class="seg">${Object.entries(RATINGS).map(([k, v]) => `<button class="${o.rating === k ? 'on' : ''}" data-act="rate" data-id="${o.id}" data-val="${k}">${v}</button>`).join('')}</div>
    ${o.rating && o.rating !== 'super' ? `<div class="chips wrap small">${Object.entries(RATE_REASONS).map(([k, v]) =>
      `<button class="chip ${o.reasons?.includes(k) ? 'on' : ''}" data-act="rate-reason" data-id="${o.id}" data-val="${k}">${v}</button>`).join('')}</div>` : ''}
    <p class="muted small">Oceny uczą aplikację Twojego gustu i tego, jak odczuwasz temperaturę.</p>
  </div>`;
}

function loggedBlock(o) {
  const slots = o.slots || Object.fromEntries(o.itemIds.map((id) => [slotOf(byId(id)) || id, id]));
  return `<div class="section-label">Twój zestaw · ${esc(OCCASIONS[o.occasion] || '')}</div>
    ${outfitCard(slots)}
    ${ratingBlock(o)}
    <div class="actions"><button class="btn ghost" data-act="edit-outfit">Wybierz inny zestaw</button></div>`;
}

// ---------------------------------------------------------------- SZAFA
function viewWardrobe() {
  const n = S.items.length;
  let html = `<header class="top row-between"><div><p class="eyebrow">${n} ${plural(n, 'rzecz', 'rzeczy', 'rzeczy')}</p><h1>Szafa</h1></div>
    <button class="fab-inline" data-act="add" aria-label="Dodaj ubrania">${ICONS.plus}</button></header>`;
  html += `<div class="tabs"><button class="${S.ward.tab === 'items' ? 'on' : ''}" data-act="ward-tab" data-t="items">Rzeczy</button><button class="${S.ward.tab === 'stats' ? 'on' : ''}" data-act="ward-tab" data-t="stats">Statystyki</button></div>`;
  if (S.ward.tab === 'stats') return html + viewStats();
  if (!n) return html + emptyWardrobe();
  const review = S.items.filter((i) => i.needsReview || !i.category).length;
  if (review) html += `<button class="banner" data-act="review">${review} ${plural(review, 'rzecz czeka', 'rzeczy czekają', 'rzeczy czeka')} na uzupełnienie opisu →</button>`;
  html += `<div class="search"><input type="search" placeholder="Szukaj: kolor, typ, tag…" value="${esc(S.ward.q)}" data-input="ward-q"></div>`;
  const counts = {};
  for (const i of S.items) counts[i.category] = (counts[i.category] || 0) + 1;
  html += `<div class="chips scroll"><button class="chip ${S.ward.cat === 'all' ? 'on' : ''}" data-act="ward-cat" data-c="all">Wszystko</button>${Object.entries(CATEGORIES).filter(([k]) => counts[k]).map(([k, c]) =>
    `<button class="chip ${S.ward.cat === k ? 'on' : ''}" data-act="ward-cat" data-c="${k}">${esc(c.plural)} <span class="chip-sub">${counts[k]}</span></button>`).join('')}</div>`;
  html += `<div class="row-between sortbar"><span class="muted small" id="ward-count"></span><select data-change="ward-sort">
    ${[['new', 'Ostatnio dodane'], ['most', 'Najczęściej noszone'], ['least', 'Najdawniej noszone'], ['color', 'Wg koloru']].map(([k, v]) => `<option value="${k}" ${S.ward.sort === k ? 'selected' : ''}>${v}</option>`).join('')}
  </select></div>`;
  html += `<div class="grid" id="grid">${gridHtml()}</div>`;
  queueMicrotask(() => { const c = $('#ward-count'); if (c) c.textContent = `${filteredItems().length} pozycji`; });
  return html;
}

function filteredItems() {
  const q = S.ward.q.trim().toLowerCase();
  const { stats } = itemStats(S.outfits);
  let list = S.items.filter((i) => S.ward.cat === 'all' || i.category === S.ward.cat);
  if (q) list = list.filter((i) => [i.name, i.type, i.pattern, ...(i.tags || []), ...(i.colors || []).map((c) => c.name)].join(' ').toLowerCase().includes(q));
  const worn = (i) => stats.get(i.id)?.worn || 0;
  const last = (i) => stats.get(i.id)?.lastWorn || '0000';
  if (S.ward.sort === 'most') list.sort((a, b) => worn(b) - worn(a));
  else if (S.ward.sort === 'least') list.sort((a, b) => (last(a) < last(b) ? -1 : 1));
  else if (S.ward.sort === 'color') list.sort((a, b) => hueKey(a) - hueKey(b));
  else list.sort((a, b) => b.createdAt - a.createdAt);
  return list.map((i) => ({ i, worn: worn(i) }));
}

function hueKey(item) {
  const c = item.colors?.[0];
  if (!c) return 999;
  const idx = NAMED_COLORS.findIndex((n) => n.name === c.name);
  return idx < 0 ? 998 : idx;
}

function gridHtml() {
  const list = filteredItems();
  if (!list.length) return `<p class="muted center pad">Nic nie pasuje do filtrów.</p>`;
  return list.map(({ i, worn }) => `<button class="item-card" data-act="item" data-id="${i.id}">
    <div class="ph"><img src="${photoUrl(i)}" alt="" loading="lazy"></div>
    <div class="meta"><span class="name">${esc(i.name)}</span><span class="dots">${(i.colors || []).map((c) => `<i style="background:${c.hex}"></i>`).join('')}</span></div>
    ${worn ? `<span class="badge">${worn}×</span>` : ''}
    ${i.favorite ? `<span class="fav">♥</span>` : ''}
    ${i.needsReview || !i.category ? `<span class="badge warn">uzupełnij</span>` : ''}
  </button>`).join('');
}

// ---------------------------------------------------------------- STATYSTYKI
function viewStats() {
  if (!S.items.length) return `<div class="card empty"><p>Dodaj ubrania, a tu zobaczysz, co nosisz najczęściej, a o czym zapominasz.</p></div>`;
  const { stats } = itemStats(S.outfits);
  const today = todayISO();
  const worn30 = S.items.filter((i) => { const l = stats.get(i.id)?.lastWorn; return l && daysBetween(l, today) <= 30; }).length;
  const pct = Math.round((worn30 / S.items.length) * 100);
  let html = `<div class="kpis">
    <div class="kpi"><b>${S.items.length}</b><span>rzeczy w szafie</span></div>
    <div class="kpi"><b>${S.outfits.length}</b><span>zapisanych zestawów</span></div>
    <div class="kpi"><b>${pct}%</b><span>szafy noszone w 30 dni</span></div>
  </div>`;

  const most = S.items.map((i) => ({ i, n: stats.get(i.id)?.worn || 0 })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 5);
  html += `<div class="card"><h3>Najczęściej noszone</h3>${most.length ? `<ul class="rank">${most.map(({ i, n }) =>
    `<li data-act="item" data-id="${i.id}"><img src="${photoUrl(i)}" alt=""><span>${esc(i.name)}</span><b>${n}×</b></li>`).join('')}</ul>` : '<p class="muted">Zapisuj zestawy w zakładce „Dziś”, a pojawi się tu ranking.</p>'}</div>`;

  const forgotten = S.items.filter((i) => {
    const l = stats.get(i.id)?.lastWorn;
    return l ? daysBetween(l, today) >= 45 : daysBetween(toISO(i.createdAt), today) >= 14;
  }).slice(0, 8);
  if (forgotten.length) {
    html += `<div class="card"><h3>Zapomniane</h3><p class="muted small">Nienoszone od ponad 45 dni (albo jeszcze wcale). Dotknij, żeby dostać stylizację z tą rzeczą.</p>
      <div class="thumbs">${forgotten.map((i) => `<button data-act="style-with" data-id="${i.id}"><img src="${photoUrl(i)}" alt=""><span>${esc(i.name)}</span></button>`).join('')}</div></div>`;
  }

  // kolory w szafie
  const colorCount = new Map();
  for (const i of S.items) { const c = i.colors?.[0]; if (c) colorCount.set(c.name, { hex: colorByName(c.name)?.hex || c.hex, n: (colorCount.get(c.name)?.n || 0) + 1 }); }
  const colors = [...colorCount.entries()].sort((a, b) => b[1].n - a[1].n);
  const total = colors.reduce((s, [, v]) => s + v.n, 0);
  if (total) {
    html += `<div class="card"><h3>Kolory w szafie</h3><div class="stack">${colors.map(([name, v]) => `<i style="flex:${v.n};background:${v.hex}" title="${esc(name)}"></i>`).join('')}</div>
      <div class="legend">${colors.slice(0, 8).map(([name, v]) => `<span><i style="background:${v.hex}"></i>${esc(name)} ${Math.round((v.n / total) * 100)}%</span>`).join('')}</div></div>`;
  }

  // kategorie
  const cats = Object.entries(CATEGORIES).map(([k, c]) => ({ label: c.plural, n: S.items.filter((i) => i.category === k).length })).filter((x) => x.n);
  const maxC = Math.max(...cats.map((c) => c.n));
  html += `<div class="card"><h3>Kategorie</h3>${cats.map((c) => `<div class="bar"><span>${esc(c.label)}</span><div><i style="width:${(c.n / maxC) * 100}%"></i></div><b>${c.n}</b></div>`).join('')}</div>`;

  // paleta
  if (S.settings.colorType) {
    const face = S.items.filter((i) => ['top', 'knit', 'dress'].includes(i.category) && i.colors?.[0]);
    const fit = face.filter((i) => paletteFit(i.colors[0].hex, S.settings.colorType) > 0).length;
    const bad = face.filter((i) => paletteFit(i.colors[0].hex, S.settings.colorType) < 0).length;
    if (face.length) html += `<div class="card"><h3>Zgodność z Twoją paletą</h3><p><b>${Math.round((fit / face.length) * 100)}%</b> rzeczy noszonych przy twarzy ma kolor z palety „${esc(SEASONS[S.settings.colorType].name)}”.${bad ? ` ${bad} ${plural(bad, 'rzecz ma', 'rzeczy mają', 'rzeczy ma')} kolor, którego ten typ raczej unika (lepiej nosić je z dala od twarzy).` : ''}</p></div>`;
  }

  // koszt za wyjście
  const priced = S.items.filter((i) => i.price > 0).map((i) => ({ i, n: stats.get(i.id)?.worn || 0 })).map((x) => ({ ...x, cpw: x.i.price / Math.max(1, x.n) }));
  if (priced.length) {
    priced.sort((a, b) => a.cpw - b.cpw);
    const row = ({ i, n, cpw }) => `<li data-act="item" data-id="${i.id}"><img src="${photoUrl(i)}" alt=""><span>${esc(i.name)}<small>${i.price} zł · ${n}×</small></span><b>${cpw.toFixed(2)} zł</b></li>`;
    html += `<div class="card"><h3>Koszt jednego wyjścia</h3><p class="muted small">Najbardziej opłacalne</p><ul class="rank">${priced.slice(0, 3).map(row).join('')}</ul>
      ${priced.length > 3 ? `<p class="muted small">Najdroższe w przeliczeniu</p><ul class="rank">${priced.slice(-3).reverse().map(row).join('')}</ul>` : ''}</div>`;
  }
  return html;
}

// ---------------------------------------------------------------- HISTORIA
function viewHistory() {
  let html = `<header class="top"><p class="eyebrow">Kalendarz stylizacji</p><h1>Historia</h1></header>`;
  if (!S.outfits.length) return html + `<div class="card empty"><p>Tu pojawią się zestawy, które zapiszesz przyciskiem „Zakładam to”.</p></div>`;
  const list = [...S.outfits].sort((a, b) => (a.date < b.date ? 1 : -1));
  let month = '';
  for (const o of list) {
    const m = fmtMonth(o.date);
    if (m !== month) { month = m; html += `<div class="section-label">${esc(m)}</div>`; }
    const items = o.itemIds.map(byId).filter(Boolean);
    html += `<button class="hist" data-act="outfit" data-id="${o.id}">
      <div class="hist-date"><b>${new Date(o.date + 'T12:00').getDate()}</b><span>${esc(new Date(o.date + 'T12:00').toLocaleDateString('pl-PL', { weekday: 'short' }))}</span></div>
      <div class="hist-strip">${items.slice(0, 5).map((i) => `<img src="${photoUrl(i)}" alt="">`).join('')}</div>
      <div class="hist-meta">${o.rating ? `<span class="pill ${o.rating}">${RATINGS[o.rating]}</span>` : '<span class="pill none">oceń</span>'}${o.t != null ? `<span class="muted small">${Math.round(o.t)}°</span>` : ''}</div>
    </button>`;
  }
  return html;
}

function openOutfit(id) {
  const o = S.outfits.find((x) => x.id === id);
  if (!o) return;
  const slots = o.slots || Object.fromEntries(o.itemIds.map((iid) => [slotOf(byId(iid)) || iid, iid]));
  openSheet(`<h2>${esc(cap(fmtLong(o.date)))}</h2><p class="muted">${esc(OCCASIONS[o.occasion] || '')}${o.weather ? ` · ${Math.round(o.weather.tMax)}° / ${Math.round(o.weather.tMin)}°` : ''}</p>
    ${outfitCard(slots)}${ratingBlock(o)}${reasonsCard(o.reasonsText)}
    <div class="actions"><button class="btn danger ghost" data-act="del-outfit" data-id="${o.id}">Usuń z historii</button></div>`);
}

// ---------------------------------------------------------------- JA
function viewMe() {
  const st = S.settings;
  const ct = st.colorType && SEASONS[st.colorType];
  const learned = learnedOffset(S.outfits);
  let html = `<header class="top"><p class="eyebrow">Ustawienia i profil</p><h1>Ja</h1></header>`;
  html += `<div class="card colors-card"><h3>Twoje kolory</h3>${ct ? `
      <p class="season-name">${esc(ct.name)}</p><p class="muted">${esc(ct.desc)}</p>
      <div class="section-label">Kolory przy twarzy</div><div class="swatches">${ct.palette.map((h) => `<i style="background:${h}"></i>`).join('')}</div>
      <div class="section-label">Raczej unikaj</div><div class="swatches small">${ct.avoid.map((h) => `<i style="background:${h}"></i>`).join('')}</div>
      <div class="actions"><button class="btn ghost small" data-act="quiz">Powtórz test</button><button class="btn ghost small" data-act="pick-season">Wybierz ręcznie</button></div>`
    : `<p class="muted">Krótki test (9 pytań) dobierze Twój typ urody spośród 12. Paleta będzie brana pod uwagę przy stylizacjach.</p>
      <div class="actions"><button class="btn primary" data-act="quiz">Zrób test</button><button class="btn ghost" data-act="pick-season">Znam swój typ</button></div>`}</div>`;

  html += `<div class="card"><h3>Lokalizacja</h3><p>${st.location ? `${esc(st.location.name)} <span class="muted small">${esc(st.location.region || '')}</span>` : '<span class="muted">Nie ustawiono</span>'}</p>
    <button class="btn ghost small" data-act="location">Zmień</button></div>`;

  html += `<div class="card"><h3>Odczuwanie temperatury</h3>
    <input type="range" min="-5" max="5" step="1" value="${st.tempOffset || 0}" data-change="temp-offset" class="range">
    <div class="row-between muted small"><span>Zwykle marznę</span><span>Zwykle mi ciepło</span></div>
    <p class="muted small">${learned ? `Z Twoich ocen aplikacja dodatkowo koryguje o ${learned > 0 ? '+' : ''}${learned.toFixed(1)}°C.` : 'Oceny „za zimno / za ciepło” będą to korygować automatycznie.'}</p></div>`;

  html += `<div class="card"><h3>Zdjęcia</h3>
    <label class="switch"><input type="checkbox" ${st.removeBg !== false ? 'checked' : ''} data-change="remove-bg"><span></span>Usuwaj tło automatycznie</label>
    ${st.removeBg !== false ? `<div class="field"><span>Jakość wycinania</span><div class="seg">${Object.entries(IMG.BG_MODELS).map(([k, m]) =>
      `<label><input type="radio" name="bg-quality" value="${k}" ${(st.bgQuality || 'good') === k ? 'checked' : ''} data-change="bg-quality"><b>${m.label}</b></label>`).join('')}</div></div>
    <p class="muted small">Działa w telefonie, bez wysyłania zdjęć. Za pierwszym razem pobiera model (${IMG.BG_MODELS[st.bgQuality || 'good'].size}), potem działa z pamięci. Dokładniejszy model lepiej łapie krawędzie i jasne ubrania, ale jedno zdjęcie trwa dłużej.</p>` : ''}</div>`;

  html += `<div class="card"><h3>Rozpoznawanie przez AI <span class="tag">opcjonalne</span></h3>
    <p class="muted small">Z kluczem API Anthropic aplikacja sama uzupełni kategorię, typ, kolory, sezony, okazje i tagi. Płacisz tylko za użycie (ułamek grosza do kilku groszy za zdjęcie). Klucz zostaje na tym urządzeniu i trafia wyłącznie do api.anthropic.com.</p>
    <div class="key-row"><input type="password" placeholder="sk-ant-…" value="${esc(st.apiKey || '')}" id="api-key" autocomplete="off"><button class="btn small" data-act="save-key">Zapisz</button></div>
    ${st.apiKey ? `<button class="link" data-act="test-key">Sprawdź klucz</button> · <button class="link" data-act="clear-key">Usuń klucz</button>` : ''}</div>`;

  html += `<div class="card"><h3>Kopia zapasowa</h3><p class="muted small">Dane są tylko na tym urządzeniu. Zrób kopię, żeby przenieść szafę na inny telefon albo jej nie stracić.</p>
    <div class="actions"><button class="btn ghost small" data-act="export">Eksportuj</button><button class="btn ghost small" data-act="import">Importuj</button></div></div>`;

  html += `<div class="card"><button class="btn danger ghost small" data-act="wipe">Usuń wszystkie dane</button></div>`;
  return html;
}

// ---------------------------------------------------------------- arkusz (bottom sheet)
function openSheet(html) {
  const sheet = $('#sheet');
  $('.sheet-content', sheet).innerHTML = html;
  sheet.classList.add('open');
  document.body.classList.add('noscroll');
}
function closeSheet() {
  $('#sheet').classList.remove('open');
  document.body.classList.remove('noscroll');
  FORM = null; QUIZ_STATE = null;
}
function setSheet(html) { $('#sheet .sheet-content').innerHTML = html; }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------------------------------------------------------------- dodawanie ubrań
async function processFile(file, onStatus) {
  const source = await IMG.fileToCanvas(file);
  let canvas = source;
  let bgRemoved = false;
  if (S.settings.removeBg !== false) {
    try {
      onStatus('Usuwam tło…');
      canvas = await IMG.removeBackground(source, (msg, p) => onStatus(msg, p), S.settings.bgQuality);
      bgRemoved = true;
    } catch (e) {
      console.warn('Usuwanie tła nie powiodło się', e);
      onStatus('Nie udało się usunąć tła — zostawiam oryginał.');
    }
  }
  const draft = {
    id: uid(), name: '', category: null, type: null,
    colors: IMG.dominantColors(canvas).map(({ hex, name }) => ({ hex, name })),
    pattern: 'gładki', seasons: [], occasions: [], warmth: 2, tags: [], favorite: false, price: null,
    createdAt: Date.now(), needsReview: false,
  };
  if (S.settings.apiKey) {
    try {
      onStatus('Rozpoznaję ubranie (Claude)…');
      applyAi(draft, await tagWithClaude(S.settings.apiKey, await IMG.canvasToJpegBase64(canvas)));
    } catch (e) {
      console.warn('AI', e);
      draft.aiError = e.message;
    }
  }
  draft.photo = bgRemoved ? await IMG.canvasToBlob(canvas, 'image/webp', 0.9) : await IMG.canvasToBlob(canvas, 'image/jpeg', 0.85);
  // oryginał zostaje, żeby można było wyciąć tło jeszcze raz albo wrócić do pełnego zdjęcia
  draft.original = bgRemoved ? await IMG.canvasToBlob(source, 'image/jpeg', 0.85) : null;
  if (!draft.name) { draft.name = defaultName(draft); draft.autoName = draft.name; }
  return draft;
}

function applyAi(d, ai) {
  d.type = ai.type || null;
  d.category = categoryOfType(ai.type) || ai.category || null;
  d.name = ai.name || '';
  d.pattern = ai.pattern || 'gładki';
  d.seasons = ai.seasons || [];
  d.occasions = ai.occasions || [];
  d.warmth = ai.warmth || DEFAULT_WARMTH[d.type] || 2;
  d.warmthTouched = true;
  d.tags = (ai.tags || []).slice(0, 8);
  if (ai.colors?.length) {
    const detected = d.colors;
    d.colors = ai.colors.slice(0, 3).map((name) => {
      const ref = colorByName(name);
      if (!ref) return null;
      const near = detected.filter((c) => deltaE(c.hex, ref.hex) < 25).sort((a, b) => deltaE(a.hex, ref.hex) - deltaE(b.hex, ref.hex))[0];
      return { name, hex: near ? near.hex : ref.hex };
    }).filter(Boolean);
  }
  d.aiTagged = true;
}

function defaultName(d) {
  const base = d.type || (d.category ? CATEGORIES[d.category].label : 'Nowa rzecz');
  return d.colors?.[0] ? `${cap(base)} (${d.colors[0].name})` : cap(base);
}

async function handleFiles(files) {
  if (!files.length) return;
  if (files.length === 1) {
    openSheet(processingHtml('Przygotowuję zdjęcie…'));
    try {
      const draft = await processFile(files[0], (msg, p) => setSheet(processingHtml(msg, p)));
      FORM = { draft, isNew: true };
      setSheet(formHtml());
    } catch (e) {
      console.error(e);
      setSheet(`<p>Nie udało się wczytać zdjęcia: ${esc(e.message)}</p><button class="btn" data-act="close-sheet">Zamknij</button>`);
    }
    return;
  }
  openSheet(processingHtml(`Przetwarzam 1 z ${files.length}…`));
  let ok = 0;
  for (let i = 0; i < files.length; i++) {
    try {
      const draft = await processFile(files[i], (msg, p) => setSheet(processingHtml(`${i + 1} z ${files.length}: ${msg}`, p)));
      draft.needsReview = !draft.aiTagged;
      delete draft.aiError;
      await saveItem(draft);
      ok++;
    } catch (e) { console.error(e); }
  }
  closeSheet();
  render();
  toast(`Dodano ${ok} ${plural(ok, 'rzecz', 'rzeczy', 'rzeczy')}${S.settings.apiKey ? '' : ' — uzupełnij ich kategorie'}.`);
}

function processingHtml(msg, p) {
  return `<div class="processing"><div class="spinner"></div><p>${esc(msg)}</p>${p != null ? `<div class="progress"><i style="width:${Math.round(p * 100)}%"></i></div>` : ''}</div>`;
}

async function saveItem(d) {
  const item = { ...d };
  delete item.aiError; delete item.warmthTouched; delete item.colorPicker; delete item.autoName;
  await db.put('items', item);
  const idx = S.items.findIndex((i) => i.id === item.id);
  if (idx >= 0) S.items[idx] = item; else S.items.unshift(item);
  S.today.result = null;
}

// ---------------------------------------------------------------- formularz rzeczy
function formHtml() {
  const d = FORM.draft;
  const cat = d.category;
  const { stats } = itemStats(S.outfits);
  const st = stats.get(d.id);
  let info = '';
  if (!FORM.isNew) {
    const parts = [];
    parts.push(st?.worn ? `Noszone ${st.worn} ${plural(st.worn, 'raz', 'razy', 'razy')}` : 'Jeszcze nienoszone');
    if (st?.lastWorn) { const n = daysBetween(st.lastWorn, todayISO()); parts.push(n === 0 ? 'dziś' : `ostatnio ${n} ${plural(n, 'dzień', 'dni', 'dni')} temu`); }
    if (d.price > 0) parts.push(`${(d.price / Math.max(1, st?.worn || 0)).toFixed(2)} zł za wyjście`);
    const withIds = st ? [...st.with.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => byId(id)).filter(Boolean) : [];
    const fit = S.settings.colorType && d.colors?.[0] && ['top', 'knit', 'dress'].includes(d.category) ? paletteFit(d.colors[0].hex, S.settings.colorType) : 0;
    info = `<div class="item-info"><p>${esc(parts.join(' · '))}</p>
      ${fit > 0 ? `<p class="ok-note">✓ Kolor z Twojej palety</p>` : fit < 0 ? `<p class="warn-note">Ten kolor Twój typ raczej nosi z dala od twarzy</p>` : ''}
      ${withIds.length ? `<div class="section-label">Najczęściej razem z</div><div class="mini-thumbs">${withIds.map((i) => `<img src="${photoUrl(i)}" alt="${esc(i.name)}" title="${esc(i.name)}">`).join('')}</div>` : ''}
      <div class="actions"><button class="btn small" data-act="style-with" data-id="${d.id}">Stylizacja z tą rzeczą</button></div></div>`;
  }
  const photo = d.photo ? `<img src="${FORM.previewUrl || (FORM.previewUrl = URL.createObjectURL(d.photo))}" alt="">` : '';
  return `<form id="item-form" class="item-form" onsubmit="return false">
    <div class="form-photo">${photo}</div>
    ${photoTools(d)}
    ${d.aiError ? `<p class="warn-note">AI nie zadziałało (${esc(d.aiError)}). Uzupełnij ręcznie.</p>` : ''}
    ${info}
    <label class="field"><span>Nazwa</span><input name="name" value="${esc(d.name)}" placeholder="np. Granatowy sweter"></label>

    <div class="field"><span>Kategoria</span><div class="chips wrap">${Object.entries(CATEGORIES).map(([k, c]) =>
      `<label class="chip-radio"><input type="radio" name="category" value="${k}" ${cat === k ? 'checked' : ''} data-change="form-cat"><b>${esc(c.label)}</b></label>`).join('')}</div></div>

    ${cat ? `<div class="field"><span>Typ</span><div class="chips wrap">${CATEGORIES[cat].types.map((t) =>
      `<label class="chip-radio"><input type="radio" name="type" value="${esc(t)}" ${d.type === t ? 'checked' : ''} data-change="form-type"><b>${esc(t)}</b></label>`).join('')}</div></div>` : ''}

    <div class="field"><span>Kolory</span><div class="color-edit">
      ${(d.colors || []).map((c, i) => `<span class="color-pill"><i style="background:${c.hex}"></i>${esc(c.name)}<button type="button" data-act="form-color-del" data-i="${i}" aria-label="Usuń">×</button></span>`).join('')}
      ${(d.colors || []).length < 3 ? `<button type="button" class="chip" data-act="form-color-add">+ kolor</button>` : ''}
    </div>
    ${FORM.colorPicker ? `<div class="color-picker">${NAMED_COLORS.map((c) => `<button type="button" data-act="form-color-pick" data-name="${esc(c.name)}" title="${esc(c.name)}"><i style="background:${c.hex}"></i><small>${esc(c.name)}</small></button>`).join('')}</div>` : ''}
    </div>

    <label class="field"><span>Wzór</span><select name="pattern">${PATTERNS.map((p) => `<option ${d.pattern === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>

    <div class="field"><span>Sezony <small class="muted">(puste = cały rok)</small></span><div class="chips wrap">${Object.entries(SEASON_LABELS).map(([k, v]) =>
      `<label class="chip-radio"><input type="checkbox" name="seasons" value="${k}" ${d.seasons?.includes(k) ? 'checked' : ''}><b>${v}</b></label>`).join('')}</div></div>

    <div class="field"><span>Okazje <small class="muted">(puste = każda)</small></span><div class="chips wrap">${Object.entries(OCCASIONS).map(([k, v]) =>
      `<label class="chip-radio"><input type="checkbox" name="occasions" value="${k}" ${d.occasions?.includes(k) ? 'checked' : ''}><b>${esc(v)}</b></label>`).join('')}</div></div>

    <div class="field"><span>Jak ciepłe? <small class="muted" id="warmth-label">${WARMTH_LABELS[d.warmth] || ''}</small></span><div class="seg warmth">${[1, 2, 3, 4, 5].map((w) =>
      `<label><input type="radio" name="warmth" value="${w}" ${d.warmth === w ? 'checked' : ''} data-change="form-warmth"><b>${w}</b></label>`).join('')}</div></div>

    <label class="field"><span>Tagi <small class="muted">(po przecinku)</small></span><input name="tags" value="${esc((d.tags || []).join(', '))}" placeholder="np. wełna, oversize, nieprzemakalne"></label>
    <div class="two">
      <label class="field"><span>Cena (zł)</span><input name="price" type="number" inputmode="decimal" min="0" step="1" value="${d.price ?? ''}"></label>
      <label class="switch inline"><input type="checkbox" name="favorite" ${d.favorite ? 'checked' : ''}><span></span>Ulubione</label>
    </div>
    <div class="actions sticky-sheet">
      ${FORM.isNew ? `<button type="button" class="btn ghost" data-act="close-sheet">Anuluj</button>` : `<button type="button" class="btn danger ghost" data-act="del-item" data-id="${d.id}">Usuń</button>`}
      <button type="button" class="btn primary" data-act="save-item">Zapisz</button>
    </div>
  </form>`;
}

// Wycięte zdjęcia są w PNG/WebP, oryginały w JPEG.
const isCutout = (d) => !!d.photo && d.photo.type !== 'image/jpeg';

function photoTools(d) {
  const src = d.original || (isCutout(d) ? null : d.photo);
  if (!src) return '';
  const btns = [`<button type="button" class="chip" data-act="recut">✂︎ ${isCutout(d) ? `Wytnij tło jeszcze raz (${IMG.BG_MODELS[nextQuality()].label.toLowerCase()})` : 'Wytnij tło'}</button>`];
  if (d.original && isCutout(d)) btns.push(`<button type="button" class="chip" data-act="use-original">Użyj oryginału</button>`);
  return `<div class="photo-tools">${btns.join('')}</div>`;
}

// Przy ponownym wycinaniu bierzemy model o stopień dokładniejszy niż w ustawieniach.
function nextQuality() {
  const keys = Object.keys(IMG.BG_MODELS);
  const i = keys.indexOf(S.settings.bgQuality || 'good');
  return keys[Math.min(keys.length - 1, Math.max(0, i) + 1)];
}

async function recut(d) {
  const src = d.original || d.photo;
  const quality = isCutout(d) ? nextQuality() : S.settings.bgQuality;
  const view = FORM;
  setSheet(processingHtml('Usuwam tło…'));
  try {
    const canvas = await IMG.removeBackground(await IMG.blobToCanvas(src), (msg, p) => { if (FORM === view) setSheet(processingHtml(msg, p)); }, quality);
    if (FORM !== view) return;
    if (!d.original) d.original = src;
    d.photo = await IMG.canvasToBlob(canvas, 'image/webp', 0.9);
    if (FORM.isNew && !d.aiTagged) d.colors = IMG.dominantColors(canvas).map(({ hex, name }) => ({ hex, name }));
  } catch (e) {
    console.warn(e);
    toast('Nie udało się usunąć tła.');
  }
  if (FORM !== view) return;
  if (FORM.previewUrl) { URL.revokeObjectURL(FORM.previewUrl); FORM.previewUrl = null; }
  setSheet(formHtml());
}

function readForm() {
  const f = $('#item-form');
  if (!f || !FORM) return;
  const d = FORM.draft;
  const fd = new FormData(f);
  d.name = (fd.get('name') || '').trim();
  d.category = fd.get('category') || d.category;
  d.type = fd.get('type') || (CATEGORIES[d.category]?.types.includes(d.type) ? d.type : null);
  d.pattern = fd.get('pattern') || 'gładki';
  d.seasons = fd.getAll('seasons');
  d.occasions = fd.getAll('occasions');
  d.warmth = Number(fd.get('warmth')) || d.warmth || 2;
  d.tags = (fd.get('tags') || '').split(',').map((t) => t.trim()).filter(Boolean);
  const p = parseFloat(fd.get('price'));
  d.price = Number.isFinite(p) && p > 0 ? p : null;
  d.favorite = fd.get('favorite') === 'on';
}

function rerenderForm() {
  const d = FORM.draft;
  // nazwa wygenerowana automatycznie nadąża za zmianą kategorii/typu/koloru
  if (d.autoName && d.name === d.autoName) { d.name = defaultName(d); d.autoName = d.name; }
  const scroller = $('#sheet .sheet-panel');
  const top = scroller.scrollTop;
  setSheet(formHtml());
  scroller.scrollTop = top;
}

function openItem(id) {
  const it = byId(id);
  if (!it) return;
  FORM = { draft: { ...it, colors: (it.colors || []).map((c) => ({ ...c })), seasons: [...(it.seasons || [])], occasions: [...(it.occasions || [])], tags: [...(it.tags || [])], warmthTouched: true }, isNew: false };
  openSheet(formHtml());
}

// ---------------------------------------------------------------- akcje w stylizacji
function openSlotSheet(slot, id) {
  const it = byId(id);
  const locked = S.today.locked[slot] === id;
  const removable = ['mid', 'outer', 'shoes', 'scarf', 'hat'].includes(slot);
  openSheet(`<div class="slot-sheet"><img src="${photoUrl(it)}" alt=""><h2>${esc(it.name)}</h2>
    <div class="list-actions">
      <button data-act="lock" data-slot="${slot}" data-id="${id}">${locked ? 'Odblokuj' : 'Zostaw w każdej propozycji'}<small>${locked ? 'Kolejne propozycje mogą to zmienić' : 'Inne elementy będą się zmieniać, ten zostaje'}</small></button>
      <button data-act="swap" data-slot="${slot}" data-id="${id}">Zamień na coś innego<small>Reszta zestawu zostaje</small></button>
      <button data-act="pick" data-slot="${slot}">Wybierz z szafy<small>${esc(SLOT_LABELS[slot])}: pokaż wszystkie pasujące</small></button>
      ${removable ? `<button data-act="remove-slot" data-slot="${slot}">Bez tego elementu</button>` : ''}
      <button data-act="item" data-id="${id}">Szczegóły rzeczy</button>
    </div></div>`);
}

function lockCurrentExcept(slot) {
  const r = S.today.result;
  if (!r?.slots) return;
  for (const [s, id] of Object.entries(r.slots)) if (s !== slot) S.today.locked[s] = id;
}

function openPicker(slot) {
  const items = S.items.filter((i) => fitsSlot(i, slot));
  openSheet(`<h2>${esc(SLOT_LABELS[slot])}</h2>${items.length ? `<div class="grid picker">${items.map((i) =>
    `<button class="item-card" data-act="picked" data-slot="${slot}" data-id="${i.id}"><div class="ph"><img src="${photoUrl(i)}" alt=""></div><div class="meta"><span class="name">${esc(i.name)}</span></div></button>`).join('')}</div>`
    : `<p class="muted">Nie masz jeszcze rzeczy w tej kategorii.</p>`}`);
}

function openSlotMenu() {
  openSheet(`<h2>Co chcesz wybrać?</h2><div class="list-actions">${Object.entries(SLOT_LABELS).map(([s, label]) => {
    const n = S.items.filter((i) => fitsSlot(i, s)).length;
    return n ? `<button data-act="pick" data-slot="${s}">${esc(label)}<small>${n} ${plural(n, 'rzecz', 'rzeczy', 'rzeczy')}</small></button>` : '';
  }).join('')}</div>`);
}

function styleWith(id) {
  const it = byId(id);
  const slot = slotOf(it);
  if (!slot) { toast('Tej rzeczy nie da się jeszcze użyć w stylizacji — ustaw kategorię.'); return; }
  closeSheet();
  resetGenerator();
  S.today.locked = { [slot]: id };
  S.today.editing = true;
  S.view = 'today';
  render();
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- test kolorystyczny
function quizHtml() {
  const q = QUIZ_STATE;
  if (q.i < QUIZ.length) {
    const item = QUIZ[q.i];
    return `<div class="quiz"><div class="progress"><i style="width:${(q.i / QUIZ.length) * 100}%"></i></div>
      <p class="eyebrow">Pytanie ${q.i + 1} z ${QUIZ.length}</p><h2>${esc(item.q)}</h2>
      <div class="list-actions">${item.a.map((a, ai) => `<button data-act="quiz-answer" data-a="${ai}">${esc(a.t)}</button>`).join('')}</div>
      ${q.i > 0 ? `<button class="link" data-act="quiz-back">← Wstecz</button>` : ''}
      <p class="muted small">Najlepiej odpowiadać bez makijażu, w świetle dziennym.</p></div>`;
  }
  const res = scoreQuiz(q.answers);
  q.result = res;
  const s = SEASONS[res.key];
  return `<div class="quiz result"><p class="eyebrow">Twój typ kolorystyczny</p><h2>${esc(s.name)}</h2><p>${esc(s.desc)}</p>
    <div class="swatches">${s.palette.map((h) => `<i style="background:${h}"></i>`).join('')}</div>
    <p class="muted small">Blisko też: ${res.alternatives.map((k) => SEASONS[k].name).join(', ')}. Jeśli wynik nie pasuje, wybierz typ ręcznie.</p>
    <div class="actions"><button class="btn ghost" data-act="pick-season">Wybierz inny</button><button class="btn primary" data-act="quiz-save">Zapisz</button></div></div>`;
}

function seasonPickerHtml() {
  return `<h2>Wybierz typ kolorystyczny</h2><div class="season-grid">${Object.entries(SEASONS).map(([k, s]) =>
    `<button class="season-opt ${S.settings.colorType === k ? 'on' : ''}" data-act="set-season" data-k="${k}"><b>${esc(s.name)}</b><span class="swatches tiny">${s.palette.slice(0, 6).map((h) => `<i style="background:${h}"></i>`).join('')}</span></button>`).join('')}</div>`;
}

// ---------------------------------------------------------------- lokalizacja
function locationHtml(results = [], msg = '') {
  return `<h2>Lokalizacja</h2>
    <button class="btn ghost full" data-act="loc-gps">📍 Użyj mojej lokalizacji</button>
    <div class="key-row"><input id="city" type="search" placeholder="Wpisz miasto, np. Kraków" enterkeyhint="search"><button class="btn small" data-act="loc-search">Szukaj</button></div>
    ${msg ? `<p class="muted">${esc(msg)}</p>` : ''}
    <div class="list-actions">${results.map((r, i) => `<button data-act="loc-pick" data-i="${i}">${esc(r.name)}<small>${esc(r.region)}</small></button>`).join('')}</div>`;
}
let LOC_RESULTS = [];

async function setLocation(loc) {
  S.settings.location = loc;
  await saveSettings();
  closeSheet();
  toast(`Lokalizacja: ${loc.name}`);
  await loadWeather(true);
  render();
}

// ---------------------------------------------------------------- kopia zapasowa
async function exportData() {
  toast('Przygotowuję kopię…');
  const items = await Promise.all(S.items.map(async (i) => ({
    ...i,
    photo: i.photo ? await IMG.blobToDataUrl(i.photo) : null,
    original: i.original ? await IMG.blobToDataUrl(i.original) : null,
  })));
  const settings = { ...S.settings, apiKey: '' };
  const data = { app: 'szafa', version: 1, exportedAt: new Date().toISOString(), items, outfits: S.outfits, settings };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const name = `szafa-kopia-${todayISO()}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Kopia szafy' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'szafa' || !Array.isArray(data.items)) throw new Error('To nie jest kopia tej aplikacji.');
    if (!confirm(`Zaimportować ${data.items.length} rzeczy i ${data.outfits?.length || 0} zestawów? Obecne dane zostaną zastąpione.`)) return;
    await db.clear('items'); await db.clear('outfits');
    for (const i of data.items) {
      const photo = i.photo ? await IMG.dataUrlToBlob(i.photo) : null;
      const original = i.original ? await IMG.dataUrlToBlob(i.original) : null;
      await db.put('items', { ...i, photo, original });
    }
    for (const o of data.outfits || []) await db.put('outfits', o);
    const keepKey = S.settings.apiKey;
    S.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}), apiKey: keepKey };
    await saveSettings();
    location.reload();
  } catch (e) { toast('Import nie powiódł się: ' + e.message); }
}

// ---------------------------------------------------------------- akcje
const ACTIONS = {
  go: (el) => { S.view = el.dataset.view; render(); window.scrollTo(0, 0); },
  nav: (el) => { S.view = el.dataset.view; if (S.view === 'today') S.today.result = S.today.result; render(); window.scrollTo(0, 0); },
  'close-sheet': () => closeSheet(),
  add: () => $('#file-input').click(),

  day: (el) => { S.today.dayIdx = Number(el.dataset.i); S.today.editing = false; resetGenerator(); render(); },
  occasion: (el) => { S.today.occasion = el.dataset.k; S.settings.lastOccasion = el.dataset.k; saveSettings(); resetGenerator({ keepLocks: true }); render(); },
  shuffle: () => { S.today.result = null; render(); },
  wear: async () => {
    const r = S.today.result; const day = currentDay();
    if (!r?.slots) return;
    const existing = S.outfits.find((o) => o.date === day.date);
    const o = existing ? { ...existing } : { id: uid(), date: day.date, createdAt: Date.now() };
    Object.assign(o, {
      itemIds: Object.values(r.slots), slots: { ...r.slots }, occasion: S.today.occasion, t: r.t, rating: null, reasons: [],
      weather: day.fallback ? null : { code: day.code, tMax: day.tMax, tMin: day.tMin, precipProb: day.precipProb },
      reasonsText: r.reasons,
    });
    await db.put('outfits', o);
    S.outfits = [...S.outfits.filter((x) => x.id !== o.id), o];
    S.today.editing = false;
    resetGenerator();
    render();
    toast('Zapisane. Później oceń, jak się w tym czułeś/aś.');
  },
  'edit-outfit': () => { S.today.editing = true; resetGenerator(); render(); },
  'cancel-edit': () => { S.today.editing = false; resetGenerator(); render(); },
  rate: async (el) => {
    const o = S.outfits.find((x) => x.id === el.dataset.id);
    o.rating = o.rating === el.dataset.val ? null : el.dataset.val;
    if (o.rating === 'super' || !o.rating) o.reasons = [];
    await db.put('outfits', o);
    refreshAfterRating(o);
  },
  'rate-reason': async (el) => {
    const o = S.outfits.find((x) => x.id === el.dataset.id);
    const v = el.dataset.val;
    o.reasons = o.reasons?.includes(v) ? o.reasons.filter((x) => x !== v) : [...(o.reasons || []), v];
    if (v === 'cold') o.reasons = o.reasons.filter((x) => x !== 'warm' || !o.reasons.includes('cold'));
    if (v === 'warm') o.reasons = o.reasons.filter((x) => x !== 'cold' || !o.reasons.includes('warm'));
    await db.put('outfits', o);
    refreshAfterRating(o);
  },
  slot: (el) => openSlotSheet(el.dataset.slot, el.dataset.id),
  lock: (el) => {
    const { slot, id } = el.dataset;
    if (S.today.locked[slot] === id) delete S.today.locked[slot]; else S.today.locked[slot] = id;
    closeSheet(); render();
  },
  swap: (el) => {
    const { slot, id } = el.dataset;
    lockCurrentExcept(slot);
    delete S.today.locked[slot];
    S.today.banned.add(id);
    closeSheet(); S.today.result = null; render();
  },
  'remove-slot': (el) => {
    delete S.today.result.slots[el.dataset.slot];
    delete S.today.locked[el.dataset.slot];
    closeSheet(); render();
  },
  pick: (el) => openPicker(el.dataset.slot),
  'pick-slot-menu': () => openSlotMenu(),
  picked: (el) => {
    const { slot, id } = el.dataset;
    lockCurrentExcept(slot);
    if (slot === 'dress') { delete S.today.locked.top; delete S.today.locked.bottom; delete S.today.locked.mid; }
    if (slot === 'top' || slot === 'bottom') delete S.today.locked.dress;
    S.today.locked[slot] = id;
    S.today.banned.delete(id);
    closeSheet(); S.today.result = null; render();
  },
  'style-with': (el) => styleWith(el.dataset.id),

  item: (el) => openItem(el.dataset.id),
  outfit: (el) => openOutfit(el.dataset.id),
  'del-outfit': async (el) => {
    if (!confirm('Usunąć ten zestaw z historii?')) return;
    await db.del('outfits', el.dataset.id);
    S.outfits = S.outfits.filter((o) => o.id !== el.dataset.id);
    closeSheet(); render();
  },
  'ward-tab': (el) => { S.ward.tab = el.dataset.t; render(); },
  'ward-cat': (el) => { S.ward.cat = el.dataset.c; render(); },
  review: () => { const it = S.items.find((i) => i.needsReview || !i.category); if (it) openItem(it.id); },

  'form-color-del': (el) => { readForm(); FORM.draft.colors.splice(Number(el.dataset.i), 1); rerenderForm(); },
  'form-color-add': () => { readForm(); FORM.colorPicker = !FORM.colorPicker; rerenderForm(); },
  'form-color-pick': (el) => {
    readForm();
    const c = colorByName(el.dataset.name);
    if (!FORM.draft.colors.some((x) => x.name === c.name)) FORM.draft.colors.push({ name: c.name, hex: c.hex });
    FORM.colorPicker = false; rerenderForm();
  },
  'save-item': async () => {
    readForm();
    const d = FORM.draft;
    if (!d.category) { toast('Wybierz kategorię.'); return; }
    if (!d.name) d.name = defaultName(d);
    d.needsReview = false;
    if (FORM.previewUrl) URL.revokeObjectURL(FORM.previewUrl);
    const wasNew = FORM.isNew;
    await saveItem(d);
    closeSheet(); render();
    toast(wasNew ? 'Dodano do szafy.' : 'Zapisano zmiany.');
    // kolejna rzecz do uzupełnienia
    if (!wasNew) { const next = S.items.find((i) => i.needsReview || !i.category); if (next) setTimeout(() => openItem(next.id), 350); }
  },
  recut: () => { readForm(); recut(FORM.draft); },
  'use-original': () => {
    readForm();
    FORM.draft.photo = FORM.draft.original;
    if (FORM.previewUrl) { URL.revokeObjectURL(FORM.previewUrl); FORM.previewUrl = null; }
    rerenderForm();
  },
  'del-item': async (el) => {
    if (!confirm('Usunąć tę rzecz z szafy? Zestawy w historii zostaną, ale bez tej rzeczy.')) return;
    await db.del('items', el.dataset.id);
    S.items = S.items.filter((i) => i.id !== el.dataset.id);
    resetGenerator();
    closeSheet(); render();
  },

  quiz: () => { QUIZ_STATE = { i: 0, answers: [] }; openSheet(quizHtml()); },
  'quiz-answer': (el) => { QUIZ_STATE.answers[QUIZ_STATE.i] = Number(el.dataset.a); QUIZ_STATE.i++; setSheet(quizHtml()); },
  'quiz-back': () => { QUIZ_STATE.i = Math.max(0, QUIZ_STATE.i - 1); setSheet(quizHtml()); },
  'quiz-save': async () => {
    S.settings.colorType = QUIZ_STATE.result.key;
    S.settings.quizAnswers = QUIZ_STATE.answers;
    await saveSettings(); closeSheet(); resetGenerator({ keepLocks: true }); render();
    toast(`Zapisano typ: ${SEASONS[S.settings.colorType].name}`);
  },
  'pick-season': () => openSheet(seasonPickerHtml()),
  'set-season': async (el) => { S.settings.colorType = el.dataset.k; await saveSettings(); closeSheet(); resetGenerator({ keepLocks: true }); render(); },

  location: () => { LOC_RESULTS = []; openSheet(locationHtml()); setTimeout(() => $('#city')?.focus(), 300); },
  'loc-search': async () => {
    const q = $('#city').value.trim();
    if (!q) return;
    try { LOC_RESULTS = await W.searchCity(q); setSheet(locationHtml(LOC_RESULTS, LOC_RESULTS.length ? '' : 'Nic nie znaleziono.')); }
    catch (e) { setSheet(locationHtml([], e.message)); }
  },
  'loc-pick': (el) => setLocation(LOC_RESULTS[Number(el.dataset.i)]),
  'loc-gps': async () => {
    try { setSheet(locationHtml([], 'Sprawdzam lokalizację…')); await setLocation(await W.currentPosition()); }
    catch { setSheet(locationHtml([], 'Brak dostępu do lokalizacji. Wpisz miasto ręcznie.')); }
  },

  'save-key': async () => {
    S.settings.apiKey = $('#api-key').value.trim();
    await saveSettings(); render();
    toast(S.settings.apiKey ? 'Klucz zapisany na tym urządzeniu.' : 'Klucz usunięty.');
  },
  'clear-key': async () => { S.settings.apiKey = ''; await saveSettings(); render(); toast('Klucz usunięty.'); },
  'test-key': async () => {
    toast('Sprawdzam…');
    try { await testKey(S.settings.apiKey); toast('Klucz działa ✓'); } catch (e) { toast('Klucz nie działa: ' + (e.message || e)); }
  },
  export: () => exportData(),
  import: () => $('#import-input').click(),
  wipe: async () => {
    if (!confirm('Na pewno usunąć całą szafę, historię i ustawienia z tego urządzenia? Tego nie da się cofnąć.')) return;
    await db.clear('items'); await db.clear('outfits'); await db.clear('kv');
    location.reload();
  },
};

function refreshAfterRating(o) {
  S.today.result = null;
  if ($('#sheet').classList.contains('open')) openOutfit(o.id);
  render();
}

const CHANGES = {
  'ward-sort': (el) => { S.ward.sort = el.value; $('#grid').innerHTML = gridHtml(); },
  'temp-offset': async (el) => { S.settings.tempOffset = Number(el.value); await saveSettings(); resetGenerator({ keepLocks: true }); render(); },
  'remove-bg': async (el) => { S.settings.removeBg = el.checked; await saveSettings(); render(); },
  'bg-quality': async (el) => { S.settings.bgQuality = el.value; await saveSettings(); render(); },
  'form-cat': (el) => {
    readForm();
    FORM.draft.category = el.value;
    if (!CATEGORIES[el.value].types.includes(FORM.draft.type)) FORM.draft.type = null;
    rerenderForm();
  },
  'form-type': (el) => {
    readForm();
    if (!FORM.draft.warmthTouched && DEFAULT_WARMTH[el.value]) FORM.draft.warmth = DEFAULT_WARMTH[el.value] || FORM.draft.warmth;
    rerenderForm();
  },
  'form-warmth': (el) => { FORM.draft.warmthTouched = true; $('#warmth-label').textContent = WARMTH_LABELS[Number(el.value)]; },
};

const INPUTS = {
  'ward-q': (el) => {
    S.ward.q = el.value;
    $('#grid').innerHTML = gridHtml();
    const c = $('#ward-count'); if (c) c.textContent = `${filteredItems().length} pozycji`;
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el) CHANGES[el.dataset.change]?.(el, e);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (el) INPUTS[el.dataset.input]?.(el, e);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'city') ACTIONS['loc-search']();
  if (e.key === 'Escape' && $('#sheet').classList.contains('open')) closeSheet();
});
$('#file-input').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; handleFiles(files); });
$('#import-input').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importData(f); });

// ---------------------------------------------------------------- ikony
const ICONS = {
  hanger: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M32 22v-3a5 5 0 1 0-5-5"/><path d="M32 22 7 42a3 3 0 0 0 2 5h46a3 3 0 0 0 2-5L32 22z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1zm2 0h6V8a3 3 0 0 0-6 0v2z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
};

init();
