const labels: Record<string, string> = {
  OPEN: "Aberto",
  ACKNOWLEDGED: "Reconhecido",
  RESOLVED: "Resolvido",
  LOW: "Baixa",
  MEDIUM: "Média",
  HIGH: "Alta",
  CRITICAL: "Crítica",
  INFO: "Informativa",
  WARN: "Atenção",
  WARNING: "Atenção",
  COMPLETED: "Concluída",
  READY: "Pronta",
  SUCCEEDED: "Concluída",
  COMPUTING: "Em cálculo",
  RUNNING: "Em execução",
  QUEUED: "Na fila",
  FAILED: "Falhou",
  CANCELLED: "Cancelada",
  STALE: "Desatualizada",
  APPROVED: "Aprovada",
  REJECTED: "Rejeitada",
  APPLIED: "Aplicada",
  INFEASIBLE: "Inviável",
  CONVERTED: "Convertida",
  DRAFT: "Rascunho",
  CLOSED: "Fechado",
  REOPENED: "Reaberto",
};
export function statusLabel(code: string) {
  return Object.hasOwn(labels, code) ? (labels[code] ?? code) : code;
}
export function OperationalState({ code }: { code: string }) {
  return (
    <span className={"badge operation-state " + code} title={code}>
      {statusLabel(code)}
    </span>
  );
}
