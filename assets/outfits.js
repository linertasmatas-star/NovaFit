// Derinių sąrašas: išsaugojimo taisyklės be priklausomybės nuo puslapio.
// Naršyklėje – window.NovaOutfits, Node testuose – require("./assets/outfits.js").
// Sąmoningai be import/export: tada index.html veikia atidarytas tiesiai, be serverio.
(function (root) {
  const DEFAULT_PREFIX = "Derinys";

  // „Derinys N“, kur N didesnis už bet kurį esamą „Derinys N“ – kad pavadinimai nesikartotų
  function defaultOutfitName(outfits) {
    let max = 0;
    for (const o of outfits) {
      const m = new RegExp(`^${DEFAULT_PREFIX} (\\d+)$`).exec(o.name);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${DEFAULT_PREFIX} ${max + 1}`;
  }

  function addOutfit(outfits, state, name, now) {
    if (!Object.keys(state.worn || {}).length) return { ok: false, reason: "empty", outfits };
    name = String(name || "").trim() || defaultOutfitName(outfits);
    const outfit = {
      id: now.getTime(), name, created: now.toISOString(),
      gender: state.gender, height: state.height, weight: state.weight,
      worn: { ...state.worn }, tint: { ...state.tint }
    };
    return { ok: true, outfit, outfits: [outfit, ...outfits] };
  }

  const api = { addOutfit, defaultOutfitName };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NovaOutfits = api;
})(this);
