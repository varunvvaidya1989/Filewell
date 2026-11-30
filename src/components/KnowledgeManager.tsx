"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Globe, Loader2, Trash2, Type, UploadCloud, Eye } from "lucide-react";
import { api } from "@/lib/client";
import { Badge, Button, Card, EmptyState, Input, Textarea, cx, fmtDate } from "./ui";

type Doc = { id: string; title: string; source_type: "file" | "url" | "text"; source: string; chars: number; chunk_count: number; created_at: number; embedder: string; added_by_name?: string | null };

export function KnowledgeManager({
  assistantId,
  initialDocs,
  embedder,
  details,
}: {
  assistantId: string;
  initialDocs: Doc[];
  embedder: string;
  /** Rendered after the "Add knowledge" card (the business details form). */
  details?: React.ReactNode;
}) {
  const router = useRouter();
  const [docs, setDocs] = useState(initialDocs);
  const [tab, setTab] = useState<"file" | "url" | "text">("file");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<{ title: string; chunks: { idx: number; content: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const endpoint = `/api/assistants/${assistantId}/documents`;
  const added = (d: Doc) => {
    setDocs((ds) => [d, ...ds]);
    router.refresh();
  };

  async function uploadFiles(files: FileList | File[]) {
    setError("");
    for (const file of Array.from(files)) {
      setBusy(`Indexing ${file.name}…`);
      const fd = new FormData();
      fd.append("file", file);
      try {
        const { document } = await api<{ document: Doc }>(endpoint, { method: "POST", body: fd });
        added(document);
      } catch (e) {
        setError(`${file.name}: ${(e as Error).message}`);
        break;
      }
    }
    setBusy(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function submitJson(body: object, reset: () => void) {
    setError("");
    setBusy("Indexing…");
    try {
      const { document } = await api<{ document: Doc }>(endpoint, { method: "POST", json: body });
      added(document);
      reset();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  async function remove(d: Doc) {
    if (!confirm(`Remove "${d.title}" from the knowledge base?`)) return;
    await api(`/api/documents/${d.id}`, { method: "DELETE" });
    setDocs((ds) => ds.filter((x) => x.id !== d.id));
    router.refresh();
  }

  async function view(d: Doc) {
    const r = await api<{ chunks: { idx: number; content: string }[] }>(`/api/documents/${d.id}`);
    setPreview({ title: d.title, chunks: r.chunks });
  }

  const tabs = [
    { id: "file" as const, label: "Upload files", icon: UploadCloud },
    { id: "url" as const, label: "Website URL", icon: Globe },
    { id: "text" as const, label: "Paste text", icon: Type },
  ];

  return (
    <div className="p-4 sm:p-8 max-w-5xl w-full mx-auto space-y-6">
      <Card className="p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="font-semibold">Add knowledge</h2>
            <p className="text-sm text-slate-500 mt-0.5">Sources are split into chunks, embedded, and retrieved to ground every answer.</p>
          </div>
          <Badge tone={embedder === "local" ? "slate" : "brand"}>Embeddings: {embedder === "local" ? "built-in lexical" : embedder.replace(/^gateway:/, "")}</Badge>
        </div>
        <div className="mt-4 inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-label={t.label}
              aria-pressed={tab === t.id}
              className={cx(
                "flex items-center justify-center gap-1.5 rounded-md px-3 min-h-11 min-w-11 sm:min-h-8 text-sm font-medium",
                tab === t.id ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-800",
              )}
            >
              <t.icon size={15} /> <span className="hidden sm:inline">{t.label}</span>
            </button>
          ))}
        </div>

        <div className="mt-4">
          {tab === "file" && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
              }}
              onClick={() => !busy && fileRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !busy && (e.preventDefault(), fileRef.current?.click())}
              role="button"
              tabIndex={0}
              aria-label="Upload files"
              className={cx(
                "cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition",
                drag ? "border-brand-500 bg-brand-50" : "border-slate-300 hover:border-slate-400 bg-slate-50/50",
              )}
            >
              <UploadCloud className="mx-auto text-slate-500" size={30} />
              <p className="mt-2 text-sm font-medium">Drop files here or click to browse</p>
              <p className="text-xs text-slate-500 mt-1">PDF, TXT, MD, CSV, JSON, HTML · up to 10 MB each</p>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept=".pdf,.txt,.md,.markdown,.csv,.json,.html,.htm,.tsv,.xml,.yaml,.yml"
                onChange={(e) => e.target.files && uploadFiles(e.target.files)}
              />
            </div>
          )}
          {tab === "url" && (
            <form
              className="flex flex-col sm:flex-row gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                submitJson({ url }, () => setUrl(""));
              }}
            >
              <Input type="url" required placeholder="https://client-site.com/faq" value={url} onChange={(e) => setUrl(e.target.value)} />
              <Button type="submit" disabled={!!busy}>Import page</Button>
            </form>
          )}
          {tab === "text" && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                submitJson({ title, text }, () => {
                  setTitle("");
                  setText("");
                });
              }}
            >
              <Input required placeholder="Title, e.g. Refund policy" value={title} onChange={(e) => setTitle(e.target.value)} />
              <Textarea required rows={6} placeholder="Paste content…" value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex justify-end">
                <Button type="submit" disabled={!!busy}>Add to knowledge base</Button>
              </div>
            </form>
          )}
        </div>
        {busy && (
          <p className="mt-3 text-sm text-slate-600 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" /> {busy}
          </p>
        )}
        {error && <p className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
      </Card>

      {details}

      <div>
        <h2 className="font-semibold mb-3">
          Sources <span className="text-slate-500 font-normal">({docs.length})</span>
        </h2>
        {docs.length === 0 ? (
          <EmptyState icon={<FileText size={30} />} title="No sources yet">
            Add an FAQ, a policy PDF or the client&apos;s website so the assistant can answer from it.
          </EmptyState>
        ) : (
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {docs.map((d) => (
              <div key={d.id} className="flex items-center gap-3 px-4 py-3">
                <div className="h-9 w-9 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                  {d.source_type === "url" ? <Globe size={16} /> : d.source_type === "text" ? <Type size={16} /> : <FileText size={16} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{d.title}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {d.chunk_count} chunks · {(d.chars / 1000).toFixed(1)}k chars · {fmtDate(d.created_at)}
                    {d.added_by_name && <> · added by {d.added_by_name}</>}
                    {d.source_type === "url" && <> · {d.source}</>}
                  </div>
                </div>
                <button onClick={() => view(d)} className="h-11 w-11 sm:h-9 sm:w-9 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Preview chunks of ${d.title}`}>
                  <Eye size={16} />
                </button>
                <button onClick={() => remove(d)} className="h-11 w-11 sm:h-9 sm:w-9 flex items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${d.title}`}>
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </Card>
        )}
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setPreview(null)} />
          <div className="relative w-full max-w-2xl max-h-[80vh] flex flex-col rounded-2xl bg-white shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center">
              <h3 className="font-semibold truncate">{preview.title}</h3>
              <Button variant="ghost" onClick={() => setPreview(null)}>Close</Button>
            </div>
            <div className="overflow-y-auto p-5 space-y-3">
              {preview.chunks.map((c) => (
                <div key={c.idx} className="rounded-lg border border-slate-200 p-3">
                  <div className="text-xs text-slate-500 mb-1">Chunk {c.idx + 1}</div>
                  <p className="text-sm whitespace-pre-wrap text-slate-700">{c.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
