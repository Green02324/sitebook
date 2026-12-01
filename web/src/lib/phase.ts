// Phases always read as "Phase 2: Site Work", numbered by their place in the job.
export function phaseLabel(index: number, name: string): string {
  return `Phase ${index + 1}: ${name}`;
}
