import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { cleanProgramName, MAX_PROGRAM_LENGTH } from "@/lib/programs";
import { isMissingTable, listPrograms } from "@/lib/queries";

/** Adds a Program. The database's lower(name) index is what rejects case-only duplicates. */
export async function POST(req: Request) {
  const guard = await requireUser();
  if (guard.error) return guard.error;

  const b = await req.json().catch(() => null);
  const name = typeof b?.name === "string" ? cleanProgramName(b.name) : "";
  if (!name || name.length > MAX_PROGRAM_LENGTH)
    return NextResponse.json({ error: `Enter a Program name of up to ${MAX_PROGRAM_LENGTH} characters.` }, { status: 400 });

  try {
    const { error } = await db().from("programs").insert({ name, created_by: guard.user.email });
    if (!error) return NextResponse.json({ name });
    if (error.code !== "23505") throw error;
    const existing = (await listPrograms()).find((p) => p.toLowerCase() === name.toLowerCase()) ?? name;
    return NextResponse.json({ error: `"${existing}" already exists.`, existing }, { status: 409 });
  } catch (err) {
    console.error("add program failed", err);
    const error = isMissingTable(err)
      ? "The database is missing migration 0012_programs.sql. Run it, then try again."
      : "Could not add the Program. Try again.";
    return NextResponse.json({ error }, { status: 500 });
  }
}
