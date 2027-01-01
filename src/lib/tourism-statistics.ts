export type TourismGroup = { label: string; group: string; count: number }

export function includeUnassigned(total: number, groups: TourismGroup[]) {
  const result = [...groups]
  for (const group of ["Kabupaten/kota", "Category"]) {
    const assigned = groups
      .filter((entry) => entry.group === group)
      .reduce((sum, entry) => sum + entry.count, 0)
    if (assigned < total) {
      result.push({
        label: "Unassigned or unavailable",
        group,
        count: total - assigned,
      })
    }
  }
  return result
}
