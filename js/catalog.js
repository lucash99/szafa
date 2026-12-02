// Słowniki: kategorie, typy ubrań, sezony, okazje.

export const CATEGORIES = {
  top: { label: 'Góra', plural: 'Góry', types: ['T-shirt', 'koszula', 'bluzka', 'top', 'polo', 'longsleeve'] },
  knit: { label: 'Sweter / bluza', plural: 'Swetry i bluzy', types: ['sweter', 'bluza', 'kardigan', 'golf'] },
  bottom: { label: 'Dół', plural: 'Doły', types: ['jeansy', 'spodnie', 'chinosy', 'spódnica', 'szorty', 'legginsy', 'dresy'] },
  dress: { label: 'Sukienka', plural: 'Sukienki i kombinezony', types: ['sukienka', 'kombinezon'] },
  outer: { label: 'Okrycie', plural: 'Kurtki i płaszcze', types: ['kurtka', 'płaszcz', 'puchówka', 'parka', 'trencz', 'marynarka', 'kamizelka'] },
  shoes: { label: 'Buty', plural: 'Buty', types: ['sneakersy', 'półbuty', 'mokasyny', 'botki', 'kozaki', 'sandały', 'szpilki', 'sportowe'] },
  accessory: { label: 'Dodatek', plural: 'Dodatki', types: ['szalik', 'czapka', 'rękawiczki', 'torebka', 'pasek', 'okulary', 'biżuteria'] },
};

export const ALL_TYPES = Object.values(CATEGORIES).flatMap((c) => c.types);

export function categoryOfType(type) {
  for (const [key, c] of Object.entries(CATEGORIES)) if (c.types.includes(type)) return key;
  return null;
}

// Domyślne „ciepło” (1 = bardzo lekkie, 5 = bardzo ciepłe) dla typu.
export const DEFAULT_WARMTH = {
  'T-shirt': 1, top: 1, polo: 1, bluzka: 1, koszula: 2, longsleeve: 2,
  sweter: 3, bluza: 3, kardigan: 2, golf: 3,
  jeansy: 2, spodnie: 2, chinosy: 2, spódnica: 1, szorty: 1, legginsy: 2, dresy: 2,
  sukienka: 2, kombinezon: 2,
  kurtka: 3, płaszcz: 4, puchówka: 5, parka: 5, trencz: 3, marynarka: 2, kamizelka: 2,
  sneakersy: 2, półbuty: 2, mokasyny: 2, botki: 3, kozaki: 4, sandały: 1, szpilki: 1, sportowe: 2,
  szalik: 3, czapka: 3, rękawiczki: 3, torebka: 0, pasek: 0, okulary: 0, biżuteria: 0,
};

export const SEASON_LABELS = { spring: 'wiosna', summer: 'lato', autumn: 'jesień', winter: 'zima' };

export const OCCASIONS = {
  casual: 'Na co dzień',
  work: 'Praca',
  formal: 'Elegancko',
  date: 'Randka / wyjście',
  sport: 'Sport',
  home: 'Dom / luz',
};

export const PATTERNS = ['gładki', 'paski', 'kratka', 'kwiaty', 'grochy', 'print', 'inny'];

export const WARMTH_LABELS = ['', 'bardzo lekkie', 'lekkie', 'średnie', 'ciepłe', 'bardzo ciepłe'];

export function seasonForDate(d = new Date()) {
  const m = d.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}
