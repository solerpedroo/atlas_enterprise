import GateSchedule from "./GateSchedule";
import PortMultimodal from "./PortMultimodal";
import { lazy, Suspense } from "react";
import { Loading } from "./QueryState";
import PortYard from "./PortYard";
import Quay from "./Quay";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Anchor, Boxes, Container, Plus, RefreshCw, Ship } from "lucide-react";
import type { components } from "./schema";
import type { Membership } from "./Jobs";
import { pages } from "./transportPages";
import PortRegistration, { labels, type Asset } from "./PortRegistration";
import "./port.css";

const PortTwin = lazy(() => import("./PortTwin"));
type M = components["schemas"];
type Terminal = Required<M["TerminalSite"]>;
type Block = Required<M["PortBlock"]>;
type Box = Required<M["PortContainer"]>;
type Call = Required<M["PortCall"]>;
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const kg = (g: number) => number.format(g / 1000) + " kg";
function spec(a: Asset) {
  switch (a.kind) {
    case "GATE":
      return a.lanes === 1 ? "1 faixa" : a.lanes + " faixas";
    case "CRANE":
      return kg(a.liftG) + " por movimento";
    case "BERTH":
      return number.format(a.lengthMm / 1000) + " m";
    case "VESSEL":
      return (
        number.format(a.lengthMm / 1000) +
        " m · " +
        number.format(a.teu) +
        " TEU"
      );
    case "YARD":
      return "Área de armazenagem";
  }
}

function RegisterTable({
  title,
  columns,
  children,
  empty,
}: {
  title: string;
  columns: string[];
  children: ReactNode;
  empty: string;
}) {
  return (
    <section>
      <header>
        <h2>{title}</h2>
      </header>
      {Array.isArray(children) && !children.length ? (
        <p>{empty}</p>
      ) : (
        <div
          className="port-scroll"
          tabIndex={0}
          role="region"
          aria-label={title}
        >
          <table aria-label={title}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th scope="col" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Registry({
  terminal,
  member,
}: {
  terminal: Terminal;
  member: Membership;
}) {
  const tenant = member.tenantId,
    site = terminal.id;
  const [creating, create] = useState(false);
  const [message, saved] = useState("");
  const [selected, select] = useState("");
  const query = "?siteId=" + site;
  const key = ["port", tenant, site];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [assets, blocks, containers, calls] = await Promise.all([
        pages<Asset>("port/assets" + query, tenant),
        pages<Block>("port/blocks" + query, tenant),
        pages<Box>("port/containers" + query, tenant),
        pages<Call>("port/calls" + query, tenant),
      ]);
      return { assets, blocks, containers, calls };
    },
  });
  const match = useQuery({
    queryKey: [...key, "match", selected],
    enabled: !!selected,
    queryFn: () =>
      pages<Block>("port/blocks" + query + "&containerId=" + selected, tenant),
  });
  if (list.isPending) return <p role="status">Consultando terminal…</p>;
  if (list.error)
    return (
      <p role="alert">
        {list.error.message}{" "}
        <button onClick={() => list.refetch()}>Tentar novamente</button>
      </p>
    );
  const { assets, blocks, containers, calls } = list.data;
  const names = new Map(assets.map((a) => [a.id, a.code]));
  const date = new Intl.DateTimeFormat("pt-BR", {
    timeZone: terminal.zone,
    dateStyle: "short",
    timeStyle: "short",
  });
  const summary = [
    {
      icon: Boxes,
      label: "Posições nominais",
      count: blocks.reduce((n, b) => n + b.slots, 0),
    },
    {
      icon: Anchor,
      label: "Berços",
      count: assets.filter((a) => a.kind === "BERTH").length,
    },
    { icon: Container, label: "Contêineres", count: containers.length },
    { icon: Ship, label: "Escalas solicitadas", count: calls.length },
  ];
  return (
    <>
      <div className="port-summary">
        {summary.map(({ icon: Icon, label, count }) => (
          <div key={label}>
            <Icon />
            <div>
              <small>{label}</small>
              <b>{number.format(count)}</b>
            </div>
          </div>
        ))}
      </div>
      <div className="heading">
        <p>
          {terminal.code} · {terminal.zone} ·{" "}
          {terminal.active ? "Ativo" : "Inativo"}
        </p>
        <div className="flex gap-2 flex-wrap">
          <button
            disabled={list.isFetching}
            onClick={() => {
              list.refetch();
              if (selected) match.refetch();
            }}
          >
            <RefreshCw />
            Atualizar
          </button>
          {!creating &&
            terminal.active &&
            ["ADMIN", "PORT_OPERATOR"].includes(member.role) && (
              <button
                className="primary"
                onClick={() => {
                  create(true);
                  saved("");
                }}
              >
                <Plus />
                Novo cadastro
              </button>
            )}
        </div>
      </div>
      <Suspense fallback={<Loading>Carregando cena do porto…</Loading>}>
        <PortTwin key={site} tenant={tenant} site={site} />
      </Suspense>
      <GateSchedule
        tenant={tenant}
        site={site}
        zone={terminal.zone}
        gates={assets.filter((a) => a.kind === "GATE")}
        write={
          terminal.active && ["ADMIN", "PORT_OPERATOR"].includes(member.role)
        }
      />
      <PortYard
        tenant={tenant}
        site={site}
        zone={terminal.zone}
        blocks={blocks}
        containers={containers}
        write={
          terminal.active && ["ADMIN", "PORT_OPERATOR"].includes(member.role)
        }
      />
      {message && <p role="status">{message}</p>}
      {creating && (
        <PortRegistration
          siteId={site}
          tenant={tenant}
          assets={assets}
          done={(msg) => {
            saved(msg);
            create(false);
            select("");
          }}
        />
      )}
      <section>
        <header>
          <div>
            <h2>Blocos de pátio</h2>
            <p>Capacidade física por posição, sem reserva de espaço.</p>
          </div>
          <label>
            Compatibilidade por contêiner
            <select value={selected} onChange={(e) => select(e.target.value)}>
              <option value="">Todos os blocos</option>
              {containers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.feet} pés
                </option>
              ))}
            </select>
          </label>
        </header>
        {selected && match.error ? (
          <p role="alert">{match.error.message}</p>
        ) : selected && match.isPending ? (
          <p role="status">Validando dimensões e massa…</p>
        ) : (
          <div className="port-blocks" tabIndex={0}>
            {(selected ? (match.data ?? []) : blocks).map((b) => (
              <article key={b.id}>
                <div className="heading">
                  <h2>
                    {names.get(b.yardId)} / {b.code}
                  </h2>
                  <span>{b.feet} pés</span>
                </div>
                <b>{number.format(b.slots)} posições</b>
                <p>
                  {b.bays} baias × {b.rows} fileiras × {b.tiers} níveis
                </p>
                <p>
                  Até {kg(b.maxGrossG)} · {b.maxHeightMm} mm
                </p>
              </article>
            ))}
            {(selected ? match.data : blocks)?.length === 0 && (
              <p>
                {selected
                  ? "Nenhum bloco compatível com este contêiner."
                  : "Nenhum bloco cadastrado."}
              </p>
            )}
          </div>
        )}
      </section>
      <Quay
        site={site}
        tenant={tenant}
        zone={terminal.zone}
        calls={calls}
        boxes={containers}
        names={names}
        write={
          terminal.active && ["ADMIN", "PORT_OPERATOR"].includes(member.role)
        }
        admin={member.role === "ADMIN"}
      />
      <PortMultimodal
        tenant={tenant}
        site={site}
        zone={terminal.zone}
        write={
          terminal.active && ["ADMIN", "PORT_OPERATOR"].includes(member.role)
        }
      />
      <div className="port-lists">
        <RegisterTable
          title="Infraestrutura e navios"
          columns={["Código", "Tipo", "Características"]}
          empty="Nenhum recurso cadastrado."
        >
          {assets.map((a) => (
            <tr key={a.id}>
              <td>{a.code}</td>
              <td>{labels[a.kind]}</td>
              <td>{spec(a)}</td>
            </tr>
          ))}
        </RegisterTable>
        <RegisterTable
          title="Escalas solicitadas"
          columns={["Escala", "Navio", "Janela no terminal"]}
          empty="Nenhuma janela solicitada."
        >
          {calls.map((c) => (
            <tr key={c.id}>
              <td>{c.code}</td>
              <td>{names.get(c.vesselId)}</td>
              <td>
                {date.format(new Date(c.startsAt))}
                <br />
                {date.format(new Date(c.endsAt))}
              </td>
            </tr>
          ))}
        </RegisterTable>
      </div>
      <RegisterTable
        title="Contêineres internos"
        columns={[
          "Código",
          "Tamanho",
          "Comprimento × largura × altura",
          "Tara",
          "Massa bruta",
        ]}
        empty="Nenhum contêiner cadastrado."
      >
        {containers.map((c) => (
          <tr key={c.id}>
            <td>{c.code}</td>
            <td>{c.feet} pés</td>
            <td>
              {c.lengthMm} × {c.widthMm} × {c.heightMm} mm
            </td>
            <td>{kg(c.tareG)}</td>
            <td>{kg(c.grossG)}</td>
          </tr>
        ))}
      </RegisterTable>
    </>
  );
}

export default function Port({ member }: { member: Membership }) {
  const [id, setId] = useState("");
  const sites = useQuery({
    queryKey: ["terminals", member.tenantId],
    queryFn: () => pages<Terminal>("port/terminals", member.tenantId),
  });
  const active = sites.data?.find((s) => s.id === id) ?? sites.data?.[0];
  return (
    <div className="port">
      <div className="heading">
        <div>
          <p className="eyebrow">Porto · Cadastro operacional</p>
          <h1>Operações portuárias</h1>
        </div>
        {active && (
          <label>
            Terminal
            <select value={active.id} onChange={(e) => setId(e.target.value)}>
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {sites.isPending ? (
        <p role="status">Buscando terminais…</p>
      ) : sites.error ? (
        <p role="alert">{sites.error.message}</p>
      ) : active ? (
        <Registry member={member} terminal={active} key={active.id} />
      ) : (
        <p>Nenhum terminal disponível para sua conta.</p>
      )}
    </div>
  );
}
