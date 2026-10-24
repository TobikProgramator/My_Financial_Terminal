.PHONY: setup dev backend frontend seed test test-backend test-frontend e2e lint build db-up db-down

setup:            ## Install backend (venv) and frontend dependencies, create DB and seed demo data
	cd backend && python3 -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install -q -r requirements.txt
	cd backend && [ -f .env ] || cp .env.example .env
	cd backend && .venv/bin/python -m app.cli init
	cd frontend && npm ci

dev:              ## Run API + web app (http://localhost:5173)
	./scripts/dev.sh

backend:          ## API only, with auto-reload
	cd backend && .venv/bin/uvicorn app.main:app --port 8000 --reload

frontend:         ## Web app only
	cd frontend && npx vite --port 5173

seed:             ## Re-ingest all enabled providers (demo dataset + optional live adapters)
	cd backend && .venv/bin/python -m app.cli seed

test: test-backend test-frontend

test-backend:
	cd backend && .venv/bin/pytest -q

test-frontend:
	cd frontend && npx vitest run

e2e:              ## Browser tests (starts its own servers on ports 8100/5180)
	cd frontend && npx playwright test

lint:
	cd backend && .venv/bin/ruff check app tests alembic
	cd frontend && npx tsc -b && npx eslint .

build:
	cd frontend && npm run build

db-up:            ## Start PostgreSQL in Docker (then set DATABASE_URL in backend/.env)
	docker compose up -d db

db-down:
	docker compose down
