import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { convertDocxToMarkdown } from "@/lib/parsers/docx";
import { ommlToLatex } from "@/lib/parsers/docxPrep";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const run = (t: string, font?: string) =>
  `<w:r>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (...runs: string[]) => `<w:p>${runs.join("")}</w:p>`;
const code = (t: string) => p(run(t, "Consolas"));
const mr = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`;
const math = (inner: string) => `<m:oMath>${inner}</m:oMath>`;
const cell = (...ps: string[]) => `<w:tc>${ps.join("")}</w:tc>`;
const table = (...rows: string[][]) => `<w:tbl>${rows.map((r) => `<w:tr>${r.join("")}</w:tr>`).join("")}</w:tbl>`;

async function docx(body: string) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${body}</w:body></w:document>`);
  return (await convertDocxToMarkdown(await zip.generateAsync({ type: "nodebuffer" }))).text;
}

describe("docx equations", () => {
  it("keeps a formula on its own line as display LaTeX", async () => {
    const text = await docx(p(run("Before.")) + p(math(mr("position = 1 + p × (n − 1)"))) + p(run("After.")));
    expect(text).toContain("$$\\text{position} = 1 + p \\times (n - 1)$$");
    expect(text.indexOf("Before")).toBeLessThan(text.indexOf("$$"));
    expect(text.indexOf("$$")).toBeLessThan(text.indexOf("After"));
  });
  it("keeps an inline formula inline", async () => {
    const f = "<m:f><m:num>" + mr("Σx") + "</m:num><m:den>" + mr("n") + "</m:den></m:f>";
    expect(await docx(p(run("Mean is "), math(f), run(" here.")))).toContain("Mean is $\\frac{\\Sigma x}{n}$ here\\.");
  });
  it("converts sums, powers, subscripts, roots and bars", () => {
    const sSup = (e: string, s: string) => `<m:sSup><m:e>${e}</m:e><m:sup>${s}</m:sup></m:sSup>`;
    const sSub = (e: string, s: string) => `<m:sSub><m:e>${e}</m:e><m:sub>${s}</m:sub></m:sSub>`;
    const sum = `<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${mr("i=1")}</m:sub><m:sup>${mr("N")}</m:sup><m:e>${sSup(mr("(") + sSub(mr("x"), mr("i")) + mr(" − μ)"), mr("2"))}</m:e></m:nary>`;
    const xml = math(sSup(mr("σ"), mr("2")) + mr(" = ") + `<m:f><m:num>${sum}</m:num><m:den>${mr("N")}</m:den></m:f>` + mr(",    σ = ") + `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${sSup(mr("σ"), mr("2"))}</m:e></m:rad>`);
    expect(ommlToLatex(xml)).toBe("{\\sigma}^{2} = \\frac{\\sum_{i=1}^{N}{({x}_{i} - \\mu)}^{2}}{N},\\quad \\sigma = \\sqrt{{\\sigma}^{2}}");
    expect(ommlToLatex(math(mr("x̄")))).toBe("\\bar{x}");
  });
  it("keeps the plain text of parts it does not know, and escapes %", () => {
    expect(ommlToLatex(math(`<m:groupChr><m:e>${mr("50% a")}</m:e></m:groupChr>`))).toBe("50\\% a");
  });
});

describe("docx code", () => {
  it("joins consecutive code lines into one exact code block", async () => {
    const text = await docx(p(run("Run this:")) + code("WITH ranked AS (") + code("  SELECT COUNT(*) AS n_rows") + p() + code("  FROM orders_2026") + code(")") + p(run("Done.")));
    expect(text).toContain("```\nWITH ranked AS (\n  SELECT COUNT(*) AS n_rows\n\n  FROM orders_2026\n)\n```");
    expect(text.indexOf("Run this")).toBeLessThan(text.indexOf("```"));
    expect(text.lastIndexOf("```")).toBeLessThan(text.indexOf("Done"));
  });
  it("keeps line breaks and tabs inside a code paragraph, and decodes entities", async () => {
    const xml = `<w:p><w:r><w:rPr><w:rFonts w:ascii="Courier New"/></w:rPr><w:t>if a &lt; b &amp;&amp; c:</w:t><w:br/><w:tab/><w:t>go()</w:t></w:r></w:p>`;
    expect(await docx(xml)).toContain("```\nif a < b && c:\n\tgo()\n```");
  });
  it("does not treat a sentence with one code word as code", async () => {
    const text = await docx(p(run("Use "), run("delivery_time_min", "Consolas"), run(" here.")));
    expect(text).not.toContain("```");
  });
});

describe("docx tables", () => {
  it("turns a data table into a Markdown table", async () => {
    const text = await docx(table([cell(p(run("Innings"))), cell(p(run("1"))), cell(p(run("Total")))], [cell(p(run("Batter S"))), cell(p(run("5"))), cell(p(run("a|b")))]));
    expect(text).toContain("| Innings | 1 | Total |\n| --- | --- | --- |\n| Batter S | 5 | a\\|b |");
  });
  it("leaves a one-cell box alone, but still fixes the code and formula in it", async () => {
    const text = await docx(table([cell(code("SELECT 1"), code("FROM t"))]) + table([cell(p(math(mr("IQR = Q3 − Q1"))))]));
    expect(text).toContain("```\nSELECT 1\nFROM t\n```");
    expect(text).toContain("$$\\text{IQR} = Q3 - Q1$$");
    expect(text).not.toContain("| ---");
  });
  it("puts an inline formula in a cell as LaTeX", async () => {
    const text = await docx(table([cell(p(run("f"))), cell(p(run("v")))], [cell(p(math(mr("z")))), cell(p(run("1")))]));
    expect(text).toContain("| $z$ | 1 |");
  });
});
