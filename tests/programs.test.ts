import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ user: { email: "a@scaler.com", name: null, isAdmin: false } }) }));

// Fake programs table with the same case-insensitive unique rule as migration 0012.
const st = { rows: [] as string[], error: null as { code: string; message: string } | null };
vi.mock("@/lib/db", () => ({
  db: () => ({
    from: () => ({
      select: () => ({ order: async () => ({ data: st.error ? null : st.rows.map((name) => ({ name })), error: st.error }) }),
      insert: async ({ name }: { name: string }) => {
        if (st.error) return { error: st.error };
        if (st.rows.some((r) => r.toLowerCase() === name.toLowerCase())) return { error: { code: "23505", message: "duplicate key" } };
        st.rows.push(name);
        return { error: null };
      },
    }),
  }),
}));

import { POST } from "@/app/api/programs/route";
import { DEFAULT_PROGRAMS } from "@/lib/programs";
import { listPrograms } from "@/lib/queries";

const add = (name: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify({ name }) }));
const missing = { code: "PGRST205", message: "Could not find the table 'public.programs' in the schema cache" };
beforeEach(() => { Object.assign(st, { rows: ["Academy", "DevOps", "Hybrid"], error: null }); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("programs", () => {
  it("adds a new program with tidy whitespace", async () => {
    const res = await add("  Product   Management ");
    expect(await res.json()).toEqual({ name: "Product Management" });
    expect(st.rows).toContain("Product Management");
  });
  it.each(["hybrid", "HYBRID", " hYbRiD "])("rejects %j as a duplicate and names the existing one", async (name) => {
    const res = await add(name);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ existing: "Hybrid" });
    expect(st.rows).toHaveLength(3);
  });
  it.each(["", "   ", "x".repeat(41), undefined])("rejects the invalid name %j", async (name) => {
    expect((await add(name)).status).toBe(400);
  });
  it("lists the built-in programs, Hybrid included, before migration 0012", async () => {
    st.error = missing;
    expect(await listPrograms()).toEqual([...DEFAULT_PROGRAMS]);
    expect(DEFAULT_PROGRAMS).toContain("Hybrid");
  });
  it("does not hide other database errors behind the built-in list", async () => {
    st.error = { code: "08006", message: "connection failure" };
    await expect(listPrograms()).rejects.toMatchObject({ code: "08006" });
  });
  it("explains the missing migration when adding", async () => {
    st.error = missing;
    expect((await (await add("New one")).json()).error).toMatch(/0012/);
  });
});
