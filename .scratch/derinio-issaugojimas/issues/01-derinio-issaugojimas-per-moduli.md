# 01: Derinių išsaugojimas per atskirą modulį (be elgsenos pakeitimų)

**What to build:** Vartotojas spaudžia „Išsaugoti“ ir programėlė elgiasi lygiai kaip anksčiau, bet sprendimą (ar galima išsaugoti, kas įrašoma, kur sąraše atsiduria) priima atskiras derinių sąrašo modulis, patikrintas automatiniais testais. Tai „prefactor“ – paruošia vietą 02 užduočiai.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Derinio be jokio apvilkto drabužio išsaugoti neleidžiama; sąrašas nepasikeičia, grąžinama priežastis „tuščias“.
- [ ] Derinys su vienu bet kokiu drabužiu išsaugomas.
- [ ] Išsaugomi lytis, ūgis, svoris, apvilkti drabužiai ir spalvos; vėliau pakeitus būseną išsaugotas derinys nepasikeičia.
- [ ] Naujas derinys atsiduria sąrašo viršuje.
- [ ] Vartotojo pavadinimas nukerpamas; vien tarpai = be pavadinimo.
- [ ] Modulis veikia naršyklėje ir Node; „Išsaugoti“ mygtukas naudoja modulį, pranešimai nepasikeitę.
- [ ] `node --test` – žalia.
