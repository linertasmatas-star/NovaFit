# Specifikacija: derinio išsaugojimas be pasikartojančių pavadinimų

*Sukurta per /to-spec pagal `intent.md`. Būsena: ready-for-agent.*

## Problemos aprašymas
Vartotojas susideda derinį ir spaudžia „Išsaugoti“, neįvedęs pavadinimo. Programėlė pavadina jį „Derinys N“, kur N – kiek derinių jau yra + 1. Ištrynus vieną senesnį derinį, kitas naujas gauna jau esantį pavadinimą (pvz., du „Derinys 2“). „Mano deriniuose“ vartotojas nebeatskiria, kuris yra kuris.

Be to, išsaugojimo logika įausta į ekrano kodą, todėl jos neįmanoma patikrinti automatiniu testu – kiekvienas pakeitimas tikrinamas tik akimis.

## Sprendimas
Derinys be pavadinimo visada gauna numerį, didesnį už bet kurį esamą „Derinys N“, todėl programėlė pati niekada nesukuria pasikartojančio pavadinimo. Vartotojui viskas kita lieka kaip buvo. Išsaugojimo taisyklės perkeliamos į atskirą modulį, kurį tikrina automatiniai testai.

## Vartotojo istorijos
1. Kaip vartotojas, noriu išsaugoti derinį be pavadinimo, kad nereikėtų sugalvoti vardo kiekvienam deriniui.
2. Kaip vartotojas, noriu, kad derinys be pavadinimo gautų „Derinys N“, kad sąraše jį lengvai atpažinčiau.
3. Kaip vartotojas, noriu, kad ištrynus derinį naujas derinys negautų jau esančio pavadinimo, kad „Mano deriniuose“ nebūtų dviejų vienodų.
4. Kaip vartotojas, noriu, kad numeriai tik didėtų, kad suprasčiau, kuris derinys naujausias.
5. Kaip vartotojas, kuris pats pavadino derinį „Derinys 7“, noriu, kad kitas be pavadinimo būtų „Derinys 8“, kad nesusidarytų dublikatas.
6. Kaip vartotojas, noriu pats pasirinkti bet kokį pavadinimą, net ir tokį, kokį jau turiu, kad programėlė manęs neribotų.
7. Kaip vartotojas, noriu, kad pavadinimo pradžios ir pabaigos tarpai būtų nukirpti, o vien iš tarpų sudarytas pavadinimas būtų laikomas tuščiu.
8. Kaip vartotojas, noriu, kad nepavyktų išsaugoti derinio, kuriame nėra nė vieno drabužio, kad sąraše neatsirastų tuščių kortelių.
9. Kaip vartotojas, noriu, kad derinys su vienu bet kokiu drabužiu (pvz., tik batais) būtų išsaugotas, kad galėčiau išsaugoti ir dalinį derinį.
10. Kaip vartotojas, noriu, kad atidarius išsaugotą derinį grįžtų tie patys drabužiai, spalvos, lytis, ūgis ir svoris.
11. Kaip vartotojas, noriu, kad naujausias derinys būtų sąrašo viršuje.
12. Kaip vartotojas, noriu, kad vėliau pakeitus avatarą ar drabužius jau išsaugotas derinys nepasikeistų.
13. Kaip vartotojas, kuris jau turi išsaugotų derinių su pasikartojančiais pavadinimais, noriu, kad jie liktų nepakeisti.
14. Kaip komandos narys, noriu, kad išsaugojimo taisykles tikrintų automatiniai testai, kad kitas pakeitimas jų netyčia nesugadintų.

## Įgyvendinimo sprendimai
- Naujas modulis „derinių sąrašas“ be jokios priklausomybės nuo puslapio (jokio `document`, `localStorage`). Veikia ir naršyklėje (paprastas `<script>`, įkeliamas prieš pagrindinį kodą), ir Node testuose.
- Dvi viešos funkcijos:
  - **pavadinimo parinkimas**: gauna esamų derinių sąrašą, grąžina „Derinys N“, kur N = didžiausias esamas „Derinys N“ numeris + 1 (jei tokių nėra – 1). Atpažįstami tik pavadinimai, tiksliai atitinkantys „Derinys“ + tarpas + sveikas skaičius.
  - **derinio pridėjimas**: gauna esamą sąrašą, dabartinę būseną (lytis, ūgis, svoris, apvilkti drabužiai, spalvos), vartotojo įvestą pavadinimą ir laiką. Jei apvilktų drabužių nėra – grąžina atsisakymą su priežastimi `"empty"` (tuščias) ir sąrašo nekeičia. Kitaip grąžina naują sąrašą su nauju deriniu pradžioje ir patį naują derinį.
  - Laikas paduodamas iš išorės, kad testai būtų nuspėjami.
  - Funkcijos nekeičia gauto sąrašo ir būsenos – grąžina naujus (kopijas).
- Derinio duomenų forma nesikeičia: `{ id, name, created, gender, height, weight, worn, tint }` – seni išsaugoti deriniai skaitomi kaip anksčiau.
- Ekrano kodas („Išsaugoti“ mygtukas) toliau rodo tuos pačius pranešimus, saugo į naršyklės atmintį ir perpiešia sąrašą – tik pačius sprendimus perduoda moduliui.

## Testavimo sprendimai
- Geras testas tikrina tik išorinę elgseną per viešas funkcijas, ne vidinę realizaciją. Laukiamos reikšmės – konkretūs pavyzdžiai (pvz., „turint Derinys 1 ir Derinys 3 → Derinys 4“), ne perskaičiuotos ta pačia formule.
- Testuojama tik viena siūlė (seam): derinių sąrašo modulis ir jo dvi funkcijos (patvirtinta grill-me Q8).
- Neautomatizuojama: mygtukas, pranešimai, kortelės ekrane – tikrinama rankomis.
- Įrankis: Node įmontuotas `node --test`, nieko nediegiant.
- Ankstesnių testų projekte nėra – tai pirmieji.

## Už apimties ribų
- Pavadinimo ilgio riba.
- Draudimas vartotojui įvesti pasikartojantį pavadinimą.
- Jau išsaugotų derinių pervadinimas ar duomenų migracija.
- Derinio atidarymas, trynimas ir „Atšaukti“ – logika lieka ekrano kode.
- Bet kokie vizualiniai pakeitimai.

## Papildomos pastabos
- Funkcijų stop – gruodžio 3 d.: tai ne nauja funkcija, o klaidos taisymas su testais.
- Gyva nuoroda veikia iš `main`, todėl darbas – atskiroje šakoje, sujungiama tik po rankinio patikrinimo.
