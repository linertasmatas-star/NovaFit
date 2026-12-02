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
// /stores – kurios Shopify parduotuvės pasiekiamos (atidaryk naršyklėje).
// /discover?cat=top|bottom|outer&size=M&gender=male|female – tikros prekės iš parduotuvių sąrašo (STORES).
// /stylist (POST) – DI stilistas (Nexos) atrenka 6 prekes iš parduotuvių pagal prašymą, spintą ir dydį.
//   NEXOS_CHAT_MODEL (Text) – nebūtinas; jei nenurodytas, parenkamas Gemini Flash Lite / GPT mini.
// /wish (POST) – DI (Nexos) supranta vartotojo įrašytą progą ar norą („einu į teatrą“, „be džinsų“) ir grąžina
//   progą + kokių drabužių tipų norėti / vengti. Patį derinį iš SPINTOS sudeda programėlė – DI drabužių neišgalvoja.
// /image?url=… – prekės nuotrauka (tik iš parduotuvių sąrašo ir Shopify CDN), kad ją galėtų naudoti DI.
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

    // Kurios parduotuvės veikia (atidaryk naršyklėje)
    if (url.pathname === '/stores') {
      const lists = await Promise.all(STORES.map((st) => storeProducts(env, st, url.searchParams.get('fresh') === '1')));
      return json({ stores: STORES.map((st, i) => ({ name: st.name, domain: st.domain, ok: lists[i].ok,
        products: lists[i].items.length, error: lists[i].error || undefined })) });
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

      // Atrasti: tikros prekės iš Shopify parduotuvių
      if (url.pathname === '/discover' && request.method === 'GET') {
        const limit = await countLimit(request, env, 'disc', 120);
        if (limit) return json({ error: 'limit', reason: 'hour' }, 429);
        return json(await discover(env, url.searchParams));
      }
      if (url.pathname === '/stylist' && request.method === 'POST') {
        const limit = await countLimit(request, env, 'styl', 30);
        if (limit) return json({ error: 'limit', reason: 'hour' }, 429);
        const body = await request.json().catch(() => ({}));
        return json(await stylist(env, body));
      }
      if (url.pathname === '/wish' && request.method === 'POST') {
        const limit = await countLimit(request, env, 'wish', 30);
        if (limit) return json({ error: 'limit', reason: 'hour' }, 429);
        const body = await request.json().catch(() => ({}));
        return json(await wishParse(env, body));
      }
      if (url.pathname === '/image' && request.method === 'GET') {
        const limit = await countLimit(request, env, 'img', 120);
        if (limit) return json({ error: 'limit', reason: 'hour' }, 429);
        return json(await proxyImage(url.searchParams.get('url') || ''));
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

// ---------- Atrasti: Shopify parduotuvės ----------
// Viešas kiekvienos Shopify parduotuvės prekių sąrašas: https://<domenas>/products.json
// lt: true – lietuviškas prekės ženklas. cur – kokia valiuta rodomos kainos (products.json valiutos nenurodo).
const STORES = [
  { name: 'SHMUTKE', domain: 'shmutke.eu', lt: true, cur: 'EUR' },
  { name: 'Lithuania Strong', domain: 'lithuaniastrong.com', lt: true, cur: 'USD', limit: 60 },   // didelis sąrašas – imam mažiau
  { name: 'InAvati', domain: 'inavati.com', lt: true, cur: 'EUR' },
  { name: 'Stüssy', domain: 'eu.stussy.com', cur: 'EUR' },
  { name: 'Represent', domain: 'representclo.com', cur: 'GBP' },
  { name: 'Daily Paper', domain: 'www.dailypaperclothing.com', cur: 'EUR' },
  { name: 'Pangaia', domain: 'pangaia.com', cur: 'EUR' },
  { name: 'Motel Rocks', domain: 'www.motelrocks.com', cur: 'EUR' },
  { name: 'Oh Polly', domain: 'www.ohpolly.com', cur: 'EUR' },
  { name: 'Sporty & Rich', domain: 'sportyandrich.com', cur: 'USD' },
];
const STORE_HOURS = 6;   // kas kiek valandų iš naujo imame prekes

function shopType(t) {
  t = ' ' + String(t || '').toLowerCase() + ' ';
  const R = [[/hood|kapiš|gobtuv/, 'hoodie'], [/oversize[d]? t|boxy t|oversized tee/, 'oversize'], [/t-shirt|\btee\b|marškinėl/, 'tshirt'],
    [/sweatshirt|crewneck|crew neck|sweater|jumper|knit|cardigan|megztin|džemper/, 'sweater'], [/shirt|blouse|marškin|palaidin/, 'shirt'],
    [/jean|denim pant|džins/, 'jeans'], [/wide|baggy|cargo|plačios/, 'widepants'], [/trouser|chino|pant|kelnės|jogger|sweatpant/, 'trousers'],
    [/short|šort/, 'shorts'], [/skirt|sijon/, 'skirt'], [/coat|trench|palt/, 'coat'], [/jacket|bomber|puffer|parka|striuk|blazer|švark/, 'jacket']];
  const hit = R.find(([re]) => re.test(t));
  return hit ? hit[1] : '';
}
const CAT_OF = { hoodie: 'top', oversize: 'top', tshirt: 'top', sweater: 'top', shirt: 'top', jeans: 'bottom', widepants: 'bottom',
  trousers: 'bottom', shorts: 'bottom', skirt: 'bottom', coat: 'outer', jacket: 'outer' };
const SIZE_WORD = { 'extra small': 'XS', 'small': 'S', 'medium': 'M', 'large': 'L', 'extra large': 'XL', 'xxl': 'XXL', '2xl': 'XXL', 'xx-large': 'XXL', 'x-large': 'XL', 'x-small': 'XS' };
function normSize(v) {
  const s = String(v || '').trim(); const l = s.toLowerCase();
  if (SIZE_WORD[l]) return SIZE_WORD[l];
  if (/^(xxs|xs|s|m|l|xl|xxl|xxxl)$/i.test(s)) return s.toUpperCase();
  const w = s.match(/^w?(\d{2})(\s*[\/x]\s*l?\d{2})?$/i); if (w) return 'W' + w[1];
  return s.toUpperCase().slice(0, 12);
}

async function storeProducts(env, st, fresh) {
  const key = 'shop:' + st.domain;
  if (env.LIMITS && !fresh) {
    const c = await env.LIMITS.get(key, 'json');
    if (c) return c;
  }
  const r = await fetchLimited(`https://${st.domain}/products.json?limit=${st.limit || 250}`, 'application/json', 15_000_000);
  let out = { ok: false, items: [], error: 'atsakė ' + r.status };
  if (r.status === 200) {
    try {
      const data = JSON.parse(new TextDecoder().decode(r.buf));
      const items = [];
      for (const p of data.products || []) {
        const type = shopType(`${p.title} ${p.product_type} ${(p.tags || []).join(' ')}`);
        const img = p.images && p.images[0] && p.images[0].src;
        if (!type || !img) continue;
        const sizeOpt = (p.options || []).findIndex((o) => /size|dydis|größe|taille/i.test(o.name || ''));
        const sizes = {};
        for (const v of p.variants || []) {
          const val = sizeOpt >= 0 ? v['option' + (sizeOpt + 1)] : v.option1;
          if (!val) continue;
          const n = normSize(val); sizes[n] = sizes[n] || !!v.available;
        }
        const txt = `${p.title} ${p.product_type} ${(p.tags || []).join(' ')}`.toLowerCase();
        const gender = /\bwom[ae]n|moter|ladies|female/.test(txt) ? 'female' : /\bmen\b|\bmens\b|vyr|male/.test(txt) ? 'male' : 'unisex';
        items.push({ id: st.domain + ':' + p.id, title: String(p.title).slice(0, 90), store: st.name, lt: !!st.lt, type, cat: CAT_OF[type],
          gender, price: Number((p.variants && p.variants[0] && p.variants[0].price) || 0) || null, cur: st.cur,
          img: img.replace(/(\.[a-z]+)(\?|$)/i, '$1$2').split('?')[0] + '?width=600',
          url: `https://${st.domain}/products/${p.handle}`, sizes });
      }
      out = { ok: true, items };
    } catch (e) { out = { ok: false, items: [], error: 'neperskaitoma' }; }
  }
  if (env.LIMITS) await env.LIMITS.put(key, JSON.stringify(out), { expirationTtl: out.ok ? STORE_HOURS * 3600 : 1800 });
  return out;
}

async function discover(env, q) {
  const cat = q.get('cat') || '', size = (q.get('size') || '').toUpperCase(), gender = q.get('gender') || '', onlyLt = q.get('lt') === '1';
  const lists = await Promise.all(STORES.map((st) => storeProducts(env, st, false)));
  // Po kelias prekes iš kiekvienos parduotuvės paeiliui – kad nevyrautų viena
  const pools = lists.map((l) => l.items.filter((i) =>
    (!cat || i.cat === cat) && (!onlyLt || i.lt) &&
    (!gender || i.gender === 'unisex' || i.gender === gender) &&
    (!size || i.sizes[size] === true || Object.keys(i.sizes).length === 0)));
  const out = [];
  for (let round = 0; out.length < 60 && pools.some((p) => p.length > round); round++)
    for (const p of pools) if (p[round] && out.length < 60) out.push(p[round]);
  return { items: out, stores: lists.filter((l) => l.ok).length };
}

// ---------- DI stilistas ----------
function sizeOk(item, sizeTop, sizeBottom, waistIn) {
  const keys = Object.keys(item.sizes || {});
  if (!keys.length) return true;   // dydžių info nėra – neatmetam
  if (item.cat === 'bottom') {
    if (keys.some((k) => /^W\d+$/.test(k) && item.sizes[k] && Math.abs(Number(k.slice(1)) - waistIn) <= 1)) return true;
    return item.sizes[sizeBottom] === true;
  }
  return item.sizes[sizeTop] === true;
}
async function stylist(env, b) {
  const query = String(b.query || '').slice(0, 200);
  const gender = b.gender === 'female' ? 'female' : 'male';
  const sizeTop = String(b.sizeTop || '').toUpperCase().slice(0, 6), sizeBottom = String(b.sizeBottom || '').toUpperCase().slice(0, 6);
  const waistIn = Number(b.waistIn) || 32, onlyLt = !!b.onlyLt;
  const wardrobe = (Array.isArray(b.wardrobe) ? b.wardrobe : []).slice(0, 25).map((w) => String(w).slice(0, 60));
  const worn = (Array.isArray(b.worn) ? b.worn : []).slice(0, 6).map((w) => String(w).slice(0, 60));

  // Kandidatai: tinkama lytis ir tavo dydis; po lygiai iš parduotuvių, daugiausia 140
  const lists = await Promise.all(STORES.map((st) => storeProducts(env, st, false)));
  const pools = lists.map((l) => l.items.filter((i) => (i.gender === 'unisex' || i.gender === gender) && (!onlyLt || i.lt)
    && sizeOk(i, sizeTop, sizeBottom, waistIn)).sort(() => Math.random() - 0.5));
  const cand = [];
  for (let r = 0; cand.length < 140 && pools.some((p) => p.length > r); r++) for (const p of pools) if (p[r] && cand.length < 140) cand.push(p[r]);
  if (!cand.length) return { intro: 'Su tavo dydžiu šiuo metu prekių neradau.', items: [] };
  const byKey = new Map(cand.map((c, i) => ['p' + i, c]));
  const fallback = (why) => ({ intro: why, items: cand.slice(0, 6).map((c) => ({ ...c, why: null })), ai: false });
  if (!env.NEXOS_API_KEY) return fallback('Stilistas dabar nepasiekiamas – štai kelios prekės su tavo dydžiu.');

  let model;
  try { model = env.NEXOS_CHAT_MODEL || await visionModel(env); } catch (e) { model = null; }
  if (!model) return fallback('Stilistas dabar nepasiekiamas – štai kelios prekės su tavo dydžiu.');
  const list = [...byKey].map(([k, c]) => `${k} | ${c.title} | ${c.store} | ${c.type} | ${c.price || '?'} ${c.cur}`).join('\n');
  const prompt =
    `Tu – NovaFit stilistas jaunimui (14–22 m.) Lietuvoje. Kalbi lietuviškai, draugiškai, trumpai, be emoji.\n` +
    `Vartotojas: ${gender === 'female' ? 'mergina' : 'vaikinas'}. Prašymas: "${query || 'pasiūlyk kažko, kas derėtų prie mano spintos'}".\n` +
    `Jo spinta: ${wardrobe.length ? wardrobe.join('; ') : 'nežinoma'}.\nDabar apsirengęs: ${worn.length ? worn.join('; ') : 'nieko'}.\n` +
    `Prekės (visos turi jo dydį), formatas: id | pavadinimas | parduotuvė | tipas | kaina:\n${list}\n\n` +
    `Atrink 6 prekes, kurios geriausiai atitinka prašymą ir derėtų prie jo spintos. Įvairink tipus ir parduotuves. ` +
    `Atsakyk TIK JSON: {"intro":"vienas sakinys","picks":[{"id":"p12","why":"vienas trumpas sakinys, kodėl ir su kuo derinti"}]}`;
  try {
    const r = await fetch('https://api.nexos.ai/v1/chat/completions', {
      method: 'POST', headers: { 'Authorization': `Bearer ${env.NEXOS_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0.7, max_tokens: 900, messages: [{ role: 'user', content: prompt }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return fallback('Stilistas dabar nepasiekiamas – štai kelios prekės su tavo dydžiu.');
    const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
    const m = text.match(/\{[\s\S]*\}/);
    const d = JSON.parse(m ? m[0] : text);
    const items = (d.picks || []).filter((p) => byKey.has(p.id)).slice(0, 6)
      .map((p) => ({ ...byKey.get(p.id), why: String(p.why || '').slice(0, 160) }));
    if (!items.length) return fallback('Stilistas nieko neparinko – štai kelios prekės su tavo dydžiu.');
    return { intro: String(d.intro || '').slice(0, 200), items, ai: true, model };
  } catch (e) {
    return fallback('Stilistas dabar nepasiekiamas – štai kelios prekės su tavo dydžiu.');
  }
}

// ---------- Įrašytas noras → proga ir drabužių tipai ----------
const OCCASION_IDS = ['school', 'sport', 'party', 'date'];
const TYPE_LT = { tshirt: 'marškinėliai', oversize: 'laisvi marškinėliai', sweater: 'megztinis', hoodie: 'džemperis su gobtuvu',
  shirt: 'marškiniai', jeans: 'džinsai', trousers: 'kostiuminės kelnės', pants: 'kelnės', widepants: 'plačios kelnės', shorts: 'šortai',
  skirt: 'sijonas', jacket: 'striukė / švarkas', coat: 'paltas / žieminė striukė', sneakers: 'sportbačiai', boots: 'batai / aulinukai',
  cap: 'kepurė su snapeliu', beanie: 'žieminė kepurė' };
async function wishParse(env, b) {
  const wish = String(b.wish || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  if (!wish) return { error: 'empty' };
  if (!env.NEXOS_API_KEY) return { error: 'nexos' };
  const w = b.weather && typeof b.weather === 'object'
    ? `${Math.round(Number(b.weather.t) || 0)}°C, ${String(b.weather.name || '').slice(0, 30)}` : 'nežinomas';
  let model;
  try { model = env.NEXOS_CHAT_MODEL || await visionModel(env); } catch (e) { model = null; }
  if (!model) return { error: 'nexos' };
  const types = Object.entries(TYPE_LT).map(([k, v]) => `${k} = ${v}`).join('; ');
  const prompt =
    `Tu – NovaFit stilisto pagalbininkas jaunimui Lietuvoje. Vartotojas (${b.gender === 'female' ? 'mergina' : 'vaikinas'}) parašė, ` +
    `kur eina arba ko nori iš aprangos: „${wish}“. Oras dabar: ${w}.\n` +
    `Progos: school = mokykla / kasdien, sport = sportas, party = šventė / išėjimas / teatras, date = pasimatymas.\n` +
    `Drabužių tipai: ${types}.\n` +
    `Atsakyk TIK JSON: {"occasion":"viena iš progų","prefer":["tipai, kurių norėtų"],"avoid":["tipai, kurių nenori"],` +
    `"note":"vienas trumpas sakinys lietuviškai, ką atsižvelgei, be emoji"}. ` +
    `Jei žinutė ne apie aprangą ar progą – {"occasion":"school","prefer":[],"avoid":[],"note":"Galiu padėti tik su apranga."}.`;
  try {
    const r = await fetch('https://api.nexos.ai/v1/chat/completions', {
      method: 'POST', headers: { 'Authorization': `Bearer ${env.NEXOS_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0.2, max_tokens: 250, messages: [{ role: 'user', content: prompt }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: 'nexos' };
    const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
    const m = text.match(/\{[\s\S]*\}/);
    const d = JSON.parse(m ? m[0] : text);
    const clean = (a) => [...new Set((Array.isArray(a) ? a : []).filter((x) => TYPE_IDS.includes(x)))].slice(0, 6);
    return { occasion: OCCASION_IDS.includes(d.occasion) ? d.occasion : 'school', prefer: clean(d.prefer), avoid: clean(d.avoid),
             note: String(d.note || '').slice(0, 160), ai: true };
  } catch (e) {
    return { error: 'nexos' };
  }
}

async function proxyImage(raw) {
  const u = safeUrl(raw);
  if (!u) return { error: 'bad_url' };
  const okHost = u.hostname === 'cdn.shopify.com' || STORES.some((s) => u.hostname === s.domain || u.hostname.endsWith('.' + s.domain.replace(/^www\./, '')));
  if (!okHost) return { error: 'host' };
  const img = await fetchLimited(u.href, 'image/avif,image/webp,image/jpeg,image/png,image/*', 6_000_000);
  if (img.status !== 200 || !/^image\//.test(img.type)) return { error: 'no_image' };
  return { image: `data:${img.type.split(';')[0]};base64,${toBase64(new Uint8Array(img.buf))}` };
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
