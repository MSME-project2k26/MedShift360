import { useCallback, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { LocationContext, readCachedLocation, resolveLocation } from "@/lib/location";
import type { LocationState } from "@/lib/location";

/** Holds one location for the whole app, so pages do not each ask for GPS. */
export function LocationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LocationState>(() => readCachedLocation() ?? { status: "idle" });
  const pending = useRef<Promise<void> | null>(null);

  const locate = useCallback(() => {
    // Several pages may ask at once; run a single lookup
    if (!pending.current) {
      setState({ status: "locating" });
      pending.current = resolveLocation()
        .then(setState)
        .finally(() => {
          pending.current = null;
        });
    }
    return pending.current;
  }, []);

  const value = useMemo(() => ({ state, locate }), [state, locate]);
  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}
