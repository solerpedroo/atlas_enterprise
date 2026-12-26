# ADR 086 — Cinemática, Rigs Articulados, IK 6-DOF e MotionSpan Interruption-Aware (Onda 3D-04)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `ASSET-04`, `PHY-03`, `PHY-04`

## Contexto

Os equipamentos articulados do catálogo (robô 6 eixos, CNC, prensa hidráulica, esteiras, empilhadeira, AS/RS, docas, STS/RTG, locomotiva/vagões) exigem limites cinemáticos explícitos, cinemática inversa (IK) verificável para o braço robótico com rejeição de alvos fora do envelope ou em interferência, e avaliação de `MotionSpan` guiada exclusivamente pelo relógio lógico (com suporte a pausa, seek e interrupção sem animação aleatória fingindo produção).

## Decisão

1. **Solver analítico de Cinemática Inversa para o Robô 6 Eixos (`ikSolver.ts`)**:
   - Modela a cadeia cinemática real do asset `robot-6axis` (`baseHeight = 0.95 m`, `upperArm = 1.04 m`, `forearm = 0.92 m`, `wristFlange = 0.50 m`, limites angulares de cada junta).
   - Resolve `baseYaw`, `shoulderPitch`, `elbowPitch`, `wristPitch` analiticamente pela lei dos cossenos, valida alcance geométrico (`rMin <= d <= rMax`), limites de junta, altura mínima acima do piso (`y >= 0.25 m`) e interferência com caixas proibidas declaradas; rejeita explicitamente qualquer alvo inviável retornando `{ reachable: false, reason }`.
   - Fornece cinemática direta (`forwardKinematics6Axis`) para verificação cruzada de erro de ponta (`<= 0.02 m`).

2. **Avaliador de `MotionSpan` guiado pelo relógio lógico (`motionEvaluator.ts`)**:
   - Interpola determinísticamente fases de ciclo (`pick_place`, `press_stroke`, `cnc_cycle`, `forklift_lift`, `asrs_retrieve`, `sts_transfer`, `rail_bogie_curve`) em função de `logicalTimeMs` e estado (`RUNNING` / `PAUSED` / `INTERRUPTED` / `IDLE`).
   - Interrupção em `t_interrupt` congela imediatamente a pose exata reconstruível em seek/replay sem avançar estado operacional.

3. **Viewer de Mecanismos (`MechanismViewer.tsx`)**:
   - Permite inspecionar cada mecanismo articulado do catálogo, testar eixos/ranges manualmente dentro dos limites, enviar alvos IK 3D `(X, Y, Z)` (aceitando alvos válidos e rejeitando alvos fora do alcance), executar ciclos demonstrativos isolados e acoplar/desacoplar carga no socket sem duplicação.
