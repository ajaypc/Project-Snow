/** What a list of point entries adds up to. Deductions are stored as positive numbers. */
export function totalPoints(entries: ReadonlyArray<{ points: number | string | null; entry_type?: string | null }>): number {
  return entries.reduce((sum, e) => {
    const points = Number(e.points ?? 0);
    return sum + (e.entry_type === "deduction" ? -points : points);
  }, 0);
}
