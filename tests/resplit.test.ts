import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDocument } from "@/lib/ingest";
import { retrieve } from "@/lib/rag";
import { CHUNKER_VERSION } from "@/lib/chunking";
import { seed } from "./helpers";

describe("stored document text", () => {
  it("is kept on upload with the splitter version", async () => {
    const f = seed();
    const id = await addDocument({ assistantId: f.assistantId, title: "Hours", sourceType: "text", source: "", text: "## Hours\n\nOpen Monday to Saturday, 9am to 7pm." });
    expect(db().prepare("SELECT body, chunker FROM documents WHERE id = ?").get(id)).toEqual({ body: "## Hours\n\nOpen Monday to Saturday, 9am to 7pm.", chunker: CHUNKER_VERSION });
  });

  it("lets documents split by an older splitter be re-split automatically", async () => {
    const f = seed();
    const text = "## Our clinics\n\n| Clinic | Hours |\n| --- | --- |\n| Baner | Sun 10:00 am – 2:00 pm |\n| Kothrud | closed Sunday |";
    const id = await addDocument({ assistantId: f.assistantId, title: "Clinics", sourceType: "text", source: "", text });
    // Pretend it was split badly by an older version.
    db().prepare("UPDATE documents SET chunker = 1 WHERE id = ?").run(id);
    db().prepare("UPDATE chunks SET content = 've Road | closed Sunday |' WHERE document_id = ?").run(id);
    await retrieve(f.assistantId, "Sunday hours");
    const chunks = db().prepare("SELECT content FROM chunks WHERE document_id = ?").all(id) as { content: string }[];
    expect(chunks.map((c) => c.content).join("\n")).toContain("| Baner | Sun 10:00 am – 2:00 pm |");
    expect((db().prepare("SELECT chunker FROM documents WHERE id = ?").get(id) as { chunker: number }).chunker).toBe(CHUNKER_VERSION);
  });

  it("leaves older documents without stored text alone", async () => {
    const f = seed(); // seed() documents have no body
    const before = db().prepare("SELECT COUNT(*) n FROM chunks WHERE document_id = ?").get(f.documentId);
    await retrieve(f.assistantId, "anything");
    expect(db().prepare("SELECT COUNT(*) n FROM chunks WHERE document_id = ?").get(f.documentId)).toEqual(before);
  });
});
