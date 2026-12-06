import React, { useEffect, useState } from "react";
import { Pill, Search, TrendingDown, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BottomNav } from "@/components/BottomNav";
import { api, errorMessage } from "@/lib/api";
import type { Medicine, MedicineDetail, MedicineSearch } from "@/types/api";

const SUGGESTIONS = ["Paracetamol", "Metformin", "Amlodipine", "Atorvastatin", "Telmisartan", "Pantoprazole"];

const rupees = (n: number | null) => (n === null ? "Price not listed" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

function MedicineRow({ m, onOpen, cheaperBy }: { m: Medicine; onOpen?: () => void; cheaperBy?: number }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      className="w-full text-left rounded-2xl bg-card border border-border p-4 flex gap-3 cursor-pointer disabled:cursor-default"
    >
      <span className="w-10 h-10 shrink-0 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
        <Pill size={18} />
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex justify-between gap-2">
          <p className="font-semibold leading-tight">{m.name}</p>
          <p className="font-semibold shrink-0">{rupees(m.priceInr)}</p>
        </div>
        {m.composition && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{m.composition}</p>}
        <p className="text-xs text-muted-foreground mt-1">
          {[m.packSize, m.manufacturer].filter(Boolean).join(" · ")}
        </p>
        {cheaperBy !== undefined && cheaperBy > 0 && (
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 mt-1">₹{cheaperBy.toFixed(0)} cheaper</p>
        )}
      </div>
    </button>
  );
}

/** Medicine prices (MRP) from the Indian medicine price list, with same-ingredient alternatives. */
const Pharmacy: React.FC = () => {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<MedicineSearch | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<MedicineDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Search as the patient types (after a short pause)
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResult(null);
      setError("");
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .searchMedicines(q)
        .then((r) => !cancelled && (setResult(r), setError("")))
        .catch((err) => !cancelled && setError(errorMessage(err)))
        .finally(() => !cancelled && setLoading(false));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const open = async (m: Medicine) => {
    setDetailLoading(true);
    setDetail({ medicine: m, alternatives: [], note: "", source: result!.source });
    try {
      setDetail(await api.medicine(m.id));
    } catch (err) {
      setError(errorMessage(err));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="whole-container pb-28!">
      <h1 className="text-xl font-semibold">Pharmacy</h1>
      <p className="text-sm text-muted-foreground">Compare medicine prices and find cheaper brands with the same ingredients</p>

      <label className="mt-4 flex items-center gap-2 h-12 px-4 rounded-xl bg-muted text-muted-foreground focus-within:ring-2 focus-within:ring-brand">
        <Search size={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Medicine or ingredient, e.g. Dolo"
          className="flex-1 bg-transparent outline-none border-0! shadow-none! text-foreground placeholder:text-muted-foreground text-[15px] [&::-webkit-search-cancel-button]:appearance-none"
        />
        {loading && <Spinner className="size-4 text-brand" />}
        {query && !loading && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="cursor-pointer">
            <X size={18} />
          </button>
        )}
      </label>

      {!result && !error && (
        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => setQuery(s)} className="px-3 h-8 rounded-full bg-brand-soft text-brand text-sm cursor-pointer">
              {s}
            </button>
          ))}
        </div>
      )}

      {error && <p className="form-error mt-4">{error}</p>}

      {result && (
        <div className="mt-4 flex flex-col gap-2">
          {result.medicines.length === 0 ? (
            <p className="text-sm text-muted-foreground">No medicines match "{result.query}".</p>
          ) : (
            result.medicines.map((m) => <MedicineRow key={m.id} m={m} onOpen={() => open(m)} />)
          )}
          <p className="text-[11px] text-muted-foreground text-center mt-3">
            Prices are MRP from the{" "}
            <a href={result.source.url} target="_blank" rel="noreferrer" className="underline">{result.source.name}</a> and may have
            changed. Buy medicines only with a valid prescription.
          </p>
        </div>
      )}

      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl max-h-[85dvh] overflow-y-auto">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.medicine.name}</DialogTitle>
                <DialogDescription>
                  {rupees(detail.medicine.priceInr)}
                  {detail.medicine.packSize && ` · ${detail.medicine.packSize}`}
                </DialogDescription>
              </DialogHeader>
              {detail.medicine.composition && <p className="text-sm"><b>Contains:</b> {detail.medicine.composition}</p>}
              {detail.medicine.manufacturer && <p className="text-sm text-muted-foreground">{detail.medicine.manufacturer}</p>}

              <p className="font-semibold text-sm mt-2 flex items-center gap-2">
                <TrendingDown size={16} className="text-emerald-600" /> Same ingredients, other brands
              </p>
              {detailLoading ? (
                <Spinner className="size-6 text-brand" />
              ) : detail.alternatives.length === 0 ? (
                <p className="text-sm text-muted-foreground">No other brands found.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {detail.alternatives.map((alt) => (
                    <MedicineRow
                      key={alt.id}
                      m={alt}
                      cheaperBy={
                        detail.medicine.priceInr !== null && alt.priceInr !== null ? detail.medicine.priceInr - alt.priceInr : undefined
                      }
                    />
                  ))}
                </div>
              )}
              {detail.note && <p className="text-xs text-muted-foreground">{detail.note}</p>}
            </>
          )}
        </DialogContent>
      </Dialog>

      <BottomNav />
    </div>
  );
};

export default Pharmacy;
