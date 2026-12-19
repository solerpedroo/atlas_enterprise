const ratio = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 2,
});
const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
export const share = (value: number, total: number) =>
  total > 0 ? ratio.format(value / total) : "N/A";
export const money = (amountCents: number) => brl.format(amountCents / 100);
export const perDelivery = (amountCents: number, deliveries: number) =>
  deliveries > 0 ? money(amountCents / deliveries) : "N/A";
export const kilometers = (meters: number) =>
  (meters / 1000).toLocaleString("pt-BR") + " km";
