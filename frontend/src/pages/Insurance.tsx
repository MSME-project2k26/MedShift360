import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Check, Copy, Pencil, Plus, ShieldCheck, ShieldPlus, Info } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Card, EmptyState, ErrorState, LoadingState, Page, PageHeader, SectionLabel } from "@/components/page";
import { useProfile, useUpdateProfile } from "@/hooks/queries";
import { errorMessage } from "@/lib/api";
import { formatAbha, NOT_ADDED } from "@/lib/format";
import type { InsuranceFields } from "@/types/api";

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable (e.g. insecure context); nothing to do
    }
  };
  return (
    <button type="button" onClick={copy} aria-label={`Copy ${label}`} className="p-1.5 rounded-lg cursor-pointer hover:bg-white/15">
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </button>
  );
}

function DetailRow({ label, value, copyLabel }: { label: string; value: string | null; copyLabel?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1 font-medium text-right">
        {value ?? <span className="text-muted-foreground font-normal">{NOT_ADDED}</span>}
        {value && copyLabel && (
          <span className="text-muted-foreground"><CopyButton value={value} label={copyLabel} /></span>
        )}
      </span>
    </div>
  );
}

const EMPTY_FORM = { insuranceProvider: "", insurancePolicyNumber: "", abhaNumber: "", pmjayId: "" };
type FormState = typeof EMPTY_FORM;

const Insurance = () => {
  const { data, error: loadError, refetch } = useProfile();
  const saveMutation = useUpdateProfile();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  if (!data) {
    return (
      <Page>
        <PageHeader title="Insurance" subtitle="Your health cover and government IDs" />
        {loadError ? <ErrorState message={errorMessage(loadError)} onRetry={() => void refetch()} /> : <LoadingState />}
      </Page>
    );
  }

  const { user, profile } = data;
  const hasPolicy = Boolean(profile.insuranceProvider || profile.insurancePolicyNumber);

  const openEditor = () => {
    setForm({
      insuranceProvider: profile.insuranceProvider ?? "",
      insurancePolicyNumber: profile.insurancePolicyNumber ?? "",
      abhaNumber: profile.abhaNumber ?? "",
      pmjayId: profile.pmjayId ?? "",
    });
    saveMutation.reset();
    setEditing(true);
  };

  const update = (field: keyof FormState) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    // Empty fields clear the value on the server
    const patch = Object.fromEntries(
      Object.entries(form).map(([key, value]) => [key, value.trim() || null]),
    ) as InsuranceFields;
    saveMutation.mutate(patch, { onSuccess: () => setEditing(false) });
  };

  return (
    <Page>
      <PageHeader
        title="Insurance"
        subtitle="Your health cover and government IDs"
        action={
          hasPolicy && (
            <button
              type="button"
              onClick={openEditor}
              aria-label="Edit insurance"
              className="w-10 h-10 shrink-0 rounded-full bg-card border border-border flex items-center justify-center cursor-pointer"
            >
              <Pencil size={18} />
            </button>
          )
        }
      />

      {hasPolicy ? (
        /* Policy card */
        <div className="relative overflow-hidden rounded-2xl p-5 text-white bg-linear-to-br from-brand to-brand-strong shadow-lg shadow-brand/25">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-white/10" />
          <div className="absolute -right-4 -bottom-16 w-32 h-32 rounded-full bg-white/10" />

          <div className="relative flex items-center justify-between">
            <span className="flex items-center gap-2 font-semibold">
              <ShieldCheck size={20} /> {profile.insuranceProvider ?? "Health insurance"}
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-white/20">Health</span>
          </div>

          <p className="relative text-xs text-white/70 mt-6">Policy number</p>
          <div className="relative flex items-center gap-1">
            <p className="text-xl font-semibold tracking-wider">{profile.insurancePolicyNumber ?? "—"}</p>
            {profile.insurancePolicyNumber && <CopyButton value={profile.insurancePolicyNumber} label="policy number" />}
          </div>

          <p className="relative text-xs text-white/70 mt-4">Policy holder</p>
          <p className="relative font-medium">{user.fullName}</p>
        </div>
      ) : (
        <EmptyState
          icon={ShieldPlus}
          title="No insurance added"
          text="Add your policy so hospitals can process admissions faster."
          action={
            <button type="button" onClick={openEditor} className="signup-btn flex items-center justify-center gap-2">
              <Plus size={18} /> Add insurance
            </button>
          }
        />
      )}

      <SectionLabel>Government health IDs</SectionLabel>
      <Card className="divide-y divide-border">
        <DetailRow label="ABHA number" value={profile.abhaNumber && formatAbha(profile.abhaNumber)} copyLabel="ABHA number" />
        <DetailRow label="PM-JAY ID" value={profile.pmjayId} copyLabel="PM-JAY ID" />
      </Card>
      {/* Without a policy, the empty-state button already opens the same form */}
      {hasPolicy && !profile.abhaNumber && !profile.pmjayId && (
        <button type="button" onClick={openEditor} className="link-btn text-sm mt-3 px-1">+ Add ABHA / PM-JAY ID</button>
      )}

      <div className="mt-6 flex gap-3 rounded-2xl p-4 bg-brand-soft text-sm">
        <Info size={18} className="text-brand shrink-0 mt-0.5" />
        <p>Your insurance details are included in your emergency medical card, so hospitals can see them at admission.</p>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl">
          <DialogHeader>
            <DialogTitle>{hasPolicy ? "Edit insurance" : "Add insurance"}</DialogTitle>
            <DialogDescription>Leave a field empty to remove it.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="mt-2">
            <h5 className="inp-txt">Insurance provider</h5>
            <Input type="text" value={form.insuranceProvider} onChange={update("insuranceProvider")} placeholder="Eg. Star Health" maxLength={100} />

            <h5 className="inp-txt">Policy number</h5>
            <Input type="text" value={form.insurancePolicyNumber} onChange={update("insurancePolicyNumber")} placeholder="Eg. SH-778812" maxLength={50} />

            <h5 className="inp-txt">ABHA number</h5>
            <Input type="text" value={form.abhaNumber} onChange={update("abhaNumber")} inputMode="numeric" placeholder="14 digits" maxLength={17} />

            <h5 className="inp-txt">PM-JAY ID</h5>
            <Input type="text" value={form.pmjayId} onChange={update("pmjayId")} placeholder="Ayushman Bharat ID" maxLength={30} />

            {saveMutation.error && <p className="form-error">{errorMessage(saveMutation.error)}</p>}

            <button type="submit" className="signup-btn mt-2!" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save"}
            </button>
          </form>
        </DialogContent>
      </Dialog>

    </Page>
  );
};

export default Insurance;
