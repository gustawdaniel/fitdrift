# FitDrift — Jakość vs Koszt modeli AI (benchmark 40 ważonych dań)

> **Data pomiaru:** 2026-12-25 (uzupełnienie benchmarku bazowego z 2026-12-01).
> **Próbka:** 40 posiłków z [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k) (każdy składnik zważony na wadze w gramach), dokładnie ten sam prompt produkcyjny co w [`src/lib/server/gemini.ts`](../src/lib/server/gemini.ts).
> **Założenie miesięczne:** aktywny codzienny użytkownik = **120 analiz AI/mies.** (~4 posiłki dziennie). Orientacyjne przeliczenie PLN po ~4,0 zł/USD.

---

## 1. Po ludzku: czym mierzymy jakość (i dlaczego samo MAPE myli)

**MAPE** (*Mean Absolute Percentage Error*) to średni błąd procentowy na pojedynczym posiłku:

```text
błąd % posiłku = |szacunek modelu − prawda z wagi| / prawda z wagi × 100%
```

**Dlaczego samo MAPE bywa mylące?**
Jeśli na talerzu leży sama sałata za **20 kcal**, a model poda **60 kcal** (pomyłka o raptem 40 kcal — bez znaczenia dla bilansu dnia), to błąd procentowy wynosi aż **+200%** i mocno zawyża średnią. Dlatego oceniamy modele na **4 konkretnych, życiowych miarach**:

1. **Typowy błąd na normalnym posiłku (mediana % dla dań ≥150 kcal)** — dla połowy normalnych posiłków błąd jest **mniejszy** niż ta wartość. Przykład: `22%` oznacza, że przy posiłku 500 kcal model zwykle myli się o ≤110 kcal.
2. **Trafność ±30% (dania ≥150 kcal)** — w ilu procentach normalnych posiłków wynik mieści się w widełkach ±30% (posiłek 500 kcal oceniony między 350 a 650 kcal). **Im wyżej, tym lepiej.**
3. **Średni błąd w kcal (MAE ≥150 kcal)** — o ile kalorii średnio model myli się na normalnym posiłku. **Im mniej, tym lepiej.**
4. **Błąd bilansu łącznego (suma wszystkich 40 posiłków)** — kluczowa miara w skali tygodnia/miesiąca. Jeśli model myli się raz w górę, raz w dół, błędy się znoszą (`~0%`). Jeśli systematycznie zawyża (np. `+29%`), przekłamuje cały bilans miesięczny. **Im bliżej `0%`, tym lepiej.**

---

## 2. Decyzja produkcyjna: „Złoty środek” (`gemini-4-helium` `MINIMAL` + `gemini-3.1-flash-lite`)

Od **1 stycznia 2027** kończy się promocyjna stawka na `gemini-3.8-flash` i `gemini-3.6-flash` (ceny rosną 2×: z `$0.75/$3.75` do `$1.50/$7.50` za 1M tokenów). Tymczasem uruchomiony w grudniu 2026 **`gemini-4-helium`** ma stałą stawkę `$1.50/$7.50` (bez podwyżki od stycznia) i w trybie `thinkingLevel: MINIMAL` bije poprzedni układ w każdym wymiarze:

- **Koszt aktywnego użytkownika (120 analiz/mies.):** spada z **$2.20** (~8,80 zł od I 2027) do **$0.71** (~2,85 zł) — **3,1× taniej**.
- **Czas odpowiedzi (p50):** spada z **~70 s** do **~4 s** — **17× szybciej**.
- **Jakość na normalnych posiłkach (≥150 kcal):** typowy błąd spada z `31,0%` do **`21,7%`**, trafność ±30% rośnie z `48%` do **`60%`**, średni błąd w kcal spada do **`107 kcal`**, a błąd bilansu łącznego wynosi zaledwie **`+3,3%`**.
- **2. przebieg (14 mikroskładników):** zmiana `gemini-3.6-flash` (który zużywał ~900 tokenów rozumowania na każde wywołanie) na `gemini-3.1-flash-lite` (`$0.25/$1.50`, 0 tokenów rozumowania, ~0,7 s) tnie koszt mikro **~30×** (do ~$0.03/user/mies.) bez pogarszania makro z 1. przebiegu.

---

## 3. Pełna tabela: Jakość vs Koszt (cennik XII 2026 vs od I 2027)

Wszystkie konfiguracje zwracają **komplet: makro + 14 mikroskładników** (w 1 wywołaniu `+REQ` albo z 2. przebiegiem mikro na `gemini-3.1-flash-lite` za `+$0.03/mies.`). Stawki za 1M tokenów (input / output w tym thinking):

- `gemini-3.1-flash-lite`: `$0.25 / $1.50` (stała)
- `gemini-3.5-flash-lite`: `$0.30 / $2.50` (stała)
- `gemini-3.6-flash`, `gemini-3.7-flash`, `gemini-3.8-flash`: `$0.75 / $3.75` do 31.12.2026 → **`$1.50 / $7.50`** od 01.01.2027
- `gemini-4-helium`: `$1.50 / $7.50` (stała)

| Konfiguracja (makro + mikro) | Koszt XII 2026 (120/mies.) | Koszt od I 2027 (120/mies.) | Sufit 30/d (od I 2027) | Typowy błąd ≥150 kcal | Trafność ±30% (≥150 kcal) | Śr. błąd kcal (≥150 kcal) | Błąd bilansu (40 dań) | Makro B/T/W (MAE g) | Czas p50 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `3.1-flash-lite` + lite mikro | $0.13 (~0,50 zł) | **$0.13** (~0,50 zł) | $0.98 | 34,9% | 48% | 148 kcal | +29,2% | 10,2 / 7,7 / 7,7 | ~3 s |
| **`3.5-flash-lite` + lite mikro** *(budżet)* | **$0.17** (~0,70 zł) | **$0.17** (~0,70 zł) | **$1.28** | **23,6%** | **52%** | 138 kcal | **+2,1%** | 9,7 / 9,2 / 6,2 | **~2 s** |
| `3.5-flash-lite +REQ` (1 przebieg) | $0.20 (~0,80 zł) | $0.20 (~0,80 zł) | $1.50 | 38,3% | 44% | 149 kcal | +11,3% | 9,4 / 7,9 / 5,6 | 1,7 s |
| `3.1-flash-lite (MEDIUM)` + lite mikro | $0.22 (~0,90 zł) | $0.22 (~0,90 zł) | $1.65 | 33,2% | 44% | 152 kcal | +29,7% | 10,0 / 7,6 / 7,9 | ~3,5 s |
| `3.5-flash-lite (MEDIUM)` + lite mikro | $0.33 (~1,30 zł) | $0.33 (~1,30 zł) | $2.48 | 30,3% | 48% | 126 kcal | −2,6% | 8,7 / 8,3 / 6,7 | ~3,5 s |
| `3.6-flash (MINIMAL)` + lite mikro | $0.26 (~1,05 zł) | $0.50 (~2,00 zł) | $3.75 | 34,0% | 48% | 134 kcal | +7,5% | 8,2 / 7,4 / 5,9 | ~3,5 s |
| **`4-helium (MINIMAL)` + lite mikro** *(wdrożone)* | **$0.71** (~2,85 zł) | **$0.71** (~2,85 zł) | **$5.33** | **21,7%** | **60%** | **107 kcal** | **+3,3%** | **7,4 / 7,4 / 5,7** | **~4 s** |
| `3.8-flash (LOW +REQ)` (1 przebieg) | $0.39 (~1,55 zł) | $0.79 (~3,15 zł) | $5.93 | 33,2% | 44% | 130 kcal | +11,6% | 8,2 / 7,9 / 5,4 | 4,9 s |
| `4-helium (MINIMAL +REQ)` (1 przebieg) | $0.91 (~3,65 zł) | $0.91 (~3,65 zł) | $6.83 | 25,5% | 52% | 123 kcal | +3,4% | 8,3 / 6,4 / 5,3 | 3,2 s |
| `3.8-flash +REQ` (default, 1 przebieg)* | $0.69 (~2,75 zł) | $1.38 (~5,50 zł) | $10.32 | 24,8% | 56% | ~146 kcal | +17,6% | 7,8 / 7,4 / 5,9 | 34 s |
| **`4-helium (LOW +REQ)`** *(max jakość)* | **$1.66** (~6,65 zł) | **$1.66** (~6,65 zł) | **$12.45** | **23,2%** *(23,4% all)* | **60%** | **111 kcal** | **−1,7%** | **7,6 / 7,0 / 5,9** | **6,4 s** |
| Poprzednio: `3.8-flash` + `3.6-flash` mikro* | $1.10 (~4,40 zł) | **$2.20** (~8,80 zł) | **$16.50** | 31,0% | 48% | ~146 kcal | +12,9% | 7,8 / 7,0 / 5,7 | ~70 s |

*\* Pomiar bazowy z [`bench/multi_summary.json`](../bench/multi_summary.json). `gemini-2.5-flash` i `gemini-2.5-flash-lite` zwracają HTTP 404 (wycofane dla nowych kont).*

---

## 4. Wykresy (Jakość i Koszt)

```mermaid
xychart-beta
    title "Trafność ±30% na posiłkach ≥150 kcal (wyżej = lepiej)"
    x-axis ["3.5-lite ($0.17)", "3.6-MIN ($0.50)", "4-Helium MIN ($0.71)", "3.8-LOW ($0.79)", "4-Helium LOW ($1.66)", "Poprzednio ($2.20)"]
    y-axis "Trafność ±30% (%)" 35 --> 65
    bar [52, 48, 60, 44, 60, 48]
```

```mermaid
xychart-beta
    title "Koszt aktywnego użytkownika (120 analiz/mies., USD) — XII 2026 vs od I 2027"
    x-axis ["3.5-lite+m", "3.6-MIN+m", "4-Helium MIN+m", "3.8-LOW+REQ", "4-Helium LOW", "Poprzednio"]
    y-axis "USD / user / miesiąc" 0 --> 2.4
    bar [0.17, 0.26, 0.71, 0.39, 1.66, 1.10]
    bar [0.17, 0.50, 0.71, 0.79, 1.66, 2.20]
```

---

## 5. Kluczowe wnioski techniczne

1. **Dwa przebiegi nadal wygrywają z wymuszaniem `nutrients` w 1. wywołaniu:** na `4-helium MINIMAL` wymuszenie mikro w 1. przebiegu podnosi koszt (`$0.71 → $0.91`) i pogarsza typowy błąd (`21,7% → 25,5%`). Osobny przebieg na `3.1-flash-lite` kosztuje ~3 centy/mies. i nie psuje makro.
2. **`3.5-flash-lite` to bardzo dobra opcja budżetowa ($0.17/mies.):** w przeciwieństwie do `3.1-flash-lite` (+29% zawyżania), `3.5-flash-lite` ma bilans `+2,1%` i na posiłkach ≥150 kcal trafia `52%` w ±30% w 1,3 s. Słabszy jest tylko na drobnych przekąskach <150 kcal (mediana na wszystkich 40 daniach: 46,3%).
3. **Włączanie `thinking=MEDIUM` w modelach `lite` się nie opłaca:** 2–3× podnosi koszt, a na posiłkach ≥150 kcal nie poprawia trafności.
4. **Pełna widoczność kosztów w logach:** `gemini.ts` loguje `tokens_in`, `tokens_out` i `tokens_thought` dla obu przebiegów (`gemini_ok` oraz `gemini_micro_ok`).
