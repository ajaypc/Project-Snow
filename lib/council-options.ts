/** Council / league dropdown options for Greek onboarding. */

export const COUNCIL_OPTIONS = [
  { value: "", label: "Select council / league…" },
  { value: "ifc", label: "IFC (Interfraternity Council)" },
  { value: "panhellenic", label: "CPC (Collegiate Panhellenic Council)" },
  { value: "nphc", label: "NPHC (National Pan-Hellenic Council)" },
  { value: "mga", label: "MGC (Multicultural Greek Council)" },
  { value: "nala", label: "NALA / NALFO" },
  { value: "professional", label: "Professional Greek Council" },
  { value: "honor", label: "Honor Society Council" },
  { value: "club_sports", label: "Club Sports League" },
  { value: "ncaa", label: "NCAA / Varsity Conference" },
  { value: "student_affairs", label: "Student Affairs / SGA" },
  { value: "other", label: "Other / Independent" },
] as const;

/** The council's name for a stored value. Older groups may have typed their own. */
export function councilLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  return COUNCIL_OPTIONS.find((o) => o.value === value)?.label ?? value;
}
