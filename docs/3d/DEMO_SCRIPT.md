# Roteiro de Demonstração Guiada (8–12 min) — Atlas Digital Twin Engine 3D

Este roteiro segue a Seção 11.1 do `Atlas_Digital_Twin_Engine_Advanced_3D_Implementation_Plan.md`, com dados de laboratório persistidos e cenários sintéticos locais identificados na interface (`http://localhost:8180`).

## Pré-requisitos locais

```bash
make doctor
make up
make seed
make demo-3d
```

Acesse `http://localhost:8180`, clique em **Entrar** e autentique com `admin.demo` (senha em `.env` `DEMO_PASSWORD`). Clique no menu lateral em **Gêmeo 3D**.

## Sequência de 9 Passos

1. **Network World (`Onda 3D-06`):**
   - Abra a aba **Network World**. Observe a projeção WGS84 → ENU do corredor Campinas–Santos (`FAB-01`, `CD-01`, `RAIL-CAMP-01`, `PORT-01`) e o contador de chunks ativos/liberados.
   - Mantenha o filtro **KIT-A** e clique em **Simular Bloqueio de Via (DT-S08)** para observar o desvio de +18,5 km e o recálculo imediato de ETA (+35 min).
   - Teste o controle de **Hora** (dia/noite) e **Clima** (Sol/Chuva/Neblina) e observe o aviso explícito de que efeitos climáticos ilustrativos não alteram KPIs.
   - Selecione `FAB-01` e clique em **Entrar em FAB-01 (Cena Local)** (`E3D-01`).

2. **Smart Factory (`Onda 3D-07`):**
   - Observe a conservação estrita de `KIT-A` (`20/20` entre matéria-prima, WIP, fila e prontos), o braço articulado 6-DOF com IK validado e a rota AGV verificada.
   - Clique em **Avançar Produção (+2 un. KIT-A)** e depois em **Injetar Falha CNC-01 (DT-S01)**: o equipamento congela imediatamente, o botão de avanço é bloqueado e o replanejamento é proposto.
   - Alterne **Mapa de Calor (Utilização)**, **Corte do Galpão** e **Câmera Top-Down**.

3. **Armazém Robotizado (`Onda 3D-08`):**
   - Abra **Armazém 3D**, ative **Stress ≥ 1.000 Bins** (`1.080 bins` instanciados), acione **Simular Deadlock Corredor (DT-S03)** (verifique a resolução `AMR-02 → SIDING-N`) e **Bateria Baixa AMR (DT-S02)**.
   - No **Scan de Conferência**, teste um código inválido (rejeitado) e um código compatível com o bin selecionado (confirmado).

4. **Engenharia de Carga (`Onda 3D-09`):**
   - Abra **Cargo 3D**, inspecione o veículo rígido 2 eixos com reações dianteira/traseira calculadas e esfera vermelha de Centro de Massa (COM).
   - Clique em **Testar Edição Colidente (DT-S04)** e observe a violação `BOX_OVERLAP` bloqueando o botão **Confirmar Arranjo Validado**.
   - Ative **Carregar 200 Caixas (E3D-09)** no cavalo mecânico + semirreboque 13,6 m (com relatório honesto `N/A` para multi-eixo articulado), teste **Vista Explodida** e clique em **Lab Frenagem Rapier (DT-S05)** (execução isolada `SIMULATED`).

5. **Terminal Portuário & Ferrovia Intermodal (`Ondas 3D-10` e `3D-11`):**
   - Em **Porto 3D**, teste **Testar Içamento Tier-1 Bloqueado (E3D-11)** (interlock rejeita içar contêiner com outro acima), ative **Atraso Berço / STS-02 (DT-S06)** e **Stress 2.040 Contêineres**.
   - Em **Ferrovia 3D**, observe os 5 blocos reais do Core Java (`V68`), reserve `BLK-MAIN` para `TRN-01`, tente reservar intervalo sobreposto para `TRN-02` (recebendo `HTTP 409 Conflict` com sugestão de horário livre), feche um bloco e execute transbordo `ROAD → RAIL → PORT`.

6. **Data Center 3D (`Onda 3D-12`):**
   - Abra **Data Center 3D** (`V69`). Compare as métricas reais **OBSERVED** (`atlas-core`, `atlas-db`, `atlas-engine`), **NA** (`atlas-broker`), **ESTIMATED** (`ups-main-01`) e **SIMULATED** (`crac-unit-01`).
   - Clique em **Validar & Instalar no Rack** na posição ocupada `U12` e observe a rejeição autoritativa `HTTP 409` do Core/trigger PostgreSQL. Acione **Simular Falha Térmica CRAC (DT-S09)** confirmando isolamento total e ausência de controles de infraestrutura.

7. **Scene Studio (`Onda 3D-05`):**
   - Abra **Scene Studio**, mova/rotacione equipamentos com gizmos 3D ou campos numéricos, demonstre **Desfazer / Refazer**, force uma colisão (destacada pelo validador), corrija, salve rascunho no Core e alterne para o modo **Planta 2D**.

8. **Navegação 1k Agentes & Simulation Theater 3D (`Ondas 3D-13` e `3D-15`):**
   - Em **Navegação & 1k Agentes**, execute o lote determinístico de 1.000 agentes/24h (5–17 ms, hash `a74f3287`, 0 starvation).
   - Em **Simulation Theater 3D**, escolha **DT-S12 (Falha Combinada)**, compare KPIs contra o baseline **DT-S00**, avance pela linha do tempo de 10.000 eventos, clique em **Comparar com o Core** e exporte JSON/CSV. O JSON distingue leituras iguais, diferentes e indisponíveis. Os indicadores do cenário são sintéticos. Leituras iguais em dois instantes não garantem ausência de toda escrita.

9. **Encerramento Técnico:**
   - Alterne o tema claro/escuro no rodapé do menu, mostre a **Biblioteca 3D (40 Famílias)** e consulte [BENCHMARKS.md](BENCHMARKS.md) e [RELEASE_REPORT.md](RELEASE_REPORT.md) para os dados reais medidos.
