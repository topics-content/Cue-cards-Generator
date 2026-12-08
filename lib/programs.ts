/** The Programs seeded by migration 0012, and the fallback while it has not been run. */
export const DEFAULT_PROGRAMS = ["Academy", "AIML", "DevOps", "DSML", "FDE", "Hybrid"] as const;
export const MAX_PROGRAM_LENGTH = 40;
export const cleanProgramName = (name: string) => name.trim().replace(/\s+/g, " ");
