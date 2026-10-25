.PHONY: setup dev backend frontend seed test test-backend test-frontend e2e lint build db-up db-down

# The backend needs Python 3.11+. Pick the first suitable interpreter on PATH (override: make setup PYTHON=/path/to/python).
PYTHON ?= $(shell for p in python3.13 python3.12 python3.11 python3 python; do \
  if command -v $$p >/dev/null 2>&1 && $$p -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then command -v $$p; break; fi; done)

setup:            ## Install backend (venv) and frontend dependencies, create DB and load real data
	@if [ -z "$(PYTHON)" ]; then \
	  echo "ERROR: Python 3.11 or newer is required but was not found (macOS ships 3.9, which is too old)."; \
	  echo "  macOS:  brew install python@3.12      (or download from https://www.python.org/downloads/)"; \
	  echo "  Then re-run: make setup   (or: make setup PYTHON=/path/to/python3.12)"; \
	  exit 1; \
	fi
	@echo "Using $$($(PYTHON) --version) at $(PYTHON)"
	@if [ -x backend/.venv/bin/python ] && ! backend/.venv/bin/python -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then \
	  echo "Existing backend/.venv uses an unsupported Python - recreating it"; rm -rf backend/.venv; \
	fi
	cd backend && $(PYTHON) -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install -q -r requirements.txt
	cd backend && [ -f .env ] || cp .env.example .env
	cd backend && .venv/bin/python -m app.cli init
	cd frontend && npm ci

dev:              ## Run API + web app (http://localhost:5173)
	./scripts/dev.sh

backend:          ## API only, with auto-reload
	cd backend && .venv/bin/uvicorn app.main:app --port 8000 --reload

frontend:         ## Web app only
	cd frontend && npx vite --port 5173

seed:             ## Re-ingest all enabled providers (real sources; DEMO_DATA=true loads the test dataset)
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
