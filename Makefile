# FitDrift — przygotowanie środowiska i uruchomienie.
# Każdy krok najpierw sprawdza stan (pliki, zawartość bazy) i pomija się, jeśli jest już zrobiony,
# więc `make up` można odpalać za każdym razem.

SHELL := /bin/bash
COUNT := node scripts/db-count.mjs

# Klucz ustawiony w środowisku albo w .env (niepusty).
has_key = { [ -n "$${$(1):-}" ] || grep -qE '^$(1)=.+' .env 2>/dev/null; }

.PHONY: up setup foods data-dir fdc fdc-nutrients fdc-portions fdc-translate fdc-translate-portions dev build check docker-up

## up: przygotuj wszystko (zależności, .env, baza produktów) i uruchom serwer dev
up: setup dev

## setup: zależności + .env + dane, bez uruchamiania
setup: node_modules/.modules.yaml .env foods

node_modules/.modules.yaml: package.json pnpm-lock.yaml
	pnpm install --frozen-lockfile
	@touch $@

.env:
	cp .env.example .env
	@echo "→ Utworzono .env z .env.example — uzupełnij GEMINI_API_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (i FDC_API_KEY dla bazy produktów)."

data-dir:
	mkdir -p data

## foods: baza podstawowych produktów USDA z polskimi nazwami i porcjami
foods: data-dir fdc fdc-nutrients fdc-portions fdc-translate fdc-translate-portions

fdc: data-dir
	@if [ "$$($(COUNT) 'SELECT COUNT(*) FROM basic_foods')" -gt 0 ]; then \
		echo "✓ fdc: basic_foods już zaimportowane"; \
	elif ! $(call has_key,FDC_API_KEY); then \
		echo "⚠ fdc: brak FDC_API_KEY — pomijam bazę produktów (https://fdc.nal.usda.gov/api-key-signup)"; \
	else \
		node scripts/import-fdc.mjs; \
	fi

fdc-nutrients: fdc
	@if [ "$$($(COUNT) 'SELECT COUNT(*) FROM basic_foods')" -le 0 ]; then \
		echo "– fdc-nutrients: brak basic_foods, pomijam"; \
	elif [ "$$($(COUNT) 'SELECT COUNT(*) FROM basic_foods WHERE nutrients IS NOT NULL')" -gt 0 ]; then \
		echo "✓ fdc-nutrients: składniki szczegółowe już są"; \
	else \
		node scripts/import-fdc-nutrients.mjs; \
	fi

fdc-portions: fdc
	@if [ "$$($(COUNT) 'SELECT COUNT(*) FROM basic_foods')" -le 0 ]; then \
		echo "– fdc-portions: brak basic_foods, pomijam"; \
	elif [ "$$($(COUNT) 'SELECT COUNT(*) FROM basic_foods WHERE fdc_id NOT IN (SELECT fdc_id FROM food_portions_fetched)')" -eq 0 ]; then \
		echo "✓ fdc-portions: porcje już pobrane"; \
	else \
		node scripts/import-fdc-portions.mjs; \
	fi

fdc-translate: fdc
	@if [ "$$($(COUNT) 'SELECT COUNT(*) FROM basic_foods WHERE name_pl IS NULL')" -le 0 ]; then \
		echo "✓ fdc-translate: nazwy przetłumaczone (albo brak basic_foods)"; \
	elif ! $(call has_key,GEMINI_API_KEY); then \
		echo "⚠ fdc-translate: brak GEMINI_API_KEY — pomijam tłumaczenie nazw"; \
	else \
		node scripts/translate-fdc.mjs; \
	fi

fdc-translate-portions: fdc-portions
	@if [ "$$($(COUNT) 'SELECT COUNT(*) FROM food_portions WHERE label_pl IS NULL')" -le 0 ]; then \
		echo "✓ fdc-translate-portions: porcje przetłumaczone (albo brak porcji)"; \
	elif ! $(call has_key,GEMINI_API_KEY); then \
		echo "⚠ fdc-translate-portions: brak GEMINI_API_KEY — pomijam tłumaczenie porcji"; \
	else \
		node scripts/translate-fdc-portions.mjs; \
	fi

## dev: serwer deweloperski (http://localhost:5173)
dev:
	pnpm dev

build: node_modules/.modules.yaml
	pnpm build

check: node_modules/.modules.yaml
	pnpm check

## docker-up: obraz z ghcr.io przez compose.yaml (produkcyjnie)
docker-up: .env data-dir
	docker compose up -d
