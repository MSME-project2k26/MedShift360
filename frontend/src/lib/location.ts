import { createContext, useContext, useEffect } from "react";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/hooks/queries";
import type { LatLng } from "@/types/api";

export type LocationSource = "device" | "home";

export type LocationState =
  | { status: "idle" }
  | { status: "locating" }
  | { status: "ready"; coords: LatLng; source: LocationSource }
  | { status: "error"; message: string };

/** What pages see: "idle" is reported as "locating" because the lookup starts on first use. */
export type PublicLocationState = Exclude<LocationState, { status: "idle" }>;

const CACHE_KEY = "ms360.lastLocation";
// Reuse a fix for a few minutes so a reload does not wait for GPS again
const FRESH_MS = 5 * 60 * 1000;

interface CachedLocation {
  coords: LatLng;
  source: LocationSource;
  at: number;
}

export function readCachedLocation(): LocationState | null {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null") as CachedLocation | null;
    if (!cached || Date.now() - cached.at >= FRESH_MS) return null;
    return { status: "ready", coords: cached.coords, source: cached.source };
  } catch {
    return null;
  }
}

function writeCache(coords: LatLng, source: LocationSource) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ coords, source, at: Date.now() }));
  } catch {
    // Storage unavailable (private mode); the location is simply not reused
  }
}

function devicePosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

/** The saved home location from the profile. Uses the shared profile cache, so no extra request. */
async function homeLocation(): Promise<LatLng | null> {
  try {
    const { profile } = await queryClient.fetchQuery({ queryKey: queryKeys.profile, queryFn: api.getProfile });
    if (profile.homeLatitude === null || profile.homeLongitude === null) return null;
    return { lat: Number(profile.homeLatitude), lng: Number(profile.homeLongitude) };
  } catch {
    return null;
  }
}

/** The phone's GPS first, then the home location saved in the profile. */
export async function resolveLocation(): Promise<LocationState> {
  try {
    const coords = await devicePosition();
    writeCache(coords, "device");
    return { status: "ready", coords, source: "device" };
  } catch {
    // Permission denied, no GPS, or not a secure (https) page; fall back to home
  }
  const home = await homeLocation();
  if (home) {
    writeCache(home, "home");
    return { status: "ready", coords: home, source: "home" };
  }
  return { status: "error", message: "Turn on location access for this site to find hospitals near you, then try again." };
}

export interface LocationContextValue {
  state: LocationState;
  locate: () => Promise<void>;
}

export const LocationContext = createContext<LocationContextValue | null>(null);

/**
 * The patient's current location, shared by every page. The lookup starts the first time a page
 * asks for it; `retry` asks again (for example after the patient turns location on).
 */
export function useCurrentLocation() {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error("useCurrentLocation must be used inside <LocationProvider>");
  const { state, locate } = ctx;

  useEffect(() => {
    if (state.status === "idle") void locate();
  }, [state.status, locate]);

  const location: PublicLocationState = state.status === "idle" ? { status: "locating" } : state;
  const coords = location.status === "ready" ? location.coords : null;
  return { location, coords, located: location.status !== "locating", retry: locate };
}
