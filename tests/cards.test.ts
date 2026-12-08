import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addTableStyle, alignCardsToHeadings, markupLineKinds, splitCards, stripOuterFence, TABLE_STYLE } from "@/lib/cards";

const card = (title: string, type = "cue_card") =>
  `---\ntitle: ${title}\ndescription: d\nduration: 60\ncard_type: ${type}\n---\n\n# ${title}\n\nBody of ${title}\n`;

describe("splitCards", () => {
  it("splits on frontmatter and reads the fields", () => {
    const cards = splitCards(card("One") + "\n" + card("Two", "quiz_card"));
    expect(cards.map((c) => c.title)).toEqual(["One", "Two"]);
    expect(cards[1].cardType).toBe("quiz_card");
    expect(cards[0].duration).toBe(60);
    expect(cards[0].body).toContain("Body of One");
    expect(cards[0].body).not.toContain("card_type");
  });

  it("does not treat a horizontal rule in a body as a card boundary", () => {
    const text = card("One").replace("Body of One", "Before\n\n---\n\nAfter") + "\n" + card("Two");
    const cards = splitCards(text);
    expect(cards).toHaveLength(2);
    expect(cards[0].body).toContain("After");
  });

  it("keeps a deck heading with the first card", () => {
    const cards = splitCards("# Deck Title\n\n" + card("One") + card("Two"));
    expect(cards[0].raw.startsWith("# Deck Title")).toBe(true);
    expect(cards[1].raw.startsWith("---")).toBe(true);
  });

  it("handles streaming partials and empty input", () => {
    expect(splitCards("")).toEqual([]);
    expect(splitCards("---\ntitle: Half")).toHaveLength(1);
  });

  it("finds every card in the real golden examples", () => {
    for (const [file, cue, quiz] of [
      ["prose-cards", 20, 5],
      ["notebook-cards", 16, 5],
    ] as const) {
      const cards = splitCards(readFileSync(`lib/sop/examples/${file}.md`, "utf8"));
      expect(cards.filter((c) => c.cardType === "cue_card")).toHaveLength(cue);
      expect(cards.filter((c) => c.cardType === "quiz_card")).toHaveLength(quiz);
    }
  });
});

describe("stripOuterFence", () => {
  // No trailing newline: that's what's actually between the fence lines once unwrapped, since the
  // closing ``` is a line of its own right after it, not appended to the content's own text.
  const card = "---\ntitle: One\ncard_type: cue_card\n---\n\nBody text";
  const wrapped = (fenceOpen: string) => `${fenceOpen}\n${card}\n\`\`\``;

  it("strips a ```markdown wrapper around the whole reply", () => {
    expect(stripOuterFence(wrapped("```markdown"))).toBe(card);
  });

  it("strips a bare ``` wrapper (no language tag) and a ```md tag", () => {
    expect(stripOuterFence(wrapped("```"))).toBe(card);
    expect(stripOuterFence(wrapped("```md"))).toBe(card);
  });

  it("tolerates leading/trailing blank lines around the wrapper", () => {
    expect(stripOuterFence(`\n\n${wrapped("```markdown")}\n\n`)).toBe(card);
  });

  it("leaves normal output (starting with frontmatter, no wrapper) untouched", () => {
    expect(stripOuterFence(card)).toBe(card);
  });

  it("does not touch a real code fence that is part of a card's own content", () => {
    const withCode = "---\ntitle: Code\ncard_type: cue_card\n---\n\n```python\nprint(1)\n```\n";
    expect(stripOuterFence(withCode)).toBe(withCode);
  });

  it("does not strip when the fence only opens or only closes, not both", () => {
    const openOnly = "```markdown\n" + card;
    expect(stripOuterFence(openOnly)).toBe(openOnly);
  });

  it("never returns empty text even if the wrapper looks empty inside", () => {
    expect(stripOuterFence("```markdown\n```")).toBe("```markdown\n```");
  });

  it("strips per-section, so a multi-section document with one wrapped section is handled by applying it before each section is saved", () => {
    // Simulates two sections saved independently, one of which the model wrapped.
    const clean = stripOuterFence(card) + "\n\n" + stripOuterFence(wrapped("```markdown"));
    expect(clean).not.toContain("```markdown");
  });
});

describe("markupLineKinds", () => {
  it("tags headings by level and img/iframe lines, skipping code fences", () => {
    const text = ["# One", "## Two", "#### Four", "<img src='x' width=100%>", "```python", "# comment", "```", "plain", "#nospace"].join("\n");
    expect(markupLineKinds(text)).toEqual(["h1", "h2", "h3", "media", null, null, null, null, null]);
  });
});

describe("addTableStyle", () => {
  const fm = (t: string) => `---\ntitle: ${t}\ndescription: d\nduration: 60\ncard_type: cue_card\n---\n`;
  const table = "| a | b |\n| --- | --- |\n| 1 | 2 |\n";

  it("puts a style block directly above the table, in the card the table is actually in", () => {
    const out = addTableStyle(fm("One") + "\n## One\n\n" + fm("Two") + "\n" + table);
    expect(out.split("<style>")).toHaveLength(2);
    // Block sits inside card 2, below its frontmatter — not up in card 1.
    expect(out.indexOf(TABLE_STYLE)).toBeGreaterThan(out.indexOf("## One"));
    expect(out).toContain(TABLE_STYLE + "\n| a | b |");
  });

  it("gives every table its own block", () => {
    const out = addTableStyle(fm("One") + "\n" + table + "\ntext between\n\n" + table);
    expect(out.split("<style>")).toHaveLength(3);
  });

  it("replaces style blocks the model wrote with the canonical one", () => {
    const out = addTableStyle(fm("One") + "\n<style>x{}</style>\n\n" + table + "\n<style>y{}</style>\n");
    expect(out.split("<style>")).toHaveLength(2);
    expect(out).toContain(TABLE_STYLE);
    expect(out).not.toContain("x{}");
  });

  it("never places a block before the first card's opening ---", () => {
    const out = addTableStyle(fm("One") + "\n" + table);
    expect(out.indexOf("<style>")).toBeGreaterThan(out.indexOf("card_type"));
    expect(out.startsWith("---")).toBe(true);
  });

  it("adds nothing without a table, and ignores table-like lines inside code fences", () => {
    expect(addTableStyle(fm("One") + "\nplain\n")).not.toContain("<style>");
    expect(addTableStyle(fm("One") + "\n```text\n" + table + "```\n")).not.toContain("<style>");
  });
});

describe("alignCardsToHeadings", () => {
  const card = (title: string, body: string, o: { type?: string; duration?: number } = {}) =>
    `---\ntitle: ${title}\ndescription: ${title}\nduration: ${o.duration ?? 60}\ncard_type: ${o.type ?? "cue_card"}\n---\n\n${body}\n\n`;
  const intro = "Collect every complaint before the class starts today.";
  const prep = "Open the sheet and start the local model first.";
  const one = "Last Saturday one change fixed one reply only.";
  const after = "A second check reads the very same reply again.";
  const two = "Five answers read well and are still wrong here.";
  const source = `## Instructor preparation\n${prep}\n## 1. Where the test stopped\n${intro}\n${one}\n### 1.2 Today's question\n${after}\n## 2. Answers that are wrong\n### 2.1 Five ways\n${two}\n`;
  const quiz = card("Quiz 1.1", "# Question\nq\n\n# Choices\n- [x] a\n- [ ] b", { type: "quiz_card" });
  const titles = (out: string) => splitCards(out).map((c) => c.title);

  it("returns the text unchanged when the source has no ## headings", () => {
    const text = card("One", one) + card("Two", after);
    expect(alignCardsToHeadings(text, `plain script\n${one}\n${after}`)).toBe(text);
  });

  it("keeps one card per ## section even when titles are worded differently", () => {
    const text = card("Instructor Preparation", prep) + card("Where the Test Stopped", one) + card("Five Ways", `## 2.1 Five Ways\n${two}`);
    expect(alignCardsToHeadings(text, source)).toBe(text);
  });

  it("folds a later card from the same section in as an H3, adding durations", () => {
    const text = card("Where the Test Stopped", one, { duration: 100 }) + card("Today", `## Today's Question\n${after}\n### Deeper\nmore`, { duration: 50 });
    const out = alignCardsToHeadings(text, source);
    expect(titles(out)).toEqual(["Where the Test Stopped"]);
    expect(out).toContain(`### Today's Question\n${after}\n#### Deeper\nmore`);
    expect(out).toContain("duration: 150");
  });

  it("uses the card's title as an H3 when its body doesn't open with a heading", () => {
    const text = card("Where", one) + card("Playground", after);
    expect(alignCardsToHeadings(text, source)).toContain(`### Playground\n\n${after}`);
  });

  it("never moves content across a quiz: a section card after it stays after it", () => {
    const text = card("Where", one) + quiz + card("Quiz 1.1 Explanation - why", intro) + card("Today", after);
    expect(alignCardsToHeadings(text, source)).toBe(text);
  });

  it("merges later cards into the card that follows the quiz, not the one before it", () => {
    const text = card("Where", one) + quiz + card("Today", after) + card("Extra", intro);
    const out = alignCardsToHeadings(text, source);
    expect(titles(out)).toEqual(["Where", "Quiz 1.1", "Today"]);
    expect(splitCards(out)[0].body).toBe(one);
    expect(splitCards(out)[2].body).toContain(`### Extra\n\n${intro}`);
  });

  it("never moves content across a card it cannot place", () => {
    const text = card("Where", one) + card("Mystery", "nothing like it") + card("Today", after);
    expect(alignCardsToHeadings(text, source)).toBe(text);
  });

  it("never merges Agenda, Unlock Assignment, or a card it cannot place", () => {
    const text = card("Where", one) + card("Agenda", after) + card("Unlock Assignment & solve", after) + card("Mystery", "nothing like it");
    expect(alignCardsToHeadings(text, source)).toBe(text);
  });

  it("places a very short card by its title, ignoring numbering", () => {
    const text = card("Where", one) + card("1.2 Today's question", "Think.");
    expect(titles(alignCardsToHeadings(text, source))).toEqual(["Where"]);
  });

  it("merges several in a row, and is idempotent", () => {
    const text = card("Where", one) + card("Extra One", intro) + card("Extra Two", after);
    const once = alignCardsToHeadings(text, source);
    expect(titles(once)).toEqual(["Where"]);
    expect(once.indexOf("### Extra One")).toBeLessThan(once.indexOf("### Extra Two"));
    expect(alignCardsToHeadings(once, source)).toBe(once);
  });

  it("ignores ## lines inside code fences in the source", () => {
    const text = card("One", one) + card("Two", after);
    expect(alignCardsToHeadings(text, "```\n## One\n## Two\n```\nplain")).toBe(text);
  });
});
