import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import type { components } from "./schema";
import { api } from "./session";
type Model = components["schemas"];
import type { Place } from "./warehouseScene";
type Dimensions = Required<Model["Dimensions"]>;
export const kinds: Record<string, string> = {
  BIN: "Posição",
  STAGING: "Pré-expedição",
  DOCK: "Doca",
  AISLE: "Corredor",
};
export const climates: Record<string, string> = {
  AMBIENT: "Ambiente",
  CHILLED: "Refrigerado",
  FROZEN: "Congelado",
};
export function WarehouseEditor({
  tenant,
  siteId,
  floor,
  place,
  resize,
  done,
  close,
}: {
  tenant: string;
  siteId: string;
  floor?: Dimensions;
  place?: Place;
  resize: boolean;
  done: (id?: string) => Promise<void>;
  close: () => void;
}) {
  const [kind, choose] = useState(place?.kind ?? "BIN");
  const [revision] = useState(floor?.revision ?? 0);
  const [key] = useState(() => crypto.randomUUID());
  const save = useMutation({
    mutationFn: (body: Model["PlaceCommand"] | Model["FloorCommand"]) =>
      api<{ id: string }>(
        "warehouse/" + (resize ? "floor" : "places"),
        tenant,
        body,
        key,
      ),
    onSuccess: async (receipt) => done(resize ? undefined : receipt.id),
  });
  const storage = kind === "BIN" || kind === "STAGING";
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const num = (name: string) => Number(value(name));
    const base = {
      siteId,
      revision,
      reason: value("reason"),
      widthMm: num("width"),
      heightMm: num("height"),
      depthMm: num("depth"),
    };
    if (resize) save.mutate(base);
    else
      save.mutate({
        ...base,
        id: place?.id,
        code: value("code"),
        kind,
        area: value("area"),
        xMm: num("x"),
        zMm: num("z"),
        yMm: num("y"),
        ...(kind === "BIN" ? { rack: value("rack"), tier: num("tier") } : {}),
        ...(storage
          ? {
              maxMassG: num("mass"),
              temperature: value("temperature"),
              allowedSku: value("sku") || undefined,
            }
          : {}),
      });
  }
  const size = resize ? floor : place;
  const text = (
    name: string,
    label: string,
    initial?: string,
    locked = false,
  ) => (
    <label>
      {label}
      <input
        name={name}
        required
        readOnly={locked}
        pattern="[A-Z0-9_\-]+"
        maxLength={32}
        defaultValue={initial}
      />
    </label>
  );
  const number = (
    name: string,
    label: string,
    initial: number,
    min = 0,
    max = 200000,
  ) => (
    <label>
      {label}
      <input
        name={name}
        type="number"
        min={min}
        max={max}
        required
        defaultValue={initial}
      />
    </label>
  );
  return (
    <form className="wh-editor" onSubmit={send}>
      <h2>
        {resize
          ? "Dimensões da planta"
          : place
            ? "Editar " + place.code
            : "Novo endereço"}
      </h2>
      {!resize && (
        <>
          {text("code", "Código do endereço", place?.code, !!place)}
          <label>
            Tipo de endereço
            <select
              value={kind}
              disabled={!!place}
              onChange={(e) => choose(e.target.value as Place["kind"])}
            >
              {Object.entries(kinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {text("area", "Zona do endereço", place?.area)}
          {kind === "BIN" && (
            <>
              {text("rack", "Rack", place?.rack ?? undefined)}
              {number("tier", "Nível", place?.tier ?? 1, 1, 100)}
            </>
          )}
          {number("x", "X (mm)", place?.xMm ?? 0)}
          {number("z", "Z (mm)", place?.zMm ?? 0)}
          {kind === "BIN" &&
            number("y", "Elevação Y (mm)", place?.yMm ?? 0, 0, 30000)}
        </>
      )}
      {number(
        "width",
        "Largura (mm)",
        size?.widthMm ?? (resize ? 16000 : 2000),
        resize ? 1000 : 1,
      )}
      {number(
        "depth",
        "Profundidade (mm)",
        size?.depthMm ?? (resize ? 14000 : 1200),
        resize ? 1000 : 1,
      )}
      {number(
        "height",
        "Altura (mm)",
        size?.heightMm ?? (resize ? 5000 : 1200),
        resize ? 1000 : 1,
        30000,
      )}
      {!resize && storage && (
        <>
          {number(
            "mass",
            "Massa máxima (g)",
            place?.maxMassG ?? 500000,
            1,
            1e12,
          )}
          <label>
            Temperatura
            <select
              name="temperature"
              defaultValue={place?.temperature ?? "AMBIENT"}
            >
              {Object.entries(climates).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            SKU exclusivo (opcional)
            <input
              name="sku"
              maxLength={40}
              pattern="[A-Z0-9_\-]+"
              defaultValue={place?.allowedSku ?? ""}
            />
          </label>
        </>
      )}
      <label>
        Motivo da alteração
        <input name="reason" required maxLength={200} />
      </label>
      <div className="flex gap-2 flex-wrap">
        <button
          className="primary"
          disabled={save.isPending || revision !== (floor?.revision ?? 0)}
        >
          {resize ? "Salvar planta" : "Salvar endereço"}
        </button>
        <button type="button" disabled={save.isPending} onClick={close}>
          Cancelar
        </button>
      </div>
      {revision !== (floor?.revision ?? 0) ? (
        <p role="alert">A planta mudou. Feche e abra novamente o editor.</p>
      ) : (
        save.isError && (
          <p role="alert">
            {save.error.message} Confira a área livre e a compatibilidade da
            posição.
          </p>
        )
      )}
    </form>
  );
}
