// NovaFit tarpininkas (Cloudflare Worker)
// Laiko DI raktus slaptai ir saugo biudžetą limitais.
// Raktai: Cloudflare → Settings → Variables and Secrets.
//   Apvilkimui naudojamas Replicate (REPLICATE_API_TOKEN). Nexos apvilkimui – tik jei TRYON_PROVIDER = nexos
//   (2026-12-01: Nexos „GPT Image 2“ per edits neveikia – „Model not supported by this endpoint“).
//   Nexos raktas: NEXOS_API_KEY (Secret) – bus naudojamas stilistui.
//     NEXOS_IMAGE_MODEL (Text) – nebūtinas: jei nenurodytas, parenkamas pirmas „gpt-image“ modelis.
//     Visi tau prieinami modeliai: atidaryk /models
//   Replicate (atsarginis): REPLICATE_API_TOKEN
// Limitų skaitliukai: KV saugykla, pririšta pavadinimu LIMITS.

const ALLOWED_ORIGINS = [
  'https://linertasmatas-star.github.io',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
];

// Limitai (keisk čia, jei reikia)
const DAY_LIMIT_TRYON = 40;    // tikroviškų peržiūrų per dieną visiems kartu
const HOUR_LIMIT_PER_IP = 20;  // vienam žmogui per valandą (derinys = 1 užklausa kiekvienam drabužiui)
const MAX_IMAGE_BYTES = 3_000_000; // ~3 MB vienai nuotraukai

// Apvilkimo modelis. Norint pereiti prie kito (pvz., FASHN) – keičiama tik ši dalis.
const IDM_VTON_VERSION = 'c871bb9b046607b680449ecbae55fd8c6d945e0a1948644bf2361b3d021d3ff4';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(request.url);

    // Patikrinimas, ar tarpininkas gyvas (galima atidaryti naršyklėje)
    if (url.pathname === '/health') {
      let nexosModel = null;
      if (useNexos(env)) { try { nexosModel = await imageModel(env); } catch (e) { nexosModel = 'klaida: ' + e.message; } }
      return json({ ok: true, provider: useNexos(env) ? 'nexos' : 'replicate',
                    nexos: !!env.NEXOS_API_KEY, nexosModel,
                    replicate: !!env.REPLICATE_API_TOKEN, limits: !!env.LIMITS });
    }

    // Kokie Nexos modeliai prieinami (tik pavadinimai, be rakto)
    if (url.pathname === '/models') {
      if (!env.NEXOS_API_KEY) return json({ error: 'no NEXOS_API_KEY' }, 400);
      if (url.searchParams.get('fresh')) modelsCache = null;
      const list = await nexosModels(env);
      return json({ image: list.filter(isImageModel), all: list });
    }

    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'forbidden' }, 403);

    try {
      // Pradėti apvilkimą
      if (url.pathname === '/tryon' && request.method === 'POST') {
        const body = await request.json();
        const { human, garment, description, category } = body || {};
        if (!isImage(human) || !isImage(garment)) return json({ error: 'bad_image' }, 400);
        const cat = ['upper_body', 'lower_body', 'dresses'].includes(category) ? category : 'upper_body';

        const limit = await checkLimits(request, env);
        if (limit) return json({ error: 'limit', reason: limit }, 429);

        if (useNexos(env)) return json(await nexosTryOn(env, human, garment, description, cat));

        const r = await fetch('https://api.replicate.com/v1/predictions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${env.REPLICATE_API_TOKEN}`,
            'Content-Type': 'application/json',
            'Prefer': 'wait=55',
          },
          body: JSON.stringify({
            version: IDM_VTON_VERSION,
            input: {
              human_img: human,
              garm_img: garment,
              garment_des: String(description || 'clothing').slice(0, 80),
              category: cat,
              crop: false,
            },
          }),
        });
        const p = await r.json();
        if (!r.ok) return json({ error: 'provider', detail: String(p.detail || p.title || r.status).slice(0, 140) }, 502);
        return json(simplify(p));
      }

      // Patikrinti, ar baigė (jei per 55 s nespėjo)
      if (url.pathname === '/tryon' && request.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        if (!/^[a-z0-9]{10,40}$/.test(id)) return json({ error: 'bad_id' }, 400);
        const r = await fetch(`https://api.replicate.com/v1/predictions/${id}`, {
          headers: { 'Authorization': `Bearer ${env.REPLICATE_API_TOKEN}` },
        });
        const p = await r.json();
        if (!r.ok) return json({ error: 'provider' }, 502);
        return json(simplify(p));
      }

      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server' }, 500);
    }
  },
};

function useNexos(env) { return !!env.NEXOS_API_KEY && env.TRYON_PROVIDER === 'nexos'; }

let modelsCache = null;
async function nexosModels(env) {
  if (modelsCache) return modelsCache;
  const r = await fetch('https://api.nexos.ai/v1/models', { headers: { 'Authorization': `Bearer ${env.NEXOS_API_KEY}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j.error && (j.error.message || j.error)) || r.status).slice(0, 100));
  modelsCache = (j.data || []).map((m) => m.id).filter(Boolean);
  return modelsCache;
}
function isImageModel(id) { return /image|dall|imagen/i.test(id); }
async function imageModel(env) {
  if (env.NEXOS_IMAGE_MODEL) return env.NEXOS_IMAGE_MODEL;
  const list = await nexosModels(env);
  const pick = list.find((id) => /gpt[\s_-]*image/i.test(id));
  if (!pick) throw new Error("nerastas GPT Image modelis");
  return pick;
}

// Nexos: paveikslėlio redagavimas su dviem nuotraukomis (avataras + prekė)
async function nexosTryOn(env, human, garment, description, cat) {
  const where = cat === 'lower_body' ? 'lower body (legs)' : cat === 'dresses' ? 'whole body' : 'upper body';
  const prompt =
    `Virtual try-on. Image 1 is a 3D mannequin avatar on a plain light background. Image 2 is a product photo of a ${String(description || 'garment').slice(0, 60)}. ` +
    `Dress the avatar in exactly this garment from image 2, worn on the ${where}: same color, fabric, details and cut, with realistic folds and soft shadows. ` +
    `Keep everything else in image 1 exactly unchanged: body shape and proportions, pose, head, skin, the other clothes, framing and the plain background. ` +
    `Do not add hair, a face, accessories or a different person. Full body, same framing as image 1.`;
  const fd = new FormData();
  let model;
  try { model = await imageModel(env); }
  catch (e) { return { status: 'failed', image: null, detail: 'nexos: ' + e.message }; }
  fd.append('model', model);
  fd.append('prompt', prompt);
  fd.append('image[]', await toBlob(human), 'avatar.jpg');
  fd.append('image[]', await toBlob(garment), 'garment.jpg');
  fd.append('size', '1024x1536');
  fd.append('quality', 'medium');
  fd.append('input_fidelity', 'high');
  fd.append('output_format', 'jpeg');
  fd.append('output_compression', '85');
  const r = await fetch('https://api.nexos.ai/v1/images/edits', {
    method: 'POST', headers: { 'Authorization': `Bearer ${env.NEXOS_API_KEY}` }, body: fd,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && (j.error.message || j.error)) || j.detail || r.status;
    return { status: 'failed', image: null, detail: 'nexos: ' + String(msg).slice(0, 130) };
  }
  const d = (j.data && j.data[0]) || {};
  const image = d.b64_json ? `data:image/jpeg;base64,${d.b64_json}` : d.url || null;
  return { id: 'nexos', status: image ? 'succeeded' : 'failed', image, detail: image ? undefined : 'nexos: no image' };
}

async function toBlob(v) {
  if (v.startsWith('data:')) {
    const [head, b64] = v.split(',');
    const type = head.slice(5).split(';')[0] || 'image/jpeg';
    const bin = atob(b64), arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type });
  }
  const r = await fetch(v);
  if (!r.ok) throw new Error('garment_fetch');
  return await r.blob();
}

function isImage(v) {
  if (typeof v !== 'string') return false;
  if (v.startsWith('https://')) return v.length < 2000;
  if (v.startsWith('data:image/')) return v.length < MAX_IMAGE_BYTES * 1.4;
  return false;
}

function simplify(p) {
  const out = Array.isArray(p.output) ? p.output[0] : p.output;
  return { id: p.id, status: p.status, image: p.status === 'succeeded' ? out : null,
           detail: p.status === 'failed' ? String(p.error || '').slice(0, 140) : undefined };
}

// Grąžina priežastį, jei limitas pasiektas, kitaip null.
async function checkLimits(request, env) {
  if (!env.LIMITS) return null; // be KV limitų nėra – tik išlaidų limitas pas tiekėją
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const hour = now.toISOString().slice(0, 13);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipKey = `ip:${await hash(ip)}:${hour}`;
  const dayKey = `day:${day}`;

  const [dayCount, ipCount] = await Promise.all([env.LIMITS.get(dayKey), env.LIMITS.get(ipKey)]);
  if (Number(dayCount || 0) >= DAY_LIMIT_TRYON) return 'day';
  if (Number(ipCount || 0) >= HOUR_LIMIT_PER_IP) return 'hour';

  await Promise.all([
    env.LIMITS.put(dayKey, String(Number(dayCount || 0) + 1), { expirationTtl: 60 * 60 * 48 }),
    env.LIMITS.put(ipKey, String(Number(ipCount || 0) + 1), { expirationTtl: 60 * 60 * 2 }),
  ]);
  return null;
}

async function hash(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}
