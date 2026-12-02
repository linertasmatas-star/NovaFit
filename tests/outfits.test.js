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
