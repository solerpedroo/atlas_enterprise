import { useState, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";

type M = components["schemas"];
export type Asset = Required<M["PortAsset"]>;
export const labels = {
  YARD: "Pátio",
  GATE: "Portão",
  BERTH: "Berço",
  CRANE: "Guindaste",
  VESSEL: "Navio",
  BLOCK: "Bloco",
  CONTAINER: "Contêiner",
  CALL: "Escala",
};
type Kind = keyof typeof labels;

function command(kind: Kind, siteId: string, data: FormData) {
  const field = (name: string) => String(data.get(name)).trim();
  const number = (name: string) => Number(field(name));
  const grams = (name: string) => Math.round(number(name) * 1000);
  const common = { siteId, code: field("code"), reason: field("reason") };
  const feet = () => number("feet");
  switch (kind) {
    case "BLOCK":
      return {
        path: "blocks",
        body: {
          ...common,
          yardId: field("yard"),
          feet: feet(),
          bays: number("bays"),
          rows: number("rows"),
          tiers: number("tiers"),
          maxHeightMm: number("height"),
          maxGrossG: grams("gross"),
        } satisfies M["NewPortBlock"],
      };
    case "CONTAINER":
      return {
        path: "containers",
        body: {
          ...common,
          code: "CX-" + common.code,
          feet: feet(),
          heightMm: number("height"),
          tareG: grams("tare"),
          grossG: grams("gross"),
        } satisfies M["NewPortContainer"],
      };
    case "CALL":
      return {
        path: "calls",
        body: {
          ...common,
          vesselId: field("vessel"),
          startsAt: new Date(field("start") + "Z").toISOString(),
          endsAt: new Date(field("end") + "Z").toISOString(),
        } satisfies M["NewPortCall"],
      };
    default:
      return {
        path: "assets",
        body: {
          ...common,
          kind,
          ...(kind === "GATE" && { lanes: number("lanes") }),
          ...((kind === "BERTH" || kind === "VESSEL") && {
            lengthMm: number("length"),
          }),
          ...(kind === "CRANE" && { liftG: grams("lift") }),
          ...(kind === "VESSEL" && { teu: number("teu") }),
        } satisfies M["NewPortAsset"],
      };
  }
}
function NumberInput({
  name,
  label,
  max,
  min = 1,
  kg = false,
}: {
  name: string;
  label: string;
  max: number;
  min?: number;
  kg?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        required
        type="number"
        name={name}
        step={kg ? 0.001 : 1}
        min={kg ? 0.001 : min}
        max={max}
      />
    </label>
  );
}
export default function PortRegistration({
  siteId,
  tenant,
  assets,
  done,
}: {
  siteId: string;
  tenant: string;
  assets: Asset[];
  done: (message: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("CONTAINER");
  const cache = useQueryClient();
  const last = useRef<{ payload: string; key: string } | null>(null);
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      const { path, body } = command(kind, siteId, data);
      const payload = JSON.stringify(body);
      if (payload !== last.current?.payload)
        last.current = { payload, key: crypto.randomUUID() };
      await api("port/" + path, tenant, body, last.current.key);
      return body.code;
    },
    onSuccess: async (code) => {
      await cache.invalidateQueries({ queryKey: ["port", tenant, siteId] });
      done("Cadastro confirmado · " + code);
    },
  });
  const parent = kind === "BLOCK" ? "YARD" : kind === "CALL" ? "VESSEL" : null;
  const choices = assets.filter((a) => a.kind === parent);
  return (
    <form
      aria-label="Cadastro portuário"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(new FormData(e.currentTarget));
      }}
    >
      <fieldset disabled={save.isPending}>
        <label>
          Tipo de registro
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind);
              save.reset();
            }}
          >
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="port-fields" key={kind}>
          <label>
            {kind === "CONTAINER"
              ? "Código interno após CX-"
              : "Código interno"}
            <input
              required
              name="code"
              pattern="[A-Z0-9_\-]+"
              maxLength={kind === "CONTAINER" ? 29 : 32}
              title="Letras maiúsculas, números, hífen ou sublinhado"
            />
          </label>
          {parent && (
            <label>
              {labels[parent]}
              <select name={parent === "YARD" ? "yard" : "vessel"} required>
                <option value="">
                  {choices.length ? "Selecione" : "Cadastre primeiro"}
                </option>
                {choices.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === "GATE" && (
            <NumberInput label="Faixas de acesso" name="lanes" max={64} />
          )}
          {(kind === "BERTH" || kind === "VESSEL") && (
            <NumberInput
              name="length"
              label="Comprimento (mm)"
              max={1000000}
              min={1000}
            />
          )}
          {kind === "CRANE" && (
            <NumberInput
              name="lift"
              label="Içamento máximo (kg)"
              max={200000}
              kg
            />
          )}
          {kind === "VESSEL" && (
            <NumberInput name="teu" label="Capacidade (TEU)" max={50000} />
          )}
          {kind === "BLOCK" && (
            <>
              <NumberInput name="bays" label="Baias" max={100} />
              <NumberInput name="rows" label="Fileiras" max={32} />
              <NumberInput name="tiers" label="Níveis" max={10} />
              <NumberInput
                name="height"
                label="Altura por posição (mm)"
                min={2591}
                max={4000}
              />
            </>
          )}
          {(kind === "BLOCK" || kind === "CONTAINER") && (
            <>
              <label>
                Tamanho (pés)
                <select name="feet">
                  <option>20</option>
                  <option>40</option>
                </select>
              </label>
              <NumberInput
                name="gross"
                label={
                  kind === "BLOCK"
                    ? "Limite por posição (kg)"
                    : "Massa bruta (kg)"
                }
                max={100000}
                kg
              />
            </>
          )}
          {kind === "CONTAINER" && (
            <>
              <label>
                Altura (mm)
                <select name="height">
                  <option>2591</option>
                  <option>2896</option>
                </select>
              </label>
              <NumberInput name="tare" label="Tara (kg)" max={100000} kg />
            </>
          )}
          {kind === "CALL" && (
            <>
              <label>
                Início (UTC)
                <input required type="datetime-local" name="start" />
              </label>
              <label>
                Fim (UTC)
                <input required type="datetime-local" name="end" />
              </label>
            </>
          )}
        </div>
        <label>
          Motivo
          <input required name="reason" maxLength={200} pattern=".*\S.*" />
        </label>
      </fieldset>
      <p>
        {kind === "CALL"
          ? "A janela solicitada ainda não reserva berço ou guindaste."
          : kind === "CONTAINER"
            ? "Identificação interna para simulação, sem certificação."
            : "Confira os dados antes de confirmar. O registro é permanente."}
      </p>
      {save.error && <p role="alert">{save.error.message}</p>}
      <button type="button" disabled={save.isPending} onClick={() => done("")}>
        Cancelar
      </button>
      <button
        className="primary"
        disabled={save.isPending || (!!parent && !choices.length)}
      >
        {save.isPending ? "Salvando…" : "Salvar cadastro"}
      </button>
    </form>
  );
}
