import React, { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { FileHeart, FileImage, FileText, Lock, Plus, ShieldCheck, Trash2, Upload } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BottomNav } from "@/components/BottomNav";
import { PageHeader } from "@/components/care";
import { errorMessage, openBlob, records } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DocumentKind, MedicalDocument } from "@/types/api";

const KINDS: { key: DocumentKind; label: string }[] = [
  { key: "lab_report", label: "Lab report" },
  { key: "prescription", label: "Prescription" },
  { key: "discharge_summary", label: "Discharge summary" },
  { key: "scan", label: "Scan / X-ray" },
  { key: "vaccination", label: "Vaccination" },
  { key: "other", label: "Other" },
];

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const MAX_MB = 5;

const sizeLabel = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function DocIcon({ doc }: { doc: MedicalDocument }) {
  const Icon = doc.mimeType === "application/pdf" ? FileText : FileImage;
  return (
    <span className="w-11 h-11 shrink-0 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
      <Icon size={20} />
    </span>
  );
}

/** The patient's reports, prescriptions and scans, shared with a hospital only in an emergency or booking. */
const Records: React.FC = () => {
  const [docs, setDocs] = useState<MedicalDocument[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<DocumentKind>("lab_report");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    records
      .list()
      .then((r) => setDocs(r.documents))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const pick = (f: File | null) => {
    setFormError("");
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) return setFormError(`Files must be ${MAX_MB} MB or smaller.`);
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 120));
    setOpen(true);
  };

  const reset = () => {
    setOpen(false);
    setFile(null);
    setTitle("");
    setDate("");
    setKind("lab_report");
    setFormError("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    if (title.trim().length < 2) return setFormError("Please give the document a name.");
    setSaving(true);
    setFormError("");
    try {
      const { document } = await records.upload(file, { kind, title: title.trim(), documentDate: date || undefined });
      setDocs((d) => [document, ...(d ?? [])]);
      reset();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const view = async (doc: MedicalDocument) => {
    setBusyId(doc.id);
    try {
      openBlob(await records.file(doc.id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (doc: MedicalDocument) => {
    if (!window.confirm(`Delete "${doc.title}"?`)) return;
    setBusyId(doc.id);
    try {
      await records.remove(doc.id);
      setDocs((d) => (d ?? []).filter((x) => x.id !== doc.id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="whole-container pb-28!">
      <PageHeader title="Medical records" subtitle="Reports, prescriptions and scans" />

      <div className="mt-4 rounded-2xl p-4 bg-brand-soft flex gap-3">
        <ShieldCheck className="text-brand shrink-0" />
        <p className="text-sm">
          In an emergency or bed booking, your records are sent to that hospital only, with your consent. The hospital loses
          access if the request is cancelled or passed on.
        </p>
      </div>

      <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="mt-4 w-full h-12 rounded-xl bg-brand text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
      >
        <Upload size={18} /> Upload a report
      </button>
      {formError && !open && <p className="form-error mt-2">{formError}</p>}

      <div className="mt-5 flex flex-col gap-2">
        {docs === null && !error && (
          <div className="py-10 flex justify-center">
            <Spinner className="size-10 text-brand" />
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
        {docs?.length === 0 && (
          <div className="py-10 text-center text-muted-foreground">
            <FileHeart className="mx-auto mb-2" />
            <p className="text-sm">No records yet. Add recent blood tests, prescriptions or discharge summaries so hospitals have them in an emergency.</p>
          </div>
        )}
        {docs?.map((doc) => (
          <div key={doc.id} className="rounded-2xl bg-card border border-border p-3 flex items-center gap-3">
            <button type="button" onClick={() => view(doc)} className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer">
              <DocIcon doc={doc} />
              <div className="min-w-0">
                <p className="font-semibold leading-tight truncate">{doc.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {doc.kindLabel}
                  {doc.documentDate && ` · ${formatDate(doc.documentDate)}`} · {sizeLabel(doc.sizeBytes)}
                </p>
              </div>
              {busyId === doc.id && <Spinner className="size-4 text-brand" />}
            </button>
            <button type="button" aria-label={`Delete ${doc.title}`} onClick={() => remove(doc)} className="w-9 h-9 rounded-lg text-muted-foreground hover:text-red-600 flex items-center justify-center cursor-pointer">
              <Trash2 size={17} />
            </button>
          </div>
        ))}
      </div>

      {docs && docs.length > 0 && (
        <p className="mt-4 text-xs text-muted-foreground flex items-center gap-1.5 justify-center">
          <Lock size={12} /> Stored securely. Only you, and hospitals you share with, can open them.
        </p>
      )}

      <Dialog open={open} onOpenChange={(o) => !o && reset()}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl">
          <DialogHeader>
            <DialogTitle>Add to your records</DialogTitle>
            <DialogDescription>{file ? `${file.name} · ${sizeLabel(file.size)}` : ""}</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-4">
            <div>
              <p className="text-sm font-medium mb-2">Type</p>
              <div className="flex flex-wrap gap-2">
                {KINDS.map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    onClick={() => setKind(k.key)}
                    className={cn(
                      "px-3 h-8 rounded-full text-sm border cursor-pointer",
                      kind === k.key ? "bg-brand text-white border-brand" : "bg-card border-border",
                    )}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Name</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. HbA1c blood test, Apollo Labs"
                className="h-11 rounded-xl border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-brand"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Date of report <span className="text-muted-foreground font-normal">(optional)</span></span>
              <input
                type="date"
                value={date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDate(e.target.value)}
                className="h-11 rounded-xl border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-brand"
              />
            </label>
            {formError && <p className="form-error">{formError}</p>}
            <button
              type="submit"
              disabled={saving}
              className="h-11 rounded-xl bg-brand text-white font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Spinner className="size-5 text-white" /> : <Plus size={18} />} Save
            </button>
          </form>
        </DialogContent>
      </Dialog>

      <BottomNav />
    </div>
  );
};

export default Records;
