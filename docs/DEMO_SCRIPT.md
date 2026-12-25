# Roteiro de Demonstração Guiada (5–8 minutos) — Atlas Enterprise 1.0

Roteiro reproduzível sobre dados 100% fictícios em ambiente local (`http://localhost:8180`, `seed=42`).

## Preparação (1 minuto)
```bash
make doctor && make up && make smoke
```
Confirme os 6 contêineres saudáveis (`db`, `broker`, `auth`, `core`, `engine`, `web`) e faça login como `admin.demo` (ou abra janelas separadas para `planejamento.demo` e `porto.demo`).

## Passo 1 — Torre de Controle (1 min)
- Acesse a aba **Torre**.
- Mostre os indicadores reais vindos do PostgreSQL: OTIF, Lead Time médio/P95 com contagem censurada, pedidos em risco, paradas de máquina, contêineres no pátio e separação explícita entre **Custos Planejado / Realizado / Simulado**.
- Clique em **Avaliar regras de alerta** (deduplicação) e gere uma exportação **CSV (sanitizado)** ou **JSON**.

## Passo 2 — Pedido `KIT-A`, Produção e Fábrica 3D (`TWIN-02`, 1 min)
- Em **Pedidos** e **Produção**, mostre o `KIT-A` (`2 COMP-A + 1 COMP-B`), MRP (`ALG-01`), programação CP-SAT (`ALG-02`), Gantt e o gêmeo digital 3D da fábrica (`TWIN-02`) com inspeção e genealogia.

## Passo 3 — Armazém 3D (`TWIN-03`), Packing 3D (`TWIN-04`) e Roteamento (`TWIN-01`, 1,5 min)
- Em **Estoque → Planta do armazém**, exiba o gêmeo 3D (`TWIN-03`), coleta otimizada (`ALG-06`) e docas.
- Em **Transporte**, exiba o Estúdio de Carga 3D (`ALG-05` / `TWIN-04`), propostas de rota (`ALG-04`) no mapa offline (`TWIN-01`) e o portal móvel do motorista (`390px`).

## Passo 4 — Terminal Portuário, Cadeia Multimodal e Gêmeo 3D (`TWIN-05`, 1 min)
- Em **Porto** (como `porto.demo`), mostre a agenda de portão (`campus-3`), o pátio 3D com restrição de suporte e rearranjos `ALG-07-YARD`, o cais CP-SAT `ALG-07`, o manifesto interno fictício, a travessia `PORT-01 → PORT-02` e o gêmeo 3D portuário (`TWIN-05`, incluindo fallback 2D).

## Passo 5 — Estúdio de Planejamento Integrado (`ALG-03`/`ALG-09`, 1 min)
- Em **Planejamento** (como `planejamento.demo`), gere uma proposta integrada, compare `Baseline vs Proposta`, mostre o aviso de decomposição e aprove como `admin.demo` (separação de funções). Demonstre o bloqueio `409 STALE` em mutação concorrente e o replanejamento com `freezeDays`.

## Passo 6 — Laboratório de Simulação (`ALG-08`/`TWIN-06`) e Financeiro (1,5 min)
- Em **Simulação**, destaque o banner permanente **MODO SIMULAÇÃO** (zero escrita operacional), execute `S00` (baseline) e `S08` (falha combinada `S01+S02+S03`) com `seed=42`, navegue na linha do tempo com **Play/Step/Seek/Speed** e compare os KPIs lado a lado.
- Em **Financeiro**, mostre o fechamento do `KIT-A` (custo-base exato R$ 500,00 / R$ 25,00 por kit), rateio conservando centavos e a reabertura com separação de funções.

## Evidências e Capturas
- Capturas reais do laboratório em `docs/evidence/wave-03/` (Fábrica 3D), `wave-04/` (Armazém 3D), `wave-05/` (Carga 3D, Rede/Mapa e Portal Móvel), `wave-06/` (Porto 3D `port-twin.png`) e relatórios automatizados em `wave-07/` a `wave-10/`.
- Nota: gravação de vídeo MP4 não é executada automaticamente no ambiente headless; para gravar localmente, execute `PLAYWRIGHT_VIDEO=on scripts/browser ...`.
