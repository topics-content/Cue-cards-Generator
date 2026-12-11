import JSZip from "jszip";

/**
 * mammoth (lib/parsers/docx.ts) drops Word equations, writes every code line as its own paragraph
 * (and backslash-escapes it), and flattens tables into one cell per line. Before mammoth runs, this
 * rewrites word/document.xml so each equation, run of code lines and data table becomes a plain
 * token; restore() then swaps the tokens for LaTeX, a fenced code block and a Markdown table.
 * Tokens are letters and digits only, so mammoth passes them through unescaped.
 */

type El = { name: string; open: string; close: string; children: Node[] };
type Node = El | string;

function parseXml(xml: string): El {
  const root: El = { name: "#root", open: "", close: "", children: [] };
  const stack = [root];
  for (const [tok] of xml.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]+>|[^<]+/g)) {
    const top = stack[stack.length - 1];
    if (tok[0] !== "<" || tok[1] === "?" || tok[1] === "!") top.children.push(tok);
    else if (tok[1] === "/") stack.pop()!.close = tok;
    else {
      const el: El = { name: tok.match(/^<([^\s/>]+)/)![1], open: tok, close: "", children: [] };
      top.children.push(el);
      if (!tok.endsWith("/>")) stack.push(el);
    }
  }
  return root;
}

const toXml = (n: Node): string => (typeof n === "string" ? n : n.open + n.children.map(toXml).join("") + n.close);
const isEl = (n: Node): n is El => typeof n !== "string";
const kid = (el: El | undefined, name: string) => el?.children.find((c): c is El => isEl(c) && c.name === name);
const kids = (el: El, name: string) => el.children.filter((c): c is El => isEl(c) && c.name === name);
const attr = (el: El | undefined, key: string) => el?.open.match(new RegExp(`\\s${key}="([^"]*)"`))?.[1];
function has(el: El, test: (e: El) => boolean): boolean {
  return el.children.some((c) => isEl(c) && (test(c) || has(c, test)));
}

const decode = (s: string) =>
  s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()],
  );
const textOf = (el: El) => decode(el.children.filter((c): c is string => typeof c === "string").join(""));

// ---------- equations ----------

const SYMBOLS: Record<string, string> = {
  "−": "-", "–": "-", "×": "\\times", "÷": "\\div", "·": "\\cdot", "±": "\\pm", "≤": "\\le", "≥": "\\ge",
  "≠": "\\neq", "≈": "\\approx", "∞": "\\infty", "→": "\\to", "…": "\\ldots", "√": "\\surd", "∑": "\\sum",
  "∏": "\\prod", "∫": "\\int", "∂": "\\partial", "∈": "\\in", "′": "'",
  α: "\\alpha", β: "\\beta", γ: "\\gamma", δ: "\\delta", ε: "\\epsilon", ζ: "\\zeta", η: "\\eta", θ: "\\theta",
  κ: "\\kappa", λ: "\\lambda", μ: "\\mu", ν: "\\nu", ξ: "\\xi", π: "\\pi", ρ: "\\rho", σ: "\\sigma", τ: "\\tau",
  φ: "\\phi", χ: "\\chi", ψ: "\\psi", ω: "\\omega", Γ: "\\Gamma", Δ: "\\Delta", Θ: "\\Theta", Λ: "\\Lambda",
  Π: "\\Pi", Σ: "\\Sigma", Φ: "\\Phi", Ψ: "\\Psi", Ω: "\\Omega",
  "%": "\\%", "&": "\\&", "#": "\\#", $: "\\$", _: "\\_", "{": "\\{", "}": "\\}", "\\": "\\backslash",
};
const ACCENTS: Record<string, string> = { "̄": "\\bar", "̅": "\\bar", "̂": "\\hat", "̃": "\\tilde", "̇": "\\dot", "⃗": "\\vec" };

/** Joins LaTeX pieces, adding a space where a command like \sigma would otherwise run into a letter. */
const cat = (parts: string[]) =>
  parts.reduce((acc, p) => acc + (/\\[a-zA-Z]+$/.test(acc) && /^[a-zA-Z]/.test(p) ? " " : "") + p, "");

function mathText(s: string): string {
  const out: string[] = [];
  for (let i = 0; i < s.length; ) {
    const word = /[A-Za-z]{2,}(?: [A-Za-z]{2,})*(?![̀-ͯ])/y;
    word.lastIndex = i;
    const w = word.exec(s);
    if (w) {
      out.push(`\\text{${w[0]}}`);
      i += w[0].length;
      continue;
    }
    if (s[i] === " ") {
      let j = i;
      while (s[j] === " ") j++;
      out.push(j - i > 1 ? "\\quad " : " ");
      i = j;
      continue;
    }
    const ch = String.fromCodePoint(s.codePointAt(i)!);
    const mapped = SYMBOLS[ch] ?? ch;
    const accent = ACCENTS[s[i + ch.length]];
    out.push(accent ? `${accent}{${mapped}}` : mapped);
    i += ch.length + (accent ? 1 : 0);
  }
  return cat(out);
}

const ON = (el: El | undefined) => !!el && !["0", "false", "off"].includes(attr(el, "m:val") ?? "1");

function latex(n: Node): string {
  if (!isEl(n) || n.name.endsWith("Pr") || !n.name.startsWith("m:")) return "";
  const inner = (name: string) => cat((kid(n, name)?.children ?? []).map(latex));
  const pr = kid(n, n.name + "Pr");
  switch (n.name) {
    case "m:r":
      return mathText(kids(n, "m:t").map(textOf).join(""));
    case "m:f":
      return `\\frac{${inner("m:num")}}{${inner("m:den")}}`;
    case "m:sSup":
      return `{${inner("m:e")}}^{${inner("m:sup")}}`;
    case "m:sSub":
      return `{${inner("m:e")}}_{${inner("m:sub")}}`;
    case "m:sSubSup":
      return `{${inner("m:e")}}_{${inner("m:sub")}}^{${inner("m:sup")}}`;
    case "m:sPre":
      return `{}_{${inner("m:sub")}}^{${inner("m:sup")}}{${inner("m:e")}}`;
    case "m:rad": {
      const deg = inner("m:deg");
      return ON(kid(pr, "m:degHide")) || !deg ? `\\sqrt{${inner("m:e")}}` : `\\sqrt[${deg}]{${inner("m:e")}}`;
    }
    case "m:nary": {
      const op = mathText(attr(kid(pr, "m:chr"), "m:val") ?? "∫");
      const sub = inner("m:sub");
      const sup = inner("m:sup");
      return cat([op + (sub ? `_{${sub}}` : "") + (sup ? `^{${sup}}` : ""), inner("m:e")]);
    }
    case "m:d": {
      const ch = (k: string, d: string) => {
        const v = attr(kid(pr, k), "m:val") ?? d;
        return v === "{" ? "\\{" : v === "}" ? "\\}" : v;
      };
      return ch("m:begChr", "(") + kids(n, "m:e").map((e) => cat(e.children.map(latex))).join(ch("m:sepChr", "|")) + ch("m:endChr", ")");
    }
    case "m:bar":
      return `\\overline{${inner("m:e")}}`;
    case "m:acc":
      return `${ACCENTS[attr(kid(pr, "m:chr"), "m:val") ?? "̂"] ?? "\\hat"}{${inner("m:e")}}`;
    case "m:limLow":
      return `{${inner("m:e")}}_{${inner("m:lim")}}`;
    case "m:limUpp":
      return `{${inner("m:e")}}^{${inner("m:lim")}}`;
    case "m:eqArr":
      return kids(n, "m:e").map((e) => cat(e.children.map(latex))).join(" \\\\ ");
    case "m:m":
      return `\\begin{matrix}${kids(n, "m:mr").map((r) => kids(r, "m:e").map((e) => cat(e.children.map(latex))).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
    default: // m:oMath, m:e, m:box, m:func and anything unknown: keep what is inside
      return cat(n.children.map(latex));
  }
}

/** LaTeX for an <m:oMath> (or <m:oMathPara>) element, given as XML. */
export function ommlToLatex(xml: string): string {
  return cat(parseXml(xml).children.map(latex)).trim();
}

// ---------- document rewrite ----------

const MONO = /consolas|courier|mono|menlo|monaco|source code|fira code|lucida console/i;
const isMath = (e: El) => e.name === "m:oMath" || e.name === "m:oMathPara";

/** Runs in document order, skipping equations. */
function runs(el: El): El[] {
  return el.children.flatMap((c) => (!isEl(c) || isMath(c) ? [] : c.name === "w:r" ? [c] : runs(c)));
}
function runText(r: El, br: string, tab: string): string {
  return r.children
    .filter(isEl)
    .map((c) => (c.name === "w:t" ? textOf(c) : c.name === "w:tab" ? tab : c.name === "w:br" || c.name === "w:cr" ? br : ""))
    .join("");
}
const hasText = (p: El) => runs(p).some((r) => runText(r, "x", "x").trim() !== "") || has(p, isMath);

function isCode(p: El): boolean {
  if (p.name !== "w:p" || has(p, isMath) || has(p, (e) => e.name === "w:drawing")) return false;
  const texty = runs(p).filter((r) => runText(r, "", "").trim() !== "");
  return texty.length > 0 && texty.every((r) => MONO.test(attr(kid(kid(r, "w:rPr"), "w:rFonts"), "w:ascii") ?? attr(kid(kid(r, "w:rPr"), "w:rFonts"), "w:hAnsi") ?? ""));
}

/** A paragraph's text for a table cell: equations as inline LaTeX, breaks as <br>. */
function cellText(el: El): string {
  return el.children
    .map((c) => {
      if (!isEl(c)) return "";
      if (isMath(c)) return `$${cat([latex(c)]).trim()}$`;
      if (c.name === "w:r") return runText(c, "<br>", " ");
      return cellText(c);
    })
    .join("");
}

export async function prepareDocx(buffer: Buffer): Promise<{ buffer: Buffer; restore: (md: string) => string }> {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file) return { buffer, restore: (md) => md };
  const root = parseXml(await file.async("string"));

  const values: string[] = [];
  const token = (md: string) => `DOCXTOKEN${values.push(md) - 1}Z`;
  const tokenRun = (md: string) => `<w:r><w:t>${token(md)}</w:t></w:r>`;

  // 1. Data tables (2+ cells, no pictures or nested tables) become Markdown tables.
  (function tables(el: El) {
    el.children.forEach((c, i) => {
      if (!isEl(c)) return;
      if (c.name === "w:tbl") {
        const rows = kids(c, "w:tr").map((tr) =>
          kids(tr, "w:tc").map((tc) => kids(tc, "w:p").map(cellText).map((t) => t.trim()).filter(Boolean).join("<br>").replace(/\|/g, "\\|").replace(/\s+/g, " ")),
        );
        const width = Math.max(0, ...rows.map((r) => r.length));
        if (width >= 2 && !has(c, (e) => e.name === "w:drawing" || e.name === "w:pict" || e.name === "w:tbl")) {
          const line = (r: string[]) => `| ${Array.from({ length: width }, (_, k) => r[k] ?? "").join(" | ")} |`;
          el.children[i] = `<w:p>${tokenRun([line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n"))}</w:p>`;
          return;
        }
      }
      tables(c);
    });
  })(root);

  // 2. Equations: alone in their paragraph → $$display$$, otherwise $inline$.
  (function equations(el: El) {
    el.children.forEach((c, i) => {
      if (!isEl(c)) return;
      if (c.name === "w:p") {
        const alone = c.children.filter((x) => isEl(x) && isMath(x)).length === 1 && !runs(c).some((r) => runText(r, "", "").trim() !== "");
        c.children = c.children.map((x) => {
          if (!isEl(x) || !isMath(x)) return x;
          const tex = cat([latex(x)]).trim();
          return tokenRun(alone || x.name === "m:oMathPara" ? `$$${tex}$$` : `$${tex}$`);
        });
      }
      equations(c);
      void i;
    });
  })(root);

  // 3. Consecutive code paragraphs (blank ones between them included) become one fenced block.
  (function code(el: El) {
    const out: Node[] = [];
    for (let i = 0; i < el.children.length; i++) {
      const c = el.children[i];
      if (isEl(c) && isCode(c)) {
        const lines: string[] = [];
        let j = i;
        for (; j < el.children.length; j++) {
          const d = el.children[j];
          if (typeof d === "string" && !d.trim()) continue;
          if (!isEl(d)) break;
          if (isCode(d)) lines.push(runs(d).map((r) => runText(r, "\n", "\t")).join(""));
          else if (d.name === "w:p" && !hasText(d) && !has(d, (e) => e.name === "w:drawing")) {
            const next = el.children.slice(j + 1).find(isEl);
            if (!next || !(isCode(next) || (next.name === "w:p" && !hasText(next)))) break;
            lines.push("");
          } else break;
        }
        while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
        out.push(`<w:p>${tokenRun("```\n" + lines.join("\n") + "\n```")}</w:p>`);
        i = j - 1;
        continue;
      }
      if (isEl(c)) code(c);
      out.push(c);
    }
    el.children = out;
  })(root);

  if (values.length === 0) return { buffer, restore: (md) => md };
  zip.file("word/document.xml", toXml(root));
  return {
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
    // A function replacer, so `$$` in LaTeX is not read as a replacement pattern.
    restore: (md) => md.replace(/DOCXTOKEN(\d+)Z/g, (_, n: string) => values[Number(n)]),
  };
}
