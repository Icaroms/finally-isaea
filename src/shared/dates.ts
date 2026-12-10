export function getSaoPauloDateIso(offsetDays = 0): string {
  const base = new Date();
  if (offsetDays !== 0) {
    base.setUTCDate(base.getUTCDate() + offsetDays);
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(base);
}
