# 02: Pavadinimai „Derinys N“ nesikartoja

**What to build:** Vartotojas išsaugo derinį be pavadinimo ir jis gauna „Derinys N“, kur N didesnis už bet kurį esamą „Derinys N“ numerį – net ištrynus senesnį derinį ar pačiam įvedus „Derinys 7“. Programėlė niekada pati nesukuria pasikartojančio pavadinimo.

**Blocked by:** 01 (Derinių išsaugojimas per atskirą modulį).

**Status:** ready-for-agent

- [ ] Pirmas testas atkuria klaidą (turint „Derinys 2“, bet tik 1 derinį → senas kodas duoda „Derinys 2“) ir yra raudonas prieš taisymą.
- [ ] Tuščiame sąraše → „Derinys 1“.
- [ ] „Derinys 1“ ir „Derinys 3“ → „Derinys 4“.
- [ ] Vartotojo įvestas „Derinys 7“ → kitas „Derinys 8“.
- [ ] Kiti pavadinimai („Mokyklai“, „Derinys“, „Derinys 2b“) numeracijai įtakos neturi.
- [ ] Jau išsaugoti deriniai nekeičiami.
- [ ] `node --test` – žalia; rankinis patikrinimas programėlėje.
