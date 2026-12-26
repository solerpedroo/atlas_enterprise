SHELL := /bin/bash
.DEFAULT_GOAL := doctor
.NOTPARALLEL:
.PHONY: doctor bootstrap build up migrate seed smoke lint format test-unit test-integration test-contract test-security test-load test-solvers test-e2e test-resilience backup restore-test sbom verify down contracts assets-build assets-validate test-3d-unit test-3d-contract test-3d-integration test-3d-e2e test-3d-physics test-3d-navigation test-3d-replay test-3d-security test-3d-traceability bench-3d demo-3d verify-3d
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

test-3d-traceability:
	python3 -B scripts/3d/test_traceability.py
	python3 -B scripts/3d/check_traceability.py

test-3d-unit:
	scripts/maven test -Dtest=TwinLayoutValidatorTest,RailDispatchValidatorTest,DcRackValidationTest,ArchitectureTest
	npm --prefix apps/web test -- src/features/twin

test-3d-contract:
	$(MAKE) assets-validate
	$(MAKE) test-contract

test-3d-physics:
	npm --prefix apps/web test -- src/features/twin/engine/physics src/features/twin/engine/kinematics src/features/twin/cargo

test-3d-navigation:
	npm --prefix apps/web test -- src/features/twin/engine/navigation src/features/twin/rail
	node scripts/3d/bench_agents.mjs

test-3d-replay:
	npm --prefix apps/web test -- src/features/twin/theater

test-3d-integration:
	scripts/browser -g 'G3D-01|G3D-11|G3D-12'

test-3d-e2e:
	scripts/browser -g 'G3D-01|G3D-02|G3D-03|G3D-04|G3D-05|G3D-06|G3D-07|G3D-08|G3D-09|G3D-10|G3D-11|G3D-12|G3D-13|G3D-15|G3D-16'

test-3d-security:
	scripts/security-scan
	scripts/browser -g 'G3D-01|G3D-11|G3D-12|G3D-16'

bench-3d:
	node scripts/3d/bench_agents.mjs
	node scripts/3d/bench_3d.mjs

demo-3d:
	@echo "Atlas Digital Twin Engine 3D Demo — consulte docs/3d/DEMO_SCRIPT.md e acesse http://localhost:8180 -> aba 'Gêmeo 3D'"
	scripts/wait

verify-3d: test-3d-traceability assets-validate lint test-3d-unit test-3d-contract test-integration test-3d-physics test-3d-navigation test-3d-replay test-3d-e2e test-3d-security bench-3d
	python3 -B scripts/3d/check_traceability.py --release
