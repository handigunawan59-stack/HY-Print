export const DEFAULT_COLOR_THRESHOLD = 0.2;

export const RATE_PAPERS = [
  "A4",
  "F4",
  "A3",
  "A5",
  "Letter",
  "Legal",
  "Kustom",
];
const money = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= 10_000_000;
export function validSettings(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Number.isFinite(value.threshold) ||
    value.threshold < 0.1 ||
    value.threshold > 100 ||
    !money(value.bwPrice) ||
    !money(value.colorPrice)
  )
    return false;
  if (value.paperRates === undefined) return true;
  if (
    !value.paperRates ||
    typeof value.paperRates !== "object" ||
    Array.isArray(value.paperRates)
  )
    return false;
  return Object.entries(value.paperRates).every(
    ([paper, rates]) =>
      RATE_PAPERS.includes(paper) &&
      rates &&
      typeof rates === "object" &&
      !Array.isArray(rates) &&
      money(rates.bwPrice) &&
      money(rates.colorPrice),
  );
}
export function cleanSettings(value) {
  if (!validSettings(value))
    throw new Error("Harga atau batas warna tidak valid.");
  const result = {
    threshold: value.threshold,
    bwPrice: value.bwPrice,
    colorPrice: value.colorPrice,
  };
  if (value.paperRates !== undefined)
    result.paperRates = Object.fromEntries(
      Object.entries(value.paperRates).map(([paper, rates]) => [
        paper,
        { bwPrice: rates.bwPrice, colorPrice: rates.colorPrice },
      ]),
    );
  return result;
}
