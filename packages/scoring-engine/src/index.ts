export function rate(numerator: number, denominator: number) {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || numerator < 0 || denominator < numerator) throw new Error('Invalid sample counts');
  return denominator ? Math.round(numerator / denominator * 1000) / 10 : null;
}
