# Intent: derinio išsaugojimas be pasikartojančių pavadinimų

*Sukurta per /grill-me (grilling) sesiją, 2026-12-02. Sprendimus priėmė Matas.*

## Ką norime pasiekti
Derinio išsaugojimo logiką („Išsaugoti“ mygtukas pagrindiniame ekrane) iškelti iš `index.html` į atskirą, testais patikrinamą failą ir pataisyti rastą klaidą.

## Rasta klaida
Derinys be pavadinimo gauna vardą „Derinys {derinių skaičius + 1}“. Turint „Derinys 1“ ir „Derinys 2“, ištrynus pirmąjį ir išsaugojus naują, jis vėl vadinasi „Derinys 2“ – du vienodi pavadinimai, vartotojas nebeatskiria, kuris kuris.

## Kodėl dabar
Komisija gaus gyvą programėlės nuorodą. Derinių išsaugojimas – pagrindinio srauto dalis (susidėk → išsaugok → atidaryk vėl), todėl jis turi būti patikrintas testu, ne tik akimis. Tai pirmas NovaFit kodas, uždengtas automatiniais testais.

## Sprendimai (grill-me)
| # | Klausimas | Sprendimas |
|---|---|---|
| Q1 | Apimtis | Tik logika į atskirą failą + testai + pavadinimų klaidos taisymas. Vartotojo matoma programėlė (mygtukai, tekstai, išvaizda) nesikeičia. |
| Q2 | Tuščias derinys | Kaip dabar: išsaugoti galima, jei apvilktas bent vienas bet koks drabužis. |
| Q3 | Numeracija be pavadinimo | Didžiausias esamas „Derinys N“ + 1 (turi 1 ir 3 → naujas 4). Numeriai tik didėja. |
| Q4 | Vienodi vartotojo įvesti pavadinimai | Leidžiami – tai vartotojo pasirinkimas. |
| Q5 | Pavadinimo ilgio riba | Ne šį kartą (nauja elgsena, už apimties ribų). |
| Q6 | Kaip įkelti | Atskira šaka; į `main` – tik kai testai žali ir Matas rankomis patikrina programėlę. |
| Q7 | Rankomis įvestas „Derinys 7“ | Skaičiuojamas: kitas be pavadinimo bus „Derinys 8“. |
| Q8 | Ką tikrina testai | Vienas modulis su dviem viešomis funkcijomis: pavadinimo parinkimas ir derinio pridėjimas į sąrašą. Mygtukai ir ekranas – rankinis patikrinimas. Testai – `node --test`, be įdiegimų. |
| Q9 | Jau išsaugoti deriniai | Nekeičiami; taisymas galioja tik naujai išsaugomiems. |

## Kaip žinosime, kad pavyko
- Automatiniai testai žali.
- Rankinis patikrinimas programėlėje: išsaugoti derinį be pavadinimo → ištrinti seną → išsaugoti naują → pavadinimai nesikartoja; perkrovus puslapį viskas išlieka.
