import FieldReturn from "./FieldReturn";
import { DriverRecovery } from "./RecoveryPlan";
import RescueHandover from "./RescueHandover";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "./session";
import type { components } from "./schema";

type M = components["schemas"];
type Mission = Required<M["RescueMission"]>;
type Move = Required<M["RescueMove"]>;
const root = "driver/rescues";
const labels: Record<Move["action"], string> = {
  LOCATE: "Confirmar ponto de encontro",
  DEPART: "Partir para o socorro",
  ARRIVE: "Confirmar chegada ao encontro",
};

export function RescueProgress({ mission: m }: { mission: Mission }) {
  const time = (date: string | number) =>
    new Date(date).toLocaleString("pt-BR", { timeZone: m.zone });
  if (!m.locatedAt)
    return (
      <p>Aguardando o motorista original confirmar o ponto de encontro.</p>
    );
  return (
    <div className="driver-notes">
      <b>{m.vertices.join(" → ")}</b>
      <p>
        {m.meters.toLocaleString("pt-BR")} m · {m.seconds} s · Rede sintética
      </p>
      <small>Ponto confirmado em {time(m.locatedAt)}</small>
      {m.departedAt && (
        <p>
          Saída em {time(m.departedAt)} · Chegada mínima em{" "}
          {time(Date.parse(m.departedAt) + m.seconds * 1000)}
        </p>
      )}
      {m.arrivedAt && (
        <p role="status">
          {m.custody?.transferredAt
            ? "Chegada ao ponto de encontro em "
            : "Equipe no ponto de encontro desde "}
          {time(m.arrivedAt)}.{" "}
          {m.custody?.transferredAt
            ? "Custódia transferida para " +
              m.vehicle +
              " em " +
              time(m.custody.transferredAt) +
              "."
            : "A carga permanece com o motorista original."}
        </p>
      )}
    </div>
  );
}

function MissionCard({
  mission: m,
  tenant,
}: {
  mission: Mission;
  tenant: string;
}) {
  const [point, setPoint] = useState("");
  const [reason, explain] = useState("");
  const [now, setNow] = useState(Date.now);
  const cache = useQueryClient();
  const last = useRef({ payload: "", key: "" });
  const action: Move["action"] | null = m.original
    ? !m.locatedAt
      ? "LOCATE"
      : null
    : !m.locatedAt || m.arrivedAt
      ? null
      : m.departedAt
        ? "ARRIVE"
        : "DEPART";
  const target = m.departedAt
    ? Date.parse(m.departedAt) + m.seconds * 1000
    : Date.parse(m.startsAt);
  const waiting = action && action !== "LOCATE" && target > now;
  useEffect(() => {
    if (!waiting) return;
    const handle = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(handle);
  }, [waiting]);
  const move = useMutation({
    mutationFn: (body: Move) => {
      const payload = JSON.stringify(body);
      if (last.current.payload !== payload)
        last.current = { payload, key: crypto.randomUUID() };
      return api<{ id: string }>(
        root + "/" + m.reviewId + "/steps",
        tenant,
        body,
        last.current.key,
      );
    },
    onSuccess: () => explain(""),
    onSettled: () => cache.invalidateQueries({ queryKey: [root, tenant] }),
  });
  const destination = m.point || point;
  return (
    <section aria-label={"Socorro com " + m.vehicle}>
      <div className="driver-facts">
        <div>
          <p className="eyebrow">
            {m.original ? "Custódia original" : "Equipe de socorro"}
          </p>
          <h2>
            {m.base} · {m.vehicle}
          </h2>
        </div>
        <div>
          <b>Reserva · {m.zone}</b>
          {new Date(m.startsAt).toLocaleString("pt-BR", {
            timeZone: m.zone,
          })}{" "}
          a {new Date(m.endsAt).toLocaleString("pt-BR", { timeZone: m.zone })}
        </div>
      </div>
      <RescueProgress mission={m} />
      {!m.original && m.custody?.transferredAt && (
        <DriverRecovery
          endsAt={m.endsAt}
          tenant={tenant}
          reviewId={m.reviewId}
          zone={m.zone}
        />
      )}
      {m.original && m.fieldReturn && (
        <FieldReturn
          tenant={tenant}
          reviewId={m.reviewId}
          zone={m.zone}
          status={m.fieldReturn}
        />
      )}
      {m.arrivedAt && <RescueHandover tenant={tenant} mission={m} />}
      {action && (
        <form
          className="driver-form"
          aria-label="Deslocamento de socorro"
          onSubmit={(e) => {
            e.preventDefault();
            if (!destination || !reason.trim() || waiting || move.isPending)
              return;
            move.mutate({ action, point: destination, reason: reason.trim() });
          }}
        >
          {action === "LOCATE" && (
            <>
              <p>
                Confirme apenas o local onde você e a carga se encontram. A
                decisão é definitiva para esta reserva.
              </p>
              <label>
                Ponto de encontro
                <select
                  value={point}
                  onChange={(e) => setPoint(e.target.value)}
                  required
                >
                  <option value="">Selecione o ponto confirmado</option>
                  {m.checkpoints.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              {!m.checkpoints.length && (
                <p role="alert">
                  Sem ponto alcançável confirmado. Acione a equipe de
                  transporte.
                </p>
              )}
            </>
          )}
          <label>
            Nota do socorro
            <textarea
              value={reason}
              onChange={(e) => explain(e.target.value)}
              required
              rows={2}
              maxLength={200}
            />
          </label>
          {waiting && (
            <p>
              Aguarde {Math.ceil((target - now) / 1000)} s para registrar a
              etapa.
            </p>
          )}
          <button
            className="primary"
            disabled={
              !!waiting || !destination || !reason.trim() || move.isPending
            }
          >
            {labels[action]}
          </button>
          {move.error && <p role="alert">{move.error.message}</p>}
        </form>
      )}
    </section>
  );
}
export default function DriverRescue({ tenant }: { tenant: string }) {
  const [page, turn] = useState(0);
  const missions = useQuery({
    queryKey: [root, tenant, page],
    queryFn: () => api<Mission[]>(root + "?page=" + page, tenant),
    refetchInterval: (q) => (q.state.data?.length ? 5000 : 20000),
  });
  if (missions.error)
    return (
      <p role="alert">
        Não foi possível consultar os socorros. {missions.error.message}
      </p>
    );
  return (
    <>
      {missions.data?.map((m) => (
        <MissionCard key={m.reviewId} mission={m} tenant={tenant} />
      ))}
      {(page > 0 || missions.data?.length === 20) && (
        <footer>
          <button disabled={page === 0} onClick={() => turn(page - 1)}>
            Socorros anteriores
          </button>
          <button
            disabled={missions.data?.length !== 20 || page >= 10000}
            onClick={() => turn(page + 1)}
          >
            Mais socorros
          </button>
        </footer>
      )}
    </>
  );
}
