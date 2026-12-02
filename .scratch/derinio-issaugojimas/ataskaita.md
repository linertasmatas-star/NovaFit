# Savaitės užduotis: agentinės inžinerijos ciklas – NovaFit

**Pasirinkta core flow dalis:** derinio išsaugojimas („Susidėk derinį → Išsaugoti → Mano deriniai“).
**Rasta ir pataisyta klaida:** ištrynus derinį, naujas derinys be pavadinimo gaudavo jau esantį pavadinimą (du „Derinys 3“).
**Kodas:** GitHub šaka `derinio-issaugojimas` – https://github.com/linertasmatas-star/NovaFit/tree/derinio-issaugojimas

| Etapas | Naudotas skill'as | Kas išsaugota | Kaip sekėsi |
|---|---|---|---|
| Planas | /grill-me (grilling) | `intent.md` – 9 sprendimai | Prieš klausimus perskaitytas tikras kodas – taip rasta klaida. 2 klausimų raundai (6 + 3). Visur priimtos rekomenduotos atsakymų versijos. |
| Specifikacija | /to-spec | `spec.md` – 14 vartotojo istorijų, testuojama „siūlė“, kas už apimties | Sklandžiai; testų siūlė jau suderinta grilinime (Q8). |
| Užduotys | /to-tickets | `issues/01-…md`, `issues/02-…md` | 2 užduotys: 01 – „prefactor“ (logika į atskirą failą be elgsenos pakeitimų), 02 – klaidos taisymas; 02 priklauso nuo 01. |
| Kodas ir testai | /implement + /tdd | `assets/outfits.js`, `tests/outfits.test.js`, 3 commit'ai | Raudonas → žalias kiekviename pjūvyje. Klaidą atkuriantis testas buvo raudonas („Derinys 2“ vietoj „Derinys 3“), po taisymo – 11/11 žali. Patikrinta ir programėlė naršyklėje. |
| Peržiūra | /code-review | `review.md` | Du nepriklausomi peržiūrėtojai (taisyklės + specifikacija). 0 pažeidimų, 10 pastabų: 7 pataisytos atskiru commit'u, 2 pagrįstai paliktos, 1 – mano rankinis patikrinimas. |

**Įrodymai:** `evidence/zalias-testas.png` (11/11), `evidence/raudonas-testas.png` (tie patys testai su kodu prieš taisymą – 5 raudoni), naršyklės patikros įrašai.

## Refleksija

*(Juodraštis – perrašyk savo žodžiais.)*

**Kas pavyko.** Grilinimas privertė pirmiausia pažiūrėti į esamą kodą, ir būtent taip radome tikrą klaidą, kurios anksčiau nepastebėjome. TDD buvo prasmingas, nes testas pirmiausia parodė klaidą raudonai, o ne tiesiog patvirtino, kad kažkas veikia. Peržiūra rado dalykų, kurių pats nebūčiau pastebėjęs (pvz., žodis „Derinys“ dviejose vietose – pakeitus vieną, klaida grįžtų).

**Kas nepavyko / ką daryčiau kitaip.**
- Skill'ai buvo vykdomi pagal jų SKILL.md instrukcijas Claude pokalbyje (Claude.ai), ne kaip `/komandos` Claude Code. Skill'us įsikėliau į Claude, bet ciklą dariau pokalbyje, kur jie dar nebuvo prijungti.
- Grilinime priėmiau visas rekomendacijas. Klausimai buvo geri, bet kitą kartą norėčiau dėl kai kurių pasiginčyti, o ne tik sutikti.
- 01 užduotyje trys testai buvo pridėti iš karto, nors tdd skill'as sako – po vieną. Dalis 02 testų praėjo iš karto, nes taisymas juos jau apėmė (patikrinta, kad su senu kodu jie raudoni).
- Rankinio patikrinimo telefone dar reikia, prieš sujungiant į `main`.

**Kaip pritaikiau savo produktui.** Tai pirmas NovaFit kodas su automatiniais testais. Iki šiol viską tikrinome akimis. Kadangi komisija gaus gyvą nuorodą, pagrindinis srautas (susidėk → išsaugok → atidaryk) turi neužlūžti nuo kito pakeitimo – dabar tai tikrina 11 testų per sekundės dalį.

## Ryšys su startuoliu ir kaip sekasi

*(Juodraštis – papildyk savo žodžiais.)*

NovaFit – derinių kūrimo programėlė su avataru (2D ir 3D), savo spinta iš nuotraukų, stilistu ir parduotuvių skiltimi. Paskutinę savaitę kryptis pasislinko link „pasimatuok drabužį iš bet kurios parduotuvės ant savo avataro“; DI peržiūra jau veikia parduotuvės prekėms. Partnerių parduotuvių dar neturime – tai didžiausias neatsakytas verslo klausimas.

Toliau: funkcijų stop gruodžio 3 d., po to – tik klaidų taisymas, bandymai telefonuose ir pristatymas JA komisijai. Šis ciklas tinka būtent tam etapui: naujų funkcijų nebedarome, o tai, ką turime, turi patikimai veikti.
