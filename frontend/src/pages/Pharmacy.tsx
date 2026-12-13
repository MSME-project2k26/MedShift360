import { useDeferredValue, useMemo, useReducer, useState } from "react";
import { Minus, Pill, Plus, Search, ShoppingBag, X } from "lucide-react";
import { Page, PageHeader, SectionHeader } from "@/components/page";
import { formatRupees } from "@/lib/format";
import { cn } from "@/lib/utils";
import catalog from "@/data/medicines.json";

// Sample catalogue until a pharmacy API exists

interface Medicine {
  id: number;
  name: string;
  description: string;
  price: number;
  image: string;
  category: string;
}

const medicines: Medicine[] = catalog.medicines;
const ALL = "All";
const categories = [ALL, ...catalog.categories];

type Cart = Record<number, number>;
type CartAction = { type: "add" | "remove"; id: number };

function cartReducer(cart: Cart, { type, id }: CartAction): Cart {
  const qty = (cart[id] ?? 0) + (type === "add" ? 1 : -1);
  if (qty > 0) return { ...cart, [id]: qty };
  const rest = { ...cart };
  delete rest[id];
  return rest;
}

/** Product image; falls back to an icon when the remote image fails to load */
function ProductImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="w-full h-24 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
        <Pill size={28} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="w-full h-24 object-contain rounded-xl bg-[#fff]"
    />
  );
}

function Stepper({ qty, onAdd, onRemove, name }: { qty: number; onAdd: () => void; onRemove: () => void; name: string }) {
  const btn = "w-8 h-8 rounded-full flex items-center justify-center cursor-pointer";
  if (qty === 0) {
    return (
      <button type="button" onClick={onAdd} aria-label={`Add ${name}`} className={cn(btn, "bg-brand text-white")}>
        <Plus size={16} />
      </button>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" onClick={onRemove} aria-label={`Remove one ${name}`} className={cn(btn, "bg-brand-soft text-brand")}>
        <Minus size={16} />
      </button>
      <span className="w-4 text-center text-sm font-semibold tabular-nums">{qty}</span>
      <button type="button" onClick={onAdd} aria-label={`Add one more ${name}`} className={cn(btn, "bg-brand text-white")}>
        <Plus size={16} />
      </button>
    </div>
  );
}

const Pharmacy = () => {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL);
  const [cart, dispatch] = useReducer(cartReducer, {});

  const q = useDeferredValue(query.trim().toLowerCase());
  const visible = useMemo(
    () =>
      medicines.filter(
        (m) => (category === ALL || m.category === category) && (!q || `${m.name} ${m.description}`.toLowerCase().includes(q)),
      ),
    [category, q],
  );
  const { count, total } = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const m of medicines) {
      const qty = cart[m.id] ?? 0;
      count += qty;
      total += qty * m.price;
    }
    return { count, total };
  }, [cart]);

  return (
    <Page className={count ? "pb-44!" : undefined}>
      <PageHeader title="Pharmacy" subtitle="Medicines and health products" />

      {/* Search */}
      <label className="flex items-center gap-2 h-12 px-4 rounded-xl bg-muted text-muted-foreground focus-within:ring-2 focus-within:ring-brand">
        <Search size={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search medicines"
          className="flex-1 bg-transparent outline-none border-0! shadow-none! text-foreground placeholder:text-muted-foreground text-[15px] [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="cursor-pointer">
            <X size={18} />
          </button>
        )}
      </label>

      {/* Promo */}
      {!q && (
        <div className="mt-5 relative overflow-hidden rounded-2xl p-5 text-white bg-linear-to-br from-brand to-brand-strong flex items-center gap-3">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-white/10" />
          <div className="relative flex-1">
            <p className="text-2xl font-semibold">{catalog.promo.title}</p>
            <p className="text-sm text-white/80">{catalog.promo.subtitle}</p>
          </div>
          <img src={catalog.promo.image} alt="" loading="lazy" className="relative w-24 h-24 object-contain" />
        </div>
      )}

      {/* Categories */}
      <div role="tablist" aria-label="Category" className="mt-5 flex gap-2 overflow-x-auto -mx-4 px-4">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={category === c}
            onClick={() => setCategory(c)}
            className={cn(
              "shrink-0 px-4 h-9 rounded-full text-sm font-medium cursor-pointer transition-colors",
              category === c ? "bg-brand text-white" : "bg-muted text-muted-foreground",
            )}
          >
            {c}
          </button>
        ))}
      </div>

      <SectionHeader title={q || category !== ALL ? `Results (${visible.length})` : "Popular medicines"} />
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{q ? `No medicines match "${query}".` : "No medicines in this category."}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {visible.map((m) => (
            <div key={m.id} className="rounded-2xl bg-card border border-border p-3 flex flex-col">
              <ProductImage src={m.image} alt={m.name} />
              <p className="font-semibold text-sm mt-2 leading-tight line-clamp-2">{m.name}</p>
              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{m.description}</p>
              <div className="flex justify-between items-center mt-auto pt-2">
                <p className="font-semibold">{formatRupees(m.price)}</p>
                <Stepper
                  name={m.name}
                  qty={cart[m.id] ?? 0}
                  onAdd={() => dispatch({ type: "add", id: m.id })}
                  onRemove={() => dispatch({ type: "remove", id: m.id })}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Basket summary, above the bottom navigation */}
      {count > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10">
          <div className="max-w-[480px] mx-auto px-4">
            <div className="rounded-2xl bg-foreground text-background p-3 pl-4 flex items-center gap-3 shadow-lg">
              <ShoppingBag size={20} />
              <p className="flex-1 text-sm">
                <span className="font-semibold">{count} item{count > 1 ? "s" : ""}</span> · {formatRupees(total)}
              </p>
              <span className="text-xs opacity-70">Online ordering coming soon</span>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
};

export default Pharmacy;
