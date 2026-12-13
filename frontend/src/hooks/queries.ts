import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { NearbyHospitalsInput } from "@/lib/api";
import type { LatLng, NearbyHospitals, PatientProfile } from "@/types/api";

// Live map data changes slowly and the backend caches it per area, so reuse it for a while
const PLACES_STALE_MS = 5 * 60_000;

/** Every cache key in one place, so invalidation never misses a spelling. */
export const queryKeys = {
  profile: ["profile"] as const,
  medicalSummary: ["medical-summary"] as const,
  nearbyHospitals: (input: NearbyHospitalsInput) => ["hospitals", "nearby", input] as const,
  hospital: (id: string, from: LatLng | null) => ["hospitals", "detail", id, from?.lat ?? null, from?.lng ?? null] as const,
  suggestedDoctors: (from: LatLng | null, radiusKm?: number) =>
    ["suggested-doctors", from?.lat ?? null, from?.lng ?? null, radiusKm ?? null] as const,
};

export function useProfile() {
  return useQuery({ queryKey: queryKeys.profile, queryFn: api.getProfile });
}

export function useMedicalSummary() {
  return useQuery({ queryKey: queryKeys.medicalSummary, queryFn: api.medicalSummary });
}

/** Pass `null` until the location is known. Keeps the previous list on screen while filters change. */
export function useNearbyHospitals(input: NearbyHospitalsInput | null) {
  return useQuery({
    queryKey: queryKeys.nearbyHospitals(input ?? { lat: 0, lng: 0 }),
    queryFn: () => api.nearbyHospitals(input!),
    enabled: input !== null,
    staleTime: PLACES_STALE_MS,
    placeholderData: keepPreviousData,
  });
}

/** A hospital already loaded in a nearby list, so its detail page can show at once. */
function hospitalFromNearbyCache(queryClient: QueryClient, id: string) {
  for (const [key, data] of queryClient.getQueriesData<NearbyHospitals>({ queryKey: ["hospitals", "nearby"] })) {
    const hospital = data?.hospitals.find((h) => h.id === id);
    if (hospital) {
      return { data: { hospital, source: data!.source }, updatedAt: queryClient.getQueryState(key)?.dataUpdatedAt };
    }
  }
  return null;
}

/** `enabled` lets the page wait for the location fix, so the distance can be included. */
export function useHospital(id: string, from: LatLng | null, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.hospital(id, from),
    queryFn: () => api.hospital(id, from),
    enabled: enabled && Boolean(id),
    staleTime: PLACES_STALE_MS,
    initialData: () => hospitalFromNearbyCache(queryClient, id)?.data,
    initialDataUpdatedAt: () => hospitalFromNearbyCache(queryClient, id)?.updatedAt,
  });
}

/** Without a location the backend uses the home location saved in the profile. */
export function useSuggestedDoctors(from: LatLng | null, radiusKm: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.suggestedDoctors(from, radiusKm),
    queryFn: () => api.suggestedDoctors(from, radiusKm),
    enabled,
    staleTime: PLACES_STALE_MS,
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<PatientProfile> & { fullName?: string }) => api.updateProfile(patch),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKeys.profile, result);
      // The medical card and doctor suggestions are built from profile fields
      void queryClient.invalidateQueries({ queryKey: queryKeys.medicalSummary });
      void queryClient.invalidateQueries({ queryKey: ["suggested-doctors"] });
    },
  });
}
