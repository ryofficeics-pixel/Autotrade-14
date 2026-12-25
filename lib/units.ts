/** Money is stored as whole 1e-8 USDT. Throws instead of rounding when a value no longer fits exactly. */
export const UNIT = 100_000_000;
export function toUnits(usdt: number): number {
  const units = Math.round(usdt * UNIT);
  if (!Number.isSafeInteger(units)) throw new Error(`Amount ${usdt} USDT is not representable`);
  return units === 0 ? 0 : units; // no negative zero
}
export const fromUnits = (units: number): number => units / UNIT;

const decimals = (step: number): number => {
  const text = step.toString();
  const exponent = text.match(/e-(\d+)$/);
  const fraction = text.replace(/e.*$/, "").split(".")[1]?.length ?? 0;
  return (exponent ? Number(exponent[1]) : 0) + fraction;
};

/** Round to an exchange grid. The epsilon keeps values already on the grid (0.3 / 0.1 = 2.9999…). */
export function toStep(value: number, step: number, direction: "down" | "up" | "nearest"): number {
  const ratio = value / step;
  const nearest = Math.round(ratio);
  const count = direction === "nearest" || Math.abs(ratio - nearest) < 1e-9 * Math.max(1, ratio) ? nearest : direction === "down" ? Math.floor(ratio) : Math.ceil(ratio);
  return Number((count * step).toFixed(Math.min(20, decimals(step))));
}
