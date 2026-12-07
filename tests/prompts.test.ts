import { describe, expect, it } from "vitest";
import { pass1Prompt, pass2Prompt, runningSummary } from "@/lib/prompts";

describe("wording-fidelity rule", () => {
  it("is the first thing in pass 1, ahead of everything else including continuity", () => {
    const p = pass1Prompt({ className: "C", index: 1, total: 3, section: "text", summary: "prior" });
    expect(p.indexOf("CRITICAL — do not reword")).toBe(0);
    expect(p.indexOf("CRITICAL")).toBeLessThan(p.indexOf("<previous>"));
    expect(p.indexOf("CRITICAL")).toBeLessThan(p.indexOf("<script_section>"));
    expect(p).toMatch(/do not paraphrase, summarize/i);
  });

  it("is also first in pass 2, and the audit explicitly reverts reworded text to the source", () => {
    const p = pass2Prompt({ index: 0, total: 1, section: "src", draft: "draft" });
    expect(p.indexOf("CRITICAL — do not reword")).toBe(0);
    expect(p).toMatch(/restore the source's exact wording/i);
  });

  it("still allows structural changes: headings, bullets, splitting into cards", () => {
    const p = pass1Prompt({ className: "C", index: 0, total: 1, section: "text" });
    expect(p).toMatch(/only changes allowed are structural/i);
  });
});

describe("runningSummary", () => {
  const card = (title: string, body: string, type = "cue_card") => `---\ntitle: ${title}\ncard_type: ${type}\n---\n\n${body}\n\n`;

  it("carries only the section count and last quiz, nothing else from the previous output", () => {
    const first = card("Quiz 2", "# Question\nsecret question", "quiz_card");
    const second = card("Build your sheet", "## Copy the Sheet\n\nsecret paragraph\n\n```bash\n# secret comment\n```");
    const s = runningSummary([first, second]);
    expect(s).toBe("2 section(s) already done.\nLast quiz: Quiz 2");
  });

  it("is empty before any section is done", () => {
    expect(runningSummary([])).toBe("");
  });
});
