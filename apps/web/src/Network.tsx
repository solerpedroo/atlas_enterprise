import { useQuery } from "@tanstack/react-query";
import { api } from "./session";
import type { components } from "./schema";
type Model = components["schemas"];
type Site = Required<Model["Site"]>;
type Lane = Required<Model["Lane"]>;
type Partner = Required<Model["Partner"]>;
type Save = (data: object) => void;
export function RevisionFields({
  record,
}: {
  record: { version: number; active: boolean };
}) {
  return (
    <>
      <label>
        Justificativa · versão {record.version}
        <input name="reason" required maxLength={200} pattern=".*\S.*" />
      </label>
      <label className="flex items-center gap-2">
        <input name="active" type="checkbox" defaultChecked={record.active} />
        Ativo
      </label>
    </>
  );
}
export function revision(form: FormData) {
  return {
    reason: String(form.get("reason")).trim(),
    active: form.has("active"),
  };
}
export function SiteEditor({
  site,
  pending,
  save,
}: {
  site: Site;
  pending: boolean;
  save: Save;
}) {
  return (
    <form
      className="edit"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const days = f.getAll("day").join("");
        save({
          name: String(f.get("name")).trim(),
          longitude: Number(f.get("longitude")),
          latitude: Number(f.get("latitude")),
          zone: String(f.get("zone")),
          capacityKg: Number(f.get("capacityKg")),
          opens: String(f.get("opens")),
          closes: String(f.get("closes")),
          weekdays: days,
          version: site.version,
          ...revision(f),
        } satisfies Model["Schedule"]);
      }}
    >
      <label>
        Nome · {site.code}
        <input name="name" required defaultValue={site.name} maxLength={120} />
      </label>
      <label>
        Longitude
        <input
          type="number"
          step="any"
          min={-180}
          max={180}
          name="longitude"
          required
          defaultValue={site.longitude}
        />
      </label>
      <label>
        Latitude
        <input
          type="number"
          step="any"
          min={-90}
          max={90}
          name="latitude"
          required
          defaultValue={site.latitude}
        />
      </label>
      <label>
        Fuso horário IANA
        <input name="zone" required defaultValue={site.zone} />
      </label>
      <label>
        Capacidade (kg)
        <input
          type="number"
          name="capacityKg"
          required
          min={1}
          defaultValue={site.capacityKg}
        />
      </label>
      <label>
        Abertura
        <input
          type="time"
          name="opens"
          step={1}
          required
          defaultValue={site.opens}
        />
      </label>
      <label>
        Fechamento
        <input
          type="time"
          name="closes"
          step={1}
          required
          defaultValue={site.closes}
        />
      </label>
      <fieldset className="col-span-full">
        <legend>Dias de operação</legend>
        <div className="flex flex-wrap gap-4">
          {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((day, i) => (
            <label key={day} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="day"
                value={i + 1}
                defaultChecked={site.weekdays.includes(String(i + 1))}
              />
              {day}
            </label>
          ))}
        </div>
      </fieldset>
      <RevisionFields record={site} />
      <button className="primary" disabled={pending}>
        Atualizar unidade
      </button>
    </form>
  );
}
export function useLocations(tenant: string, enabled = true) {
  return useQuery({
    queryKey: ["sites", tenant],
    enabled,
    queryFn: async () => {
      const all: Site[] = [];
      for (let i = 0; ; i++) {
        const batch = await api<Site[]>("sites?page=" + i, tenant);
        all.push(...batch);
        if (batch.length < 50) return all;
      }
    },
  });
}
export function LaneEditor({
  lane,
  sites,
  pending,
  save,
}: {
  lane?: Lane;
  sites: Site[];
  pending: boolean;
  save: Save;
}) {
  return (
    <form
      className="edit"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const amounts = {
          durationS: Number(f.get("durationS")),
          capacityKg: Number(f.get("capacityKg")),
          costCents: Number(f.get("costCents")),
        };
        save(
          lane
            ? ({
                ...amounts,
                version: lane.version,
                ...revision(f),
              } satisfies Model["Update"])
            : ({
                ...amounts,
                source: String(f.get("source")),
                destination: String(f.get("destination")),
                mode: String(f.get("mode")),
              } satisfies Model["Link"]),
        );
      }}
    >
      {(["source", "destination"] as const).map((k) => (
        <label key={k}>
          {k === "source" ? "Origem" : "Destino"}
          <select
            name={k}
            disabled={!!lane}
            defaultValue={lane?.[k] ?? ""}
            required
          >
            <option value="">Selecione</option>
            {sites
              .filter((s) => s.active || s.id === lane?.[k])
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
          </select>
        </label>
      ))}
      <label>
        Modal
        <select name="mode" disabled={!!lane} defaultValue={lane?.mode}>
          <option value="ROAD">Rodoviário</option>
          <option value="SEA">Marítimo entre terminais</option>
        </select>
      </label>
      <label>
        Duração (s)
        <input
          type="number"
          name="durationS"
          min={1}
          required
          defaultValue={lane?.durationS}
        />
      </label>
      <label>
        Capacidade (kg)
        <input
          type="number"
          name="capacityKg"
          min={1}
          required
          defaultValue={lane?.capacityKg}
        />
      </label>
      <label>
        Custo (centavos)
        <input
          type="number"
          name="costCents"
          min={0}
          required
          defaultValue={lane?.costCents}
        />
      </label>
      {lane && <RevisionFields record={lane} />}
      <button className="primary" disabled={pending}>
        Salvar ligação
      </button>
    </form>
  );
}
export function NetworkCells({
  record,
  sites,
}: {
  record: Lane | Partner;
  sites: Site[];
}) {
  if ("siteId" in record)
    return (
      <>
        <td>{record.code}</td>
        <td>{record.name}</td>
        <td>{record.active ? "Ativo" : "Inativo"}</td>
      </>
    );
  const label = (id: string) => sites.find((s) => s.id === id)?.code ?? id;
  return (
    <>
      <td>{label(record.source)}</td>
      <td>{label(record.destination)}</td>
      <td>{record.mode === "ROAD" ? "Rodoviário" : "Marítimo"}</td>
      <td>{record.durationS} s</td>
      <td>{record.capacityKg.toLocaleString("pt-BR")} kg</td>
      <td>
        {(record.costCents / 100).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        })}
      </td>
      <td>
        {record.eligible
          ? "Disponível"
          : record.active
            ? "Unidade inativa"
            : "Inativa"}
      </td>
    </>
  );
}
