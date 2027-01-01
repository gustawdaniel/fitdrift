# Meal corrections and the Rhoe theme

Decisions a maintainer needs to know.

- **Ingredients stay in `food_logs.meta.items`.** Old rows work without a data migration. New fields
  (`per100`, `source`, `ref`, `verified`…) are optional. `src/lib/meal.ts` holds all the arithmetic and is
  shared by server, UI and tests.
- **Corrections are operations, not new meals.** The UI, MCP (`correct_meal`) and the model all produce
  a list of `MealOp`. Gemini only picks operations; it can't rewrite a meal or touch an ingredient that
  wasn't mentioned. Totals come from per-100 g values, so repeated edits don't accumulate rounding.
- **Undo and conflicts.** Each change stores a snapshot in `meal_revisions`. `tag` (a hash of the row)
  detects that an entry changed since it was read; the API then answers 409 with the current entry.
- **Retries.** Writes accept `Idempotency-Key`. Queued meals carry the key as `client_key`, so a photo
  sent twice after a lost response is still one meal.
- **Offline outbox.** The Rhoe views store a meal in IndexedDB first and send it second. It is sent when
  the app is open; browsers such as Firefox have no Background Sync.
- **Voice** is recorded in the browser and sent as 16 kHz WAV, because Web Speech isn't available in Firefox.
- **Theme.** `src/lib/rhoe/rhoe.css` overrides the existing CSS tokens, so Charts and Settings follow.
  Today and Diary have separate components, and the default theme is unchanged. Panels are one
  static `border-image` plus gradients: no `backdrop-filter`, nothing animated. The fuel
  dial is one WebGL shader with no library: it starts at the bottom, a green needle marks the daily target,
  and the full circle is the target plus 30%. Above that it stays full and reads "2990+", on purpose: the
  diary keeps the exact numbers, the dial is not there to alarm anyone. The coloured parts are
  energy from protein, carbs and fat. It pauses when idle and falls back to plain SVG without WebGL.
- **Today (Rhoe theme)** always shows today; other days open in the diary, and `/?d=` redirects there.
- **Needle.** On Today the needle and the coloured parts tremble within a third of the typical error of the day's energy.
  The thin red arc shows its whole range. In the diary they stand still. The number never moves.
  Each ingredient keeps its error in `error` (0.25 = ±25%), set when it is estimated; older rows get it from their source.
  Errors add up within a meal and partly cancel between meals (`src/lib/uncertainty.ts`). Motion is in
  `src/lib/rhoe/needle.ts`: random steps, more often up, bouncing off the end of the range. It is off with reduced motion.

  | How it was logged | sure | typical | unsure |
  |---|---|---|---|
  | Photo | ±15% | ±25% | ±40% |
  | Description without weights | ±15% | ±20% | ±35% |
  | Weight given by the person, or a database product | | ±10% | |
  | Packaged product by barcode | | ±7% | |

  In a feeding trial models were off by 17 to 25% per meal from photos ([arXiv 2610.26538](https://arxiv.org/pdf/2610.26538)).
  Measured energy of snacks was mostly 0 to 14% above the label ([PMC3605747](https://pmc.ncbi.nlm.nih.gov/articles/PMC3605747)),
  a spread of about ±7%. The remaining figures are our choice. The model marks an ingredient as `weighed` only when its
  weight was given or shows on a kitchen scale.
- **Day view (Rhoe theme).** `/diary/<date>` shows one day: dial, tiles, a chart, a few facts and the meals. The chart
  stacks energy meal by meal over the middle half of the person's previous 28 days, counting only days where every meal
  has a time and at least five of them (`src/lib/dayCourse.ts`). A difference smaller than the estimates' error is
  reported as similar. Meals without a time are left out of the chart and counted below it.
- **Diary by week (Rhoe theme).** `/diary` shows one week from Monday, with arrows and a calendar that picks a week; `?w=` takes any date in it.
  The dial shows the average day and the tiles count days on target (`src/lib/week.ts`). Only finished days
  with entries count. The same tiles are left out of Charts in this theme.
- **Charts in the Rhoe theme.** The four daily charts become one stacked kcal chart with a clickable legend;
  with one macro left it shows grams and that macro's target. It also adds a calendar, a 24-hour meal clock,
  a food-to-macro flow, a macro triangle and vitamins/minerals against the daily norm. They are plain SVG in
  `src/lib/components/charts`, fed by `src/lib/chartData.ts`, and queried only when this theme is on. Days
  without entries are left out of averages, and nutrients missing from entries are shown as incomplete, not zero.
- **New tables/columns** (created at start): `meal_revisions`, `idempotency_keys`, `food_preferences`,
  `pending_meals.eaten_time/client_key/next_at`, `food_logs.logged_at`. All are removed with the account.
- Fonts: Oxanium and Smooch Sans, SIL OFL 1.1, licences next to the files.
