export function toNumberOr(value, def = 0) {
  if (value === null || value === undefined || value === '') return def;
  const n = Number(value);
  return Number.isFinite(n) ? n : def;
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}