# Peržiūros išvados (/code-review)

*Fiksuotas taškas: `9f1346d` (`main` prieš darbą). Peržiūrėta: `git diff 9f1346d...HEAD` (2 commit'ai: 01, 02). Du nepriklausomi peržiūrėtojai (atskiri sub-agentai, švarus kontekstas), dirbę lygiagrečiai.*

## Standards (ar laikomasi projekto taisyklių)
Projekte nėra CODING_STANDARDS.md; taisyklės iš README: paprastas HTML/JS, nieko diegti nereikia, komentarai lietuviškai. Papildomai – Fowler „kodo kvapų“ sąrašas (tik vertinimo klausimai).

**Pažeidimų nėra.** Modulis jungiamas paprastu `<script>`, programėlė veikia atidaryta tiesiai; testams reikia tik Node (`node:test` įmontuotas).

Pastabos (vertinimo klausimai):
1. *Duplicated Code* – žodis „Derinys“ dviejose vietose (paieškoje ir naujame pavadinime); pakeitus vieną, numeracija vėl pradėtų kartotis. → **Pataisyta:** viena konstanta `DEFAULT_PREFIX`.
2. *Speculative Generality* – `reason: "empty"` ekrane nenaudojamas. → Palikta: pigu, patikrinta testu, aiškiau skaityti.
3. *Data Clumps* – lytis/ūgis/svoris keliauja kartu ir kitur `index.html`. → Palikta: ne šio pakeitimo įvesta.
4. Pasenęs komentaras prie `outfits` (nėra `tint`). → **Pataisyta.**
5. *Mysterious Name* – kintamasis `r`. → **Pataisyta:** `result`.
6. Antras `require` testų failo viduryje. → **Pataisyta.**
7. Modulio forma kitokia nei `avatar3d.js` – teisingas pasirinkimas, verta paaiškinti. → **Pataisyta:** komentaras.

## Spec (ar padaryta tai, ko prašė specifikacija)
**Trūkstamų reikalavimų nėra, nieko neprašyto nepridėta.** Pakeisti tik 3 failai; pranešimai, išvaizda, atidarymas ir trynimas nepakeisti.

1. Q6: į `main` – tik Matui pačiam patikrinus programėlę. Automatinė naršyklės patikra (`evidence/`) yra, bet tai ne Mato patikrinimas. → **Lieka Matui** prieš sujungiant.
2. Užduočių varnelės neatžymėtos. → **Pataisyta** (paliktas tik rankinis patikrinimas).
3. Spec sakė priežastis „tuščias“, kode `"empty"`. → **Pataisyta spec** (`"empty"`, nes ekranas šio žodžio nerodo).

Testai ne „patys save tvirtinantys“: laukiamos reikšmės – konkretūs pavyzdžiai. Peržiūrėtojas patikrino, kad klaidą atkuriantis testas su 01 commit'o kodu tikrai raudonas.

## Santrauka
- Standards: 7 pastabos, pažeidimų 0; rimčiausia – „Derinys“ dviejose vietose (pataisyta).
- Spec: 3 pastabos; rimčiausia – trūksta Mato rankinio patikrinimo prieš `main`.
- Po pataisymų: `node --test` – 11/11 žali, naršyklės patikra be klaidų.
