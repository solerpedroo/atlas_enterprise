SHELL := /bin/bash
.DEFAULT_GOAL := doctor
.NOTPARALLEL:
.PHONY: doctor bootstrap build up migrate seed smoke lint format test-unit test-integration test-contract test-security test-load test-solvers test-e2e test-resilience backup restore-test sbom verify down contracts assets-build assets-validate
assets-build:
	node scripts/3d/build_assets.mjs
	node scripts/3d/render_registry_doc.mjs
assets-validate:
	node scripts/3d/validate_assets.mjs
doctor:
	scripts/doctor
bootstrap:
	scripts/bootstrap
	uv sync --project services/engine --frozen --python 3.12
	cd apps/web && npm ci && ./node_modules/.bin/playwright install chromium
	$(MAKE) build
build:
	$(MAKE) assets-build
	$(MAKE) assets-validate
	scripts/maven package
	npm --prefix apps/web run build
	scripts/compose build
up:
	scripts/compose up -d
	scripts/wait
migrate:
	scripts/compose down
	scripts/compose up -d
	scripts/wait
seed:
	scripts/seed
smoke:
	scripts/browser -g 'G0.*autenticação'
lint:
	scripts/maven spotless:check
	cd services/engine && uv run --frozen ruff check && uv run --frozen ruff format --check && uv run --frozen mypy
	npm --prefix apps/web run lint
format:
	scripts/maven spotless:apply
	cd services/engine && uv run --frozen ruff check --fix && uv run --frozen ruff format
	cd apps/web && ./node_modules/.bin/prettier --write src e2e
test-unit:
	python3 -B scripts/test_browser_report.py
	scripts/maven test
	cd services/engine && uv run --frozen python -m pytest -q
	npm --prefix apps/web test
test-integration:
	scripts/test-ledger
	scripts/integration
contracts:
	scripts/contracts generate
test-contract:
	scripts/contracts
test-security:
	scripts/security-scan
	scripts/browser -g 'separação'
test-load:
	python3 -B scripts/perf-bench
test-solvers:
	cd services/engine && uv run --frozen python -m pytest -q tests/test_materials.py tests/test_scheduling.py tests/test_picking.py tests/test_cargo.py tests/test_routing.py tests/test_quay.py tests/test_yard.py tests/test_planning.py tests/test_simulation.py && uv run --frozen python -m atlas_engine.simulation_benchmark
sbom:
	python3 -B scripts/sbom
backup:
	scripts/backup
restore-test:
	scripts/restore-test
test-e2e:
	scripts/browser --grep-invert 'restart|G2 micro'
	scripts/integration
test-resilience:
	scripts/restart-test
.PHONY: test-traceability
test-traceability:
	python3 -B scripts/test_traceability.py
	python3 -B scripts/test_accept_g5.py
	python3 -B scripts/check_traceability.py
verify: test-traceability lint test-unit test-integration test-contract test-e2e
down:
	scripts/compose down

.PHONY: reset-demo
reset-demo:
	scripts/reset-demo

.PHONY: demo
demo:
	scripts/demo
