# FitDrift

Self-hosted calorie and nutrition tracker with AI meal recognition. Snap a photo or type
"two eggs and a slice of rye bread", and FitDrift estimates calories, macros and micronutrients,
logs the meal and keeps track of your weight trend. It also exposes an MCP server, so you can log
and query your diary from Claude or any other MCP client.

<p align="center">
  <img src="docs/screenshots/diary.png" width="200" alt="Daily diary: calories and macros">
  <img src="docs/screenshots/meals.png" width="200" alt="Adding meals by text, photo or barcode">
  <img src="docs/screenshots/charts.png" width="200" alt="Charts: macros by time of day, calories, weight">
  <img src="docs/screenshots/rhoe.jpg" width="200" alt="Optional Rhoe theme: the day as a fuel gauge">
  <img src="docs/screenshots/mcp.png" width="200" alt="Connecting an AI agent over MCP">
</p>

> The UI is in Polish and dates use the `Europe/Warsaw` timezone. Food search works in Polish and English.

## Features

- **Meal from a photo or a description.** Gemini estimates the dish, portion, kcal, macros and
  detailed nutrients (sugars, fiber, sodium, fatty acids, vitamins, minerals). Photos are processed
  in a background queue and the meal is accepted automatically.
- **Ingredient-level corrections.** Change an amount, swap a product, add or remove an ingredient, or
  say what was wrong ("the mayo was light, the cheese was 40 g"). Only the named ingredients change,
  totals are recalculated, every change can be undone, and a swapped product is remembered.
- **Rhoe theme** (Settings → Motyw): its own Today and Diary views in Polish or English, voice
  logging, and an offline outbox that keeps photos on the phone until they are sent.
- **Barcode scanning** in the browser (ZXing) with product data from [Open Food Facts](https://world.openfoodfacts.org/).
- **Basic foods database** from [USDA FoodData Central](https://fdc.nal.usda.gov/) with Polish
  translations and household portions ("1 medium apple = 182 g").
- **Weight log** with charts and a daily summary against your targets.
- **Insights:** top products by kcal, sugars and sodium, a micronutrient balance, and
  weekday by time of day patterns (conclusions appear only with enough data).
- **MCP server** at `/mcp` (`add_meal`, `estimate_meal`, `search_food`, `get_day`, `get_summary`,
  `get_insights`, `get_meal`, `correct_meal`, `update_meal`, `delete_meal`, `log_weight`, `get_weight_history`, `set_goals`).
- **Multi-user** with Google sign-in, optional e-mail allowlist and personal API tokens.
- **Import from Lose It** (CSV export).
- **Installable** on a phone or desktop from the browser menu. It still needs a connection.

## Stack

SvelteKit 3 + Svelte 5, `adapter-node`, SQLite via the built-in `node:sqlite` (Node.js 26+),
Google Gemini, Docker.

## Quick start (development)

Requirements: Node.js 26+ and pnpm.

```sh
git clone https://github.com/gustawdaniel/fitdrift.git
cd fitdrift
make up
```

`make up` installs dependencies, creates `.env` from `.env.example`, imports the food database
(when the API keys are set) and starts the dev server at <http://localhost:5173>. Every step checks
what is already done and skips it, so you can run `make up` every time. Fill in at least
`GEMINI_API_KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.

The database is created automatically in `data/fitdrift.db` (git-ignored).

### Google sign-in

In Google Cloud Console create an OAuth client ID (type "Web application") and add the redirect URI
`http://localhost:5173/auth/google/callback` (and `https://<your-domain>/auth/google/callback` in production).

### Food database (optional, recommended)

Food search uses a local copy of USDA FoodData Central. Get a free key at
<https://fdc.nal.usda.gov/api-key-signup>, set `FDC_API_KEY` (and `GEMINI_API_KEY` for Polish
names) and run `make foods`, or just `make up`. It runs, only when needed:

```sh
node scripts/import-fdc.mjs              # basic foods with macros
node scripts/import-fdc-nutrients.mjs    # detailed nutrients per 100 g
node scripts/import-fdc-portions.mjs     # household portions
node scripts/translate-fdc.mjs           # Polish names (Gemini)
node scripts/translate-fdc-portions.mjs  # Polish portion labels (Gemini)
```

Without it, search still works with Open Food Facts only.

Other scripts:

- `scripts/import-loseit.mjs` imports a Lose It CSV export (`LOSEIT_DIR` points to the folder).
- `scripts/backfill-nutrients.mjs` estimates missing detailed nutrients for existing meals.

## Configuration

All settings come from environment variables (see [`.env.example`](.env.example)).

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | yes | Google AI Studio API key |
| `GEMINI_MODEL` | no | Model for meal recognition (default `gemini-4-helium`; see [cost & quality benchmark](docs/benchmark-cost-quality.md)) |
| `GEMINI_THINKING_LEVEL` | no | Thinking level for `GEMINI_MODEL` (`MINIMAL`, `LOW`, `MEDIUM`, or `DEFAULT`; default `MINIMAL`) |
| `GEMINI_MICRO_MODEL` | no | Model for the detailed-nutrients pass (default `gemini-3.1-flash-lite`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | OAuth client for Google sign-in |
| `OWNER_EMAIL` | no | Owner account: sees `/errors` and inherits data created before accounts existed |
| `ALLOWED_EMAILS` | no | Comma-separated allowlist; empty means anyone with a Google account |
| `AI_DAILY_LIMIT` | no | Daily AI meal analyses per account (photo/text and MCP); empty or 0 means no limit |
| `UNLIMITED_EMAILS` | no | Comma-separated accounts without the AI limit (the owner is always unlimited) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | no | Telegram notification to the owner on every new sign-up |
| `ORIGIN` | prod | Public URL of the app, e.g. `https://fitdrift.example.com` |
| `FDC_API_KEY` | scripts | USDA FoodData Central key for the import scripts |
| `S3_BUCKET` | no | Bucket for meal photos (uploaded with `s3cmd`); empty means photos are not stored |
| `S3_PHOTO_PREFIX` | no | Key prefix inside the bucket (default `fitdrift/food-photos`) |
| `S3_HOST`, `S3_HOST_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | no | S3-compatible endpoint and credentials; without them `s3cmd` uses `~/.s3cfg` |
| `OPERATOR_NAME`, `CONTACT_EMAIL` | prod | Shown in the privacy policy and terms |
| `FITDRIFT_DB` | no | Path to the SQLite database (default `data/fitdrift.db`) |

## Deployment

The image is built in GitHub Actions and published to `ghcr.io/gustawdaniel/fitdrift`.
To run it yourself, put `.env` next to [`compose.yaml`](compose.yaml) and:

```sh
docker compose up -d
```

The app listens on `127.0.0.1:3000`. Put a reverse proxy with TLS (Caddy, nginx) in front of it.
Data lives in `./data`, so back that directory up.

## MCP

Create a personal token in **Settings** and add the server to your MCP client:

```json
{
  "mcpServers": {
    "fitdrift": {
      "type": "http",
      "url": "https://<your-domain>/mcp",
      "headers": { "Authorization": "Bearer fd_..." }
    }
  }
}
```

A token has full access, read-only access (*Tylko odczyt*) or read and goals access (*Odczyt i cele*). A read-only token can use `get_day`, `get_meal`,
`get_summary`, `get_insights`, `get_weight_history`, `get_fitness_history` and `search_food`. It can't change the diary or spend the daily AI limit.
A read and goals token can also call `set_goals`, which sets the daily calorie limit, the protein minimum and the carb and fat limits.

## Privacy

FitDrift stores health data. Meal descriptions and photos are sent to Google Gemini for analysis,
and search queries go to Open Food Facts. Everything else stays in your SQLite database.

## Data sources

- [USDA FoodData Central](https://fdc.nal.usda.gov/): public domain (CC0)
- [Open Food Facts](https://world.openfoodfacts.org/): [ODbL](https://opendatacommons.org/licenses/odbl/1-0/)
- [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k) sample in `bench/`: CC BY 4.0

## License

[AGPL-3.0-only](LICENSE) © Daniel Gustaw. If you run a modified version as a network service,
you must make its source code available to its users.
