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
// /product?url=… – perskaito parduotuvės prekės puslapį (pavadinimas, nuotrauka, kaina).
// /analyze – DI (Nexos) perskaito prekės ekrano kopiją: pavadinimas, kaina, tipas, kur drabužis.
//   NEXOS_VISION_MODEL (Text) – nebūtinas; jei nenurodytas, parenkamas Gemini Flash Lite / GPT mini.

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
      let visionModelName = null;
      if (env.NEXOS_API_KEY) { try { visionModelName = await visionModel(env); } catch (e) { visionModelName = 'klaida: ' + e.message; } }
      return json({ ok: true, provider: useNexos(env) ? 'nexos' : 'replicate',
                    nexos: !!env.NEXOS_API_KEY, visionModel: visionModelName, nexosModel,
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
      // Prekė iš internetinės parduotuvės
      if (url.pathname === '/product' && request.method === 'GET') {
        const limit = await countLimit(request, env, 'prod', 30);
        if (limit) return json({ error: 'limit', reason: 'hour' }, 429);
        return json(await readProduct(url.searchParams.get('url') || ''));
      }

      // Ekrano kopijos skaitymas su DI
      if (url.pathname === '/analyze' && request.method === 'POST') {
        if (!env.NEXOS_API_KEY) return json({ error: 'no_nexos' }, 503);
        const limit = await countLimit(request, env, 'vis', 30);
        if (limit) return json({ error: 'limit', reason: 'hour' }, 429);
        const body = await request.json().catch(() => ({}));
        if (typeof body.image !== 'string' || !body.image.startsWith('data:image/') || body.image.length > 4_000_000)
          return json({ error: 'bad_image' }, 400);
        return json(await analyzeShot(env, body.image));
      }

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

// ---------- Ekrano kopijos skaitymas (Nexos, vaizdą suprantantis modelis) ----------
const TYPE_IDS = ['tshirt', 'oversize', 'sweater', 'hoodie', 'shirt', 'jeans', 'trousers', 'pants', 'widepants', 'shorts', 'skirt',
  'jacket', 'coat', 'sneakers', 'boots', 'cap', 'beanie'];
async function visionModel(env) {
  if (env.NEXOS_VISION_MODEL) return env.NEXOS_VISION_MODEL;
  const list = await nexosModels(env);
  return list.find((id) => /gemini.*flash.*lite/i.test(id)) || list.find((id) => /gemini.*flash/i.test(id))
    || list.find((id) => /gpt.*mini/i.test(id)) || list.find((id) => /haiku/i.test(id)) || null;
}
async function analyzeShot(env, image) {
  let model;
  try { model = await visionModel(env); } catch (e) { return { error: 'nexos', detail: e.message }; }
  if (!model) return { error: 'nexos', detail: 'nerastas vaizdą suprantantis modelis' };
  const prompt =
    'This is a screenshot from an online clothing store. Find the MAIN product garment. Reply with JSON only, no other text:\n' +
    '{"is_product":true|false,"name":"product name as shown","price":number|null,"currency":"EUR"|null,"shop":"store name or null",' +
    `"type":one of ${JSON.stringify(TYPE_IDS)},` +
    '"box":[ymin,xmin,ymax,xmax]}\n' +
    'box = tight bounding box of the main garment itself (not the whole page, not text), coordinates normalized 0-1000. ' +
    'If a model wears it, box the garment on the person.';
  const r = await fetch('https://api.nexos.ai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${env.NEXOS_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: 0, max_tokens: 400,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] }],
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: 'nexos', detail: String((j.error && (j.error.message || j.error)) || r.status).slice(0, 140) };
  const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
  const m = text.match(/\{[\s\S]*\}/);
  let d; try { d = JSON.parse(m ? m[0] : text); } catch (e) { return { error: 'nexos', detail: 'DI atsakymas neperskaitomas' }; }
  const box = Array.isArray(d.box) && d.box.length === 4 && d.box.every((v) => typeof v === 'number') ? d.box.map((v) => Math.max(0, Math.min(1000, v))) : null;
  return {
    isProduct: d.is_product !== false, name: String(d.name || '').slice(0, 120), price: typeof d.price === 'number' ? d.price : null,
    currency: d.currency || null, shop: d.shop ? String(d.shop).slice(0, 40) : null,
    type: TYPE_IDS.includes(d.type) ? d.type : '', box, model,
  };
}

// ---------- Prekės puslapio skaitymas ----------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function safeUrl(raw) {
  let u; try { u = new URL(String(raw).trim()); } catch (e) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':')) return null;
  u.protocol = 'https:';
  return u;
}

async function fetchLimited(u, accept, maxBytes) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept': accept, 'Accept-Language': 'lt,en;q=0.8' }, redirect: 'follow', signal: ctl.signal });
    if (!r.ok) return { status: r.status };
    const buf = await r.arrayBuffer();
    if (buf.byteLength > maxBytes) return { status: 413 };
    return { status: 200, buf, type: r.headers.get('content-type') || '', url: r.url };
  } catch (e) { return { status: 0 }; } finally { clearTimeout(t); }
}

const decodeHtml = (t) => String(t || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
function meta(html, key) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i'); const m = html.match(re);
  if (!m) return '';
  const c = m[0].match(/content=["']([^"']*)["']/i); return c ? decodeHtml(c[1]) : '';
}
function jsonLdProduct(html) {
  const blocks = html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const b of blocks) {
    let data; try { data = JSON.parse(b.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '')); } catch (e) { continue; }
    const list = [].concat(data['@graph'] || data);
    for (const d of list) {
      const t = [].concat(d && d['@type']);
      if (t.includes('Product') || t.includes('ProductGroup')) return d;
    }
  }
  return null;
}

async function readProduct(raw) {
  const u = safeUrl(raw);
  if (!u) return { error: 'bad_url' };
  const page = await fetchLimited(u.href, 'text/html,application/xhtml+xml', 3_000_000);
  if (page.status !== 200) return { error: 'blocked', detail: 'puslapis atsakė ' + page.status };
  const html = new TextDecoder().decode(page.buf);
  const ld = jsonLdProduct(html);
  const ldImg = ld && [].concat(ld.image || [])[0];
  const offer = ld && [].concat(ld.offers || [])[0];
  let name = (ld && ld.name) || meta(html, 'og:title') || meta(html, 'twitter:title') || decodeHtml((html.match(/<title>([^<]*)<\/title>/i) || [])[1]);
  let image = (typeof ldImg === 'string' ? ldImg : ldImg && ldImg.url) || meta(html, 'og:image') || meta(html, 'twitter:image');
  let price = (offer && (offer.price || offer.lowPrice)) || meta(html, 'product:price:amount') || meta(html, 'og:price:amount');
  let currency = (offer && offer.priceCurrency) || meta(html, 'product:price:currency') || meta(html, 'og:price:currency');

  // Shopify parduotuvės: patikimiausia – prekės .json
  if ((!image || !name) && /\/products\//.test(u.pathname) && /shopify/i.test(html)) {
    const j = await fetchLimited(u.origin + u.pathname.replace(/\/$/, '') + '.json', 'application/json', 2_000_000);
    if (j.status === 200) {
      try {
        const p = JSON.parse(new TextDecoder().decode(j.buf)).product;
        name = name || p.title; image = image || (p.image && p.image.src);
        price = price || (p.variants && p.variants[0] && p.variants[0].price);
      } catch (e) {}
    }
  }
  if (!image) return { error: 'no_image', name: name || null };
  const imgUrl = new URL(image, page.url || u.href).href;
  const img = await fetchLimited(imgUrl, 'image/avif,image/webp,image/jpeg,image/png,image/*', 6_000_000);
  if (img.status !== 200 || !/^image\//.test(img.type)) return { error: 'no_image', name: name || null };
  const b64 = toBase64(new Uint8Array(img.buf));
  return {
    name: String(name || '').slice(0, 120), price: price ? Number(price) || null : null, currency: currency || null,
    shop: u.hostname.replace(/^www\./, ''), url: u.href, imageUrl: imgUrl,
    image: `data:${img.type.split(';')[0]};base64,${b64}`,
  };
}
function toBase64(bytes) {
  let s = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

// Paprastas skaitliukas vienam IP per valandą (atskirai kiekvienai funkcijai)
async function countLimit(request, env, kind, max) {
  if (!env.LIMITS) return null;
  const hour = new Date().toISOString().slice(0, 13);
  const key = `${kind}:${await hash(request.headers.get('CF-Connecting-IP') || 'unknown')}:${hour}`;
  const n = Number((await env.LIMITS.get(key)) || 0);
  if (n >= max) return 'hour';
  await env.LIMITS.put(key, String(n + 1), { expirationTtl: 60 * 60 * 2 });
  return null;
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
