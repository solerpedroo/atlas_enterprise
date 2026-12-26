# Modelo Físico, Cinemático e Navegação — `PHYSICS_MODEL` (`PHY-01`–`07`, `NAV-01`–`08`)

## 1. Separação estrita de camadas (L0–L3)

- **L0 — Domínio transacional / eventos discretos (Core Java + SimPy):** autoridade absoluta de estoque, ordens, recursos, alocações, custódia e relógio lógico.
- **L1 — Planejamento espaço-temporal (Grafo + Reservas + Solver):** caminhos validados A*/Dijkstra, reservas exclusivas de corredores/blocos ferroviários/interseções, detecção de deadlock (*wait-for graph*) e resolução determinística.
- **L2 — Física operacional local (Rapier 3D WASM em Web Worker):** corpos rígidos (`STATIC`, `KINEMATIC`, `DYNAMIC`), colisores primitivos (`box`, `capsule`, `convex`), `layer masks`, sensores, juntas `prismatic`/`revolute` e laboratório isolado de queda/apoio/frenagem.
- **L3 — Apresentação e animação:** interpolação visual de `MotionSpan`, rigs articulados e IK 6-DOF.

## 2. Parâmetros normativos (`3D-03` / `3D-04`)

- Gravidade padrão: `g = -9.80665 m/s²` no eixo `Y`.
- Fixed timestep interativo: `dt = 1/60 s` (`16.6667 ms`), acumulador limitado a no máximo `4` substeps por frame (`maxFrameDt = 1/15 s`).
- Tolerâncias analíticas de verificação (`PHY-06`):
  - Objeto apoiado sobre plano estático: deriva vertical `|Δy| <= 0.01 m` após estabilização.
  - Queda livre sem arrasto: erro em relação a `y(t) = y0 - 0.5 * g * t²` dentro de `±2%` ou `±0.03 m`.
  - Juntas `prismatic`/`revolute`: violação de limite `<= 1e-3 m` / `<= 1e-2 rad`.
  - Ownership de grip/attach: exatamente 1 detentor por carga; zero duplicação.
- **Aviso científico:** parâmetros de massa, fricção, restituição e aceleração de frenagem/curva são sintéticos/experimentais. Este motor **não** realiza certificação estrutural, homologação de carga real, estabilidade naval, FEA/CFD nem controle de máquinas físicas.
