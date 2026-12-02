// Derinių sąrašas: išsaugojimo taisyklės be priklausomybės nuo puslapio.
// Naršyklėje – window.NovaOutfits, Node testuose – require("./assets/outfits.js").
(function (root) {
  function addOutfit(outfits, state, name, now) {
    if (!Object.keys(state.worn || {}).length) return { ok: false, reason: "empty", outfits };
    name = String(name || "").trim() || `Derinys ${outfits.length + 1}`;
    const outfit = {
      id: now.getTime(), name, created: now.toISOString(),
      gender: state.gender, height: state.height, weight: state.weight,
      worn: { ...state.worn }, tint: { ...state.tint }
    };
    return { ok: true, outfit, outfits: [outfit, ...outfits] };
  }

  const api = { addOutfit };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NovaOutfits = api;
})(this);
