// Derinių sąrašo modulio testai. Paleisti: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { addOutfit } = require("../assets/outfits.js");

const NOW = new Date("2026-12-02T08:00:00Z");
const state = (worn) => ({ gender: "f", height: 168, weight: 60, worn, tint: {} });

test("derinio be drabužių išsaugoti negalima", () => {
  const list = [];
  const r = addOutfit(list, state({}), "", NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "empty");
  assert.deepEqual(list, []);
});

test("derinys su vienu drabužiu išsaugomas su lytimi, ūgiu, svoriu, drabužiais ir spalvomis", () => {
  const s = { gender: "m", height: 182, weight: 75, worn: { shoes: 9 }, tint: { top: "#ffffff" } };
  const r = addOutfit([], s, "Sportui", NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(r.outfits, [r.outfit]);
  assert.deepEqual(r.outfit, {
    id: NOW.getTime(), name: "Sportui", created: "2026-12-02T08:00:00.000Z",
    gender: "m", height: 182, weight: 75, worn: { shoes: 9 }, tint: { top: "#ffffff" }
  });
});

test("naujausias derinys – sąrašo viršuje, senas sąrašas nepakeičiamas", () => {
  const old = [{ id: 1, name: "Senas", worn: { top: 1 } }];
  const r = addOutfit(old, state({ top: 2 }), "Naujas", NOW);
  assert.deepEqual(r.outfits.map(o => o.name), ["Naujas", "Senas"]);
  assert.equal(old.length, 1);
});

test("vėliau pakeitus būseną išsaugotas derinys nepasikeičia", () => {
  const s = state({ top: 2 });
  const r = addOutfit([], s, "A", NOW);
  s.worn.bottom = 5; s.tint.top = "#000000";
  assert.deepEqual(r.outfit.worn, { top: 2 });
  assert.deepEqual(r.outfit.tint, {});
});

test("pavadinimo tarpai nukerpami, vien tarpai – kaip be pavadinimo", () => {
  assert.equal(addOutfit([], state({ top: 1 }), "  Mokyklai  ", NOW).outfit.name, "Mokyklai");
  assert.equal(addOutfit([], state({ top: 1 }), "   ", NOW).outfit.name, "Derinys 1");
});

// --- 02: pavadinimai „Derinys N“ nesikartoja ---

test("ištrynus derinį naujas negauna jau esančio pavadinimo (klaida)", () => {
  const list = [{ id: 2, name: "Derinys 2", worn: { top: 1 } }]; // „Derinys 1“ ištrintas
  const r = addOutfit(list, state({ top: 1 }), "", NOW);
  assert.equal(r.outfit.name, "Derinys 3");
});

const { defaultOutfitName } = require("../assets/outfits.js");
const named = (...names) => names.map((name, i) => ({ id: i, name, worn: { top: 1 } }));

test("tuščiame sąraše – „Derinys 1“", () => {
  assert.equal(defaultOutfitName([]), "Derinys 1");
});

test("turint „Derinys 1“ ir „Derinys 3“ – „Derinys 4“, tarpai neužpildomi", () => {
  assert.equal(defaultOutfitName(named("Derinys 1", "Derinys 3")), "Derinys 4");
});

test("rankomis įvestas „Derinys 7“ skaičiuojamas – kitas „Derinys 8“", () => {
  const first = addOutfit([], state({ top: 1 }), "Derinys 7", NOW);
  const next = addOutfit(first.outfits, state({ top: 1 }), "", NOW);
  assert.equal(next.outfit.name, "Derinys 8");
});

test("kiti pavadinimai numeracijai įtakos neturi", () => {
  assert.equal(defaultOutfitName(named("Mokyklai", "Derinys", "Derinys 2b", "derinys 5")), "Derinys 1");
});

test("jau išsaugoti deriniai su pasikartojančiais pavadinimais nekeičiami", () => {
  const old = named("Derinys 2", "Derinys 2");
  const r = addOutfit(old, state({ top: 1 }), "", NOW);
  assert.deepEqual(r.outfits.map(o => o.name), ["Derinys 3", "Derinys 2", "Derinys 2"]);
});
