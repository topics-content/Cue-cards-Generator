"use client";
import { useState } from "react";
import { Spinner } from "@/components/Spinner";
import { MAX_PROGRAM_LENGTH } from "@/lib/programs";

type Props = { id: string; value: string; onChange: (program: string) => void; initial: string[]; className: string };

const button =
  "inline-flex shrink-0 items-center gap-2 rounded-lg border border-line px-4 py-2 text-sm font-medium transition hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

/** Program dropdown with a "+" that adds a new Program. */
export function ProgramSelect({ id, value, onChange, initial, className }: Props) {
  const [programs, setPrograms] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const close = () => {
    setAdding(false);
    setName("");
  };

  function pick(program: string) {
    setPrograms((all) => (all.includes(program) ? all : [...all, program].sort((a, b) => a.localeCompare(b))));
    onChange(program);
    close();
  }

  async function add() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/programs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) pick(data.name);
      else {
        // A duplicate selects the Program that is already there.
        if (data.existing) pick(data.existing);
        setMessage(data.error ?? "Could not add the Program. Try again.");
      }
    } catch {
      setMessage("Could not add the Program. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {adding ? (
        <div className="flex gap-2">
          <input
            id={id}
            autoFocus
            className={className}
            value={name}
            maxLength={MAX_PROGRAM_LENGTH}
            disabled={busy}
            placeholder="New program name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
              if (e.key === "Escape") close();
            }}
          />
          <button type="button" className={button} disabled={!name.trim() || busy} onClick={() => void add()}>
            {busy && <Spinner className="h-4 w-4" />}Add
          </button>
          <button type="button" className={button} disabled={busy} onClick={() => { close(); setMessage(null); }}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <select id={id} className={className} value={value} onChange={(e) => { setMessage(null); onChange(e.target.value); }}>
            <option value="">Select a program</option>
            {programs.map((p) => <option key={p}>{p}</option>)}
          </select>
          <button type="button" className={button} aria-label="Add a new program" title="Add a new program" onClick={() => { setMessage(null); setAdding(true); }}>
            +
          </button>
        </div>
      )}
      {message && <p role="alert" className="mt-2 text-xs text-danger">{message}</p>}
    </>
  );
}
