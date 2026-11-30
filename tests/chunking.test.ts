import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkText } from "@/lib/chunking";

const pricing = fs.readFileSync("samples/knowledge/carenest-dental/services-and-pricing.md", "utf8");

describe("chunkText", () => {
  it("keeps a table with its heading and every row (the Baner Sunday-hours bug)", () => {
    const chunks = chunkText(pricing);
    const clinics = chunks.filter((c) => c.includes("Orchid Plaza"));
    expect(clinics).toHaveLength(1);
    expect(clinics[0]).toContain("Our clinics");
    expect(clinics[0]).toContain("| Clinic | Address | Hours |");
    for (const clinic of ["Baner", "Kothrud", "Viman Nagar"]) expect(clinics[0]).toContain(`| ${clinic} |`);
    expect(clinics[0]).toContain("Sun 10:00 am – 2:00 pm");
  });

  it("doesn't mix sections and labels each passage with its section", () => {
    const chunks = chunkText(pricing);
    const rct = chunks.find((c) => c.includes("Root canal treatment (molar)"))!;
    expect(rct).toContain("Root canal treatment and crowns");
    expect(rct).not.toContain("Orchid Plaza");
    expect(rct).not.toContain("teeth whitening");
  });

  it("never cuts in the middle of a word", () => {
    for (const c of chunkText(pricing)) {
      const firstContentLine = c.split("\n").find((l) => l && !l.startsWith("## "))!;
      expect(firstContentLine, firstContentLine).toMatch(/^(\||[A-Z0-9#*₹-]|[^\x00-\x7F])/);
    }
  });

  it("splits long tables by rows and repeats the header", () => {
    const rows = Array.from({ length: 60 }, (_, i) => `| Item ${i} | ₹${i * 100} | Some description of item number ${i} |`);
    const doc = ["## Price list", "", "| Item | Price | Notes |", "| --- | --- | --- |", ...rows].join("\n");
    const chunks = chunkText(doc, { limit: 600 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(600);
      expect(c).toContain("## Price list");
      expect(c).toContain("| Item | Price | Notes |\n| --- | --- | --- |");
    }
    const all = chunks.join("\n");
    for (const r of rows) expect(all).toContain(r);
  });

  it("splits long paragraphs at sentence ends, including Hindi full stops", () => {
    const en = Array.from({ length: 40 }, (_, i) => `This is sentence number ${i} about the clinic.`).join(" ");
    const hi = Array.from({ length: 40 }, (_, i) => `यह क्लिनिक के बारे में वाक्य संख्या ${i} है।`).join(" ");
    for (const text of [en, hi]) {
      const chunks = chunkText(text, { limit: 300 });
      expect(chunks.length).toBeGreaterThan(2);
      for (const c of chunks) {
        expect(c.length).toBeLessThanOrEqual(300);
        expect(c).toMatch(/[.।]$/);
      }
    }
  });

  it("groups CSV rows under the column header", () => {
    const csv = fs.readFileSync("samples/knowledge/brewline-coffee/product-catalog.csv", "utf8");
    const chunks = chunkText(csv, { csv: true, limit: 500 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.startsWith("product,type,origin,roast")).toBe(true);
    expect(chunks.join("\n")).toContain("Baba Budan Estate");
  });

  it("handles plain text without headings", () => {
    expect(chunkText("Open Monday to Saturday, 9am to 7pm. Closed on Sundays.")).toEqual(["Open Monday to Saturday, 9am to 7pm. Closed on Sundays."]);
    expect(chunkText("   ")).toEqual([]);
  });
});
