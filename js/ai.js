// Opcjonalne rozpoznawanie ubrań przez Claude (wymaga własnego klucza API).
// Klucz jest trzymany tylko na tym urządzeniu i wysyłany wyłącznie do api.anthropic.com.
import { ALL_TYPES, CATEGORIES, OCCASIONS, PATTERNS } from './catalog.js';
import { NAMED_COLORS } from './colors.js';

const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1';
const MODEL = 'claude-opus-5-5';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'category', 'type', 'colors', 'pattern', 'seasons', 'occasions', 'warmth', 'tags'],
  properties: {
    name: { type: 'string', description: 'Krótka nazwa po polsku, np. „Granatowy sweter z golfem”' },
    category: { type: 'string', enum: Object.keys(CATEGORIES) },
    type: { type: 'string', enum: ALL_TYPES },
    colors: { type: 'array', items: { type: 'string', enum: NAMED_COLORS.map((c) => c.name) }, description: '1–3 główne kolory, od dominującego' },
    pattern: { type: 'string', enum: PATTERNS },
    seasons: { type: 'array', items: { type: 'string', enum: ['spring', 'summer', 'autumn', 'winter'] } },
    occasions: { type: 'array', items: { type: 'string', enum: Object.keys(OCCASIONS) } },
    warmth: { type: 'integer', enum: [1, 2, 3, 4, 5], description: '1 = bardzo lekkie, 5 = bardzo ciepłe' },
    tags: { type: 'array', items: { type: 'string' }, description: '2–6 krótkich tagów po polsku: materiał, krój, detale' },
  },
};

const PROMPT = `Na zdjęciu jest jedna rzecz z mojej szafy. Opisz ją do katalogu ubrań.
Kategorie: top = koszulki/koszule/bluzki, knit = swetry/bluzy/kardigany, bottom = spodnie/spódnice/szorty, dress = sukienki/kombinezony, outer = kurtki/płaszcze/marynarki, shoes = buty, accessory = dodatki.
Sezony i okazje wybierz realistycznie (rzecz może pasować do kilku). Ciepło oceń dla tej konkretnej rzeczy (gruby wełniany sweter = 4, cienki T-shirt = 1).`;

let sdk;

export async function tagWithClaude(apiKey, jpegBase64) {
  if (!sdk) sdk = (await import(SDK_URL)).default;
  const client = new sdk({ apiKey, dangerouslyAllowBrowser: true });
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: PROMPT },
      ],
    }],
  });
  if (res.stop_reason === 'refusal') throw new Error('Model odmówił opisania zdjęcia.');
  if (res.stop_reason === 'max_tokens') throw new Error('Odpowiedź została ucięta.');
  const text = res.content.find((b) => b.type === 'text')?.text;
  if (!text) throw new Error('Pusta odpowiedź modelu.');
  return JSON.parse(text);
}

export async function testKey(apiKey) {
  if (!sdk) sdk = (await import(SDK_URL)).default;
  const client = new sdk({ apiKey, dangerouslyAllowBrowser: true });
  await client.models.retrieve(MODEL);
  return true;
}
