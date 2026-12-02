// Pogoda z Open-Meteo (darmowe, bez klucza).

const CODES = {
  0: ['bezchmurnie', '☀️'], 1: ['przeważnie słonecznie', '🌤️'], 2: ['częściowe zachmurzenie', '⛅'], 3: ['pochmurno', '☁️'],
  45: ['mgła', '🌫️'], 48: ['szadź, mgła', '🌫️'],
  51: ['lekka mżawka', '🌦️'], 53: ['mżawka', '🌦️'], 55: ['gęsta mżawka', '🌧️'], 56: ['marznąca mżawka', '🌧️'], 57: ['marznąca mżawka', '🌧️'],
  61: ['słaby deszcz', '🌦️'], 63: ['deszcz', '🌧️'], 65: ['ulewa', '🌧️'], 66: ['marznący deszcz', '🌧️'], 67: ['marznący deszcz', '🌧️'],
  71: ['słaby śnieg', '🌨️'], 73: ['śnieg', '🌨️'], 75: ['intensywny śnieg', '❄️'], 77: ['ziarna śniegu', '🌨️'],
  80: ['przelotny deszcz', '🌦️'], 81: ['przelotne opady', '🌧️'], 82: ['gwałtowne ulewy', '⛈️'],
  85: ['przelotny śnieg', '🌨️'], 86: ['śnieżyce', '❄️'], 95: ['burza', '⛈️'], 96: ['burza z gradem', '⛈️'], 99: ['burza z gradem', '⛈️'],
};

export function describe(code) { return CODES[code] || ['—', '🌡️']; }

export async function searchCity(name) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=6&language=pl&format=json`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('Nie udało się wyszukać miejscowości');
  const j = await r.json();
  return (j.results || []).map((p) => ({
    name: p.name, lat: p.latitude, lon: p.longitude,
    region: [p.admin1, p.country].filter(Boolean).join(', '),
  }));
}

export function currentPosition() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Brak geolokalizacji'));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ name: 'Moja lokalizacja', lat: p.coords.latitude, lon: p.coords.longitude, region: '' }),
      (e) => rej(e), { timeout: 10000, maximumAge: 3600_000 },
    );
  });
}

export async function forecast(loc) {
  const params = new URLSearchParams({
    latitude: loc.lat, longitude: loc.lon, timezone: 'auto', forecast_days: '7',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max',
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!r.ok) throw new Error('Nie udało się pobrać prognozy');
  const j = await r.json();
  const d = j.daily;
  return d.time.map((date, i) => ({
    date,
    code: d.weather_code[i],
    tMax: d.temperature_2m_max[i], tMin: d.temperature_2m_min[i],
    feelsMax: d.apparent_temperature_max[i], feelsMin: d.apparent_temperature_min[i],
    precipProb: d.precipitation_probability_max[i] ?? 0,
    precip: d.precipitation_sum[i] ?? 0,
    wind: d.wind_speed_10m_max[i] ?? 0,
  }));
}

// Temperatura „do ubierania”: bliżej maksimum, bo większość dnia jest się na zewnątrz w dzień.
export function dressTemp(day) {
  return Math.round((0.6 * day.feelsMax + 0.4 * day.feelsMin) * 10) / 10;
}
