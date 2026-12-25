import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "./session";
import { pages } from "./transportPages";
import type { components } from "./schema";

type M = components["schemas"];
type Block = Required<M["PortBlock"]>;
type Box = Required<M["PortContainer"]>;
type Reservation = Omit<
  Required<M["GateReservation"]>,
  "position" | "arrivedAt" | "checkedAt" | "queueNumber"
> & {
  position?: string;
  arrivedAt?: string;
  checkedAt?: string;
  gateOutAt?: string;
  queueNumber?: number;
};

type YardSlot = {
  blockId: string;
  block: string;
  bay: number;
  row: number;
  tier: number;
  containerId: string;
  container: string;
  feet: number;
  heightMm: number;
  grossG: number;
  placedAt: string;
  blocked: boolean;
};

type TerminalMove = {
  id: string;
  containerId: string;
  container: string;
  kind: string;
  fromStage: string;
  toStage: string;
  fromBlock?: string | null;
  fromBay?: number | null;
  fromRow?: number | null;
  fromTier?: number | null;
  toBlock?: string | null;
  toBay?: number | null;
  toRow?: number | null;
  toTier?: number | null;
  reason: string;
  occurredAt: string;
};

type YardPlanResult = {
  algorithmId: string;
  status: string;
  selected?: string | null;
  reason?: string | null;
  score?: { movements: number; rehandles: number; completed: number } | null;
  baselineScore?: {
    movements: number;
    rehandles: number;
    completed: number;
  } | null;
  moves: {
    kind: string;
    container: string;
    source?: { block: string; bay: number; row: number; tier: number } | null;
    target?: { block: string; bay: number; row: number; tier: number } | null;
  }[];
};

type YardRun = {
  id: string;
  state: string;
  createdAt: string;
  finishedAt?: string | null;
  inputHash: string;
  result?: YardPlanResult | null;
};

const moveLabels: Record<string, string> = {
  STORE_DIRECT: "Armazenagem direta",
  GATE_IN_YARD: "Gate-out para pátio",
  REHANDLE: "Rearranjo de pilha",
  TO_BERTH: "Transferência ao berço",
  LOAD_VESSEL: "Carregamento em navio",
};

const posLabel = (
  block?: string | null,
  bay?: number | null,
  row?: number | null,
  tier?: number | null,
) => (block ? `${block} B${bay}-F${row}-N${tier}` : "—");

export default function PortYard({
  tenant,
  site,
  zone,
  blocks,
  containers,
  write,
}: {
  tenant: string;
  site: string;
  zone: string;
  blocks: Block[];
  containers: Box[];
  write: boolean;
}) {
  const [mode, setMode] = useState<
    "none" | "gate-out" | "store" | "rehandle" | "plan"
  >("none");
  const [notice, setNotice] = useState("");
  const [planTasks, setPlanTasks] = useState<
    { kind: "STORE" | "RETRIEVE"; containerId: string }[]
  >([]);
  const [taskKind, setTaskKind] = useState<"STORE" | "RETRIEVE">("STORE");
  const [taskBox, setTaskBox] = useState("");
  const last = useRef<{ body: string; key: string } | null>(null);
  const cache = useQueryClient();

  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  });

  const slots = useQuery({
    queryKey: ["port", tenant, site, "yard-slots"],
    queryFn: () => pages<YardSlot>("port/yard/slots?siteId=" + site, tenant),
  });

  const moves = useQuery({
    queryKey: ["port", tenant, site, "yard-moves"],
    queryFn: () =>
      api<TerminalMove[]>("port/yard/moves?siteId=" + site, tenant),
  });

  const plans = useQuery({
    queryKey: ["port", tenant, site, "yard-plans"],
    queryFn: () => api<YardRun[]>("port/yard/plans?siteId=" + site, tenant),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.state === "QUEUED") ? 1200 : false,
  });

  const gates = useQuery({
    queryKey: ["port", tenant, site, "gates-checked"],
    queryFn: () =>
      api<Reservation[]>(
        "port/gates?siteId=" + site + "&history=false&page=0",
        tenant,
      ),
  });

  const send = useMutation({
    mutationFn: async ({
      path,
      data,
    }: {
      path: string;
      data: Record<string, unknown>;
    }) => {
      const body = JSON.stringify({ path, data });
      if (last.current?.body !== body)
        last.current = { body, key: crypto.randomUUID() };
      return api<{ id: string }>(path, tenant, data, last.current.key);
    },
    onSuccess: (_, vars) => {
      setNotice(
        vars.path.endsWith("/plans")
          ? "Cálculo ALG-07-YARD enviado ao motor."
          : "Movimentação de pátio registrada com sucesso.",
      );
      setMode("none");
      setPlanTasks([]);
      cache.invalidateQueries({ queryKey: ["port", tenant, site] });
    },
  });

  const occupiedIds = new Set((slots.data ?? []).map((s) => s.containerId));
  const checkedGates = (gates.data ?? []).filter(
    (g) => g.position === "AT_GATE" && g.checkedAt && !g.gateOutAt,
  );
  const topSlots = (slots.data ?? []).filter((s) => !s.blocked);
  const freeBoxes = containers.filter((c) => !occupiedIds.has(c.id));
  const boxMap = new Map(containers.map((c) => [c.id, c.code]));

  return (
    <section aria-label="Pátio e movimentação de contêineres">
      <header>
        <div>
          <h2>Pátio de contêineres · Ocupação e rearranjos</h2>
          <p>
            Slots físicos validados (suporte inferior e topo desimpedido) e
            planejamento ALG-07-YARD.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              slots.refetch();
              moves.refetch();
              plans.refetch();
              gates.refetch();
            }}
          >
            <RefreshCw />
            Atualizar pátio
          </button>
          {write && (
            <>
              <button
                onClick={() => {
                  setNotice("");
                  send.reset();
                  setMode("gate-out");
                }}
              >
                Gate-out para pátio
              </button>
              <button
                onClick={() => {
                  setNotice("");
                  send.reset();
                  setMode("store");
                }}
              >
                Armazenar contêiner
              </button>
              <button
                onClick={() => {
                  setNotice("");
                  send.reset();
                  setMode("rehandle");
                }}
              >
                Rearranjar pilha
              </button>
              <button
                className="primary"
                onClick={() => {
                  setNotice("");
                  send.reset();
                  setMode("plan");
                }}
              >
                Planejar pátio (ALG-07)
              </button>
            </>
          )}
        </div>
      </header>

      {notice && <p role="status">{notice}</p>}
      {send.error && <p role="alert">{send.error.message}</p>}

      {mode === "gate-out" && (
        <form
          className="port-form"
          aria-label="Registrar gate-out para pátio"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            send.mutate({
              path: "port/yard/gate-out",
              data: {
                siteId: site,
                appointmentId: String(f.get("appointmentId")),
                blockId: String(f.get("blockId")),
                bay: Number(f.get("bay")),
                row: Number(f.get("row")),
                tier: Number(f.get("tier")),
                reason: String(f.get("reason")).trim(),
              },
            });
          }}
        >
          <h3>Gate-out do portão para o pátio</h3>
          <fieldset disabled={send.isPending}>
            <label>
              Agendamento com check-in concluído
              <select name="appointmentId" required>
                <option value="">Selecione</option>
                {checkedGates.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.container} · {g.vehicle} ({g.gate} faixa {g.channel})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bloco de destino
              <select name="blockId" required>
                <option value="">Selecione</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} ({b.feet} pés · {b.bays}×{b.rows}×{b.tiers})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Baia
              <input
                name="bay"
                type="number"
                min={1}
                max={100}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Fileira
              <input
                name="row"
                type="number"
                min={1}
                max={32}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Nível (tier)
              <input
                name="tier"
                type="number"
                min={1}
                max={10}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Motivo da entrada no pátio
              <input name="reason" required maxLength={200} />
            </label>
            <div className="flex gap-2">
              <button className="primary" type="submit">
                Confirmar gate-out
              </button>
              <button type="button" onClick={() => setMode("none")}>
                Cancelar
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {mode === "store" && (
        <form
          className="port-form"
          aria-label="Armazenar contêiner no pátio"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            send.mutate({
              path: "port/yard/store",
              data: {
                siteId: site,
                containerId: String(f.get("containerId")),
                blockId: String(f.get("blockId")),
                bay: Number(f.get("bay")),
                row: Number(f.get("row")),
                tier: Number(f.get("tier")),
                reason: String(f.get("reason")).trim(),
              },
            });
          }}
        >
          <h3>Armazenar contêiner no pátio</h3>
          <fieldset disabled={send.isPending}>
            <label>
              Contêiner
              <select name="containerId" required>
                <option value="">Selecione</option>
                {freeBoxes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.feet} pés
                  </option>
                ))}
              </select>
            </label>
            <label>
              Bloco
              <select name="blockId" required>
                <option value="">Selecione</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} ({b.feet} pés · {b.bays}×{b.rows}×{b.tiers})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Baia
              <input
                name="bay"
                type="number"
                min={1}
                max={100}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Fileira
              <input
                name="row"
                type="number"
                min={1}
                max={32}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Nível (tier)
              <input
                name="tier"
                type="number"
                min={1}
                max={10}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Motivo
              <input name="reason" required maxLength={200} />
            </label>
            <div className="flex gap-2">
              <button className="primary" type="submit">
                Confirmar armazenagem
              </button>
              <button type="button" onClick={() => setMode("none")}>
                Cancelar
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {mode === "rehandle" && (
        <form
          className="port-form"
          aria-label="Rearranjar contêiner no pátio"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            send.mutate({
              path: "port/yard/rehandle",
              data: {
                siteId: site,
                containerId: String(f.get("containerId")),
                targetBlockId: String(f.get("targetBlockId")),
                targetBay: Number(f.get("targetBay")),
                targetRow: Number(f.get("targetRow")),
                targetTier: Number(f.get("targetTier")),
                reason: String(f.get("reason")).trim(),
              },
            });
          }}
        >
          <h3>Rearranjar contêiner (topo de pilha)</h3>
          <fieldset disabled={send.isPending}>
            <label>
              Contêiner no pátio
              <select name="containerId" required>
                <option value="">Selecione</option>
                {topSlots.map((s) => (
                  <option key={s.containerId} value={s.containerId}>
                    {s.container} · {posLabel(s.block, s.bay, s.row, s.tier)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Novo bloco
              <select name="targetBlockId" required>
                <option value="">Selecione</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} ({b.feet} pés)
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nova baia
              <input
                name="targetBay"
                type="number"
                min={1}
                max={100}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Nova fileira
              <input
                name="targetRow"
                type="number"
                min={1}
                max={32}
                defaultValue={2}
                required
              />
            </label>
            <label>
              Novo nível
              <input
                name="targetTier"
                type="number"
                min={1}
                max={10}
                defaultValue={1}
                required
              />
            </label>
            <label>
              Motivo do rearranjo
              <input name="reason" required maxLength={200} />
            </label>
            <div className="flex gap-2">
              <button className="primary" type="submit">
                Confirmar rearranjo
              </button>
              <button type="button" onClick={() => setMode("none")}>
                Cancelar
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {mode === "plan" && (
        <form
          className="port-form"
          aria-label="Calcular plano de pátio ALG-07"
          onSubmit={(e) => {
            e.preventDefault();
            if (!planTasks.length) return;
            const f = new FormData(e.currentTarget);
            send.mutate({
              path: "port/yard/plans",
              data: {
                siteId: site,
                tasks: planTasks,
                timeLimitMs: 3000,
                reason: String(f.get("reason")).trim(),
              },
            });
          }}
        >
          <h3>Planejar pátio (ALG-07-YARD)</h3>
          <div className="flex flex-wrap gap-2 items-end">
            <label>
              Tarefa
              <select
                value={taskKind}
                onChange={(e) =>
                  setTaskKind(e.target.value as "STORE" | "RETRIEVE")
                }
              >
                <option value="STORE">Armazenar (STORE)</option>
                <option value="RETRIEVE">Retirar (RETRIEVE)</option>
              </select>
            </label>
            <label>
              Contêiner
              <select
                value={taskBox}
                onChange={(e) => setTaskBox(e.target.value)}
              >
                <option value="">Selecione</option>
                {containers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {occupiedIds.has(c.id) ? "No pátio" : "Fora"}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!taskBox}
              onClick={() => {
                setPlanTasks((prev) => [
                  ...prev,
                  { kind: taskKind, containerId: taskBox },
                ]);
                setTaskBox("");
              }}
            >
              Incluir tarefa
            </button>
          </div>
          {planTasks.length > 0 && (
            <ul>
              {planTasks.map((t, i) => (
                <li key={i}>
                  {i + 1}. {t.kind} ·{" "}
                  {boxMap.get(t.containerId) ?? t.containerId}
                </li>
              ))}
            </ul>
          )}
          <fieldset disabled={send.isPending}>
            <label>
              Motivo do planejamento
              <input name="reason" required maxLength={200} />
            </label>
            <div className="flex gap-2">
              <button
                className="primary"
                type="submit"
                disabled={!planTasks.length}
              >
                Calcular plano de pátio
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("none");
                  setPlanTasks([]);
                }}
              >
                Cancelar
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {slots.isPending ? (
        <p>Consultando ocupação do pátio…</p>
      ) : slots.error ? (
        <p role="alert">{slots.error.message}</p>
      ) : !slots.data.length ? (
        <p>Nenhum contêiner posicionado no pátio no momento.</p>
      ) : (
        <div
          className="port-scroll"
          tabIndex={0}
          role="region"
          aria-label="Slots ocupados no pátio"
        >
          <table aria-label="Ocupação física do pátio">
            <thead>
              <tr>
                {[
                  "Posição",
                  "Contêiner",
                  "Tamanho",
                  "Massa bruta",
                  "Acesso",
                  "Posicionado em",
                ].map((c) => (
                  <th scope="col" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slots.data.map((s) => (
                <tr key={s.containerId}>
                  <td>{posLabel(s.block, s.bay, s.row, s.tier)}</td>
                  <td>{s.container}</td>
                  <td>{s.feet} pés</td>
                  <td>{(s.grossG / 1000).toLocaleString("pt-BR")} kg</td>
                  <td>
                    {s.blocked
                      ? "Bloqueado (contêiner acima)"
                      : "Acessível no topo"}
                  </td>
                  <td>{date.format(new Date(s.placedAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {plans.data && plans.data.length > 0 && (
        <div
          className="port-scroll"
          tabIndex={0}
          role="region"
          aria-label="Propostas ALG-07-YARD"
        >
          <h3>Propostas de pátio (ALG-07-YARD)</h3>
          <table aria-label="Execuções ALG-07-YARD">
            <thead>
              <tr>
                {[
                  "Execução",
                  "Estado",
                  "Política",
                  "Movimentos",
                  "Rearranjos",
                  "Baseline",
                ].map((c) => (
                  <th scope="col" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {plans.data.map((r) => (
                <tr key={r.id}>
                  <td>{r.id.slice(0, 8)}</td>
                  <td>{r.state}</td>
                  <td>{r.result?.selected ?? "—"}</td>
                  <td>{r.result?.score?.movements ?? "—"}</td>
                  <td>{r.result?.score?.rehandles ?? "—"}</td>
                  <td>
                    {r.result?.baselineScore
                      ? `${r.result.baselineScore.movements} mov / ${r.result.baselineScore.rehandles} rearr.`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {moves.data && moves.data.length > 0 && (
        <div
          className="port-scroll"
          tabIndex={0}
          role="region"
          aria-label="Movimentações do pátio"
        >
          <h3>Histórico de movimentações</h3>
          <table aria-label="Trilha de movimentações do terminal">
            <thead>
              <tr>
                {[
                  "Instante",
                  "Contêiner",
                  "Operação",
                  "Origem",
                  "Destino",
                  "Motivo",
                ].map((c) => (
                  <th scope="col" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {moves.data.map((m) => (
                <tr key={m.id}>
                  <td>{date.format(new Date(m.occurredAt))}</td>
                  <td>{m.container}</td>
                  <td>{moveLabels[m.kind] ?? m.kind}</td>
                  <td>
                    {m.fromStage}{" "}
                    {m.fromBlock
                      ? `(${posLabel(m.fromBlock, m.fromBay, m.fromRow, m.fromTier)})`
                      : ""}
                  </td>
                  <td>
                    {m.toStage}{" "}
                    {m.toBlock
                      ? `(${posLabel(m.toBlock, m.toBay, m.toRow, m.toTier)})`
                      : ""}
                  </td>
                  <td>{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
