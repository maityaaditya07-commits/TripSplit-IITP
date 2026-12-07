export interface GeocodingCandidate {
  displayName: string;
  latitude: number;
  longitude: number;
  provider: string;
  attribution: string;
}

export interface GeocodingLookupResult {
  ok: boolean;
  candidates: GeocodingCandidate[];
  error?: string;
  cached?: boolean;
}

export interface GeocodingProvider {
  readonly name: string;
  readonly attribution: string;
  readonly isProductionSuitable: boolean;
  searchPlace(query: string): Promise<GeocodingLookupResult>;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;
const MIN_NOMINATIM_INTERVAL_MS = 1100;

/**
 * OpenStreetMap Nominatim adapter hardened for hackathon / low-volume lookup:
 * - Descriptive User-Agent per OSM Nominatim Usage Policy.
 * - Bounded 5-minute TTL cache (max 100 queries) to minimize repeat requests.
 * - Client-side per-process >= 1.1s throttle enforcing Nominatim's 1 req/sec ceiling.
 * - Mandatory OSM attribution & graceful degradation to manual coordinate entry on 429/network failures.
 *
 * Production note (`ISSUE-004`):
 * Public Nominatim is NOT suitable for unrestricted high-traffic production SaaS workloads.
 * Swap in a SLA-backed geocoding provider (e.g., Mapbox, Geoapify, Google Places, or self-hosted Nominatim)
 * via this `GeocodingProvider` interface before general production launch.
 */
export class NominatimGeocodingProvider implements GeocodingProvider {
  public readonly name = "OpenStreetMap Nominatim";
  public readonly attribution = "© OpenStreetMap contributors";
  public readonly isProductionSuitable = false;

  private readonly cache = new Map<
    string,
    { expiresAt: number; candidates: GeocodingCandidate[] }
  >();
  private lastRequestAtMs = 0;

  async searchPlace(query: string): Promise<GeocodingLookupResult> {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return { ok: false, candidates: [], error: "Enter at least 2 characters to search." };
    }

    const normalizedKey = trimmed.toLowerCase().replace(/\s+/g, " ");
    const now = Date.now();
    const cached = this.cache.get(normalizedKey);
    if (cached && cached.expiresAt > now) {
      return { ok: true, candidates: cached.candidates, cached: true };
    }
    if (cached) {
      this.cache.delete(normalizedKey);
    }

    if (this.lastRequestAtMs > 0 && now - this.lastRequestAtMs < MIN_NOMINATIM_INTERVAL_MS) {
      return {
        ok: false,
        candidates: [],
        error:
          "Place lookup rate limit active (max 1 search/sec on public OSM Nominatim). Wait a moment or enter coordinates manually.",
      };
    }

    this.lastRequestAtMs = now;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", trimmed);
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("limit", "5");

      const response = await fetch(url.toString(), {
        method: "GET",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          "User-Agent": "TripSplit/0.9 (collaborative-travel-planner; nominatim-lookup)",
        },
        cache: "no-store",
      });

      if (response.status === 429) {
        return {
          ok: false,
          candidates: [],
          error: "Place lookup rate limit reached. Enter coordinates manually or retry shortly.",
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          candidates: [],
          error: "Place lookup service is temporarily unavailable. Enter coordinates manually.",
        };
      }

      const raw = (await response.json()) as Array<{
        display_name?: string;
        lat?: string;
        lon?: string;
      }>;

      const candidates: GeocodingCandidate[] = [];
      for (const item of raw) {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        if (
          item.display_name &&
          Number.isFinite(lat) &&
          Number.isFinite(lon) &&
          lat >= -90 &&
          lat <= 90 &&
          lon >= -180 &&
          lon <= 180
        ) {
          candidates.push({
            displayName: item.display_name,
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lon.toFixed(6)),
            provider: this.name,
            attribution: this.attribution,
          });
        }
      }

      if (this.cache.size >= CACHE_MAX_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) this.cache.delete(oldestKey);
      }
      this.cache.set(normalizedKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        candidates,
      });

      return { ok: true, candidates, cached: false };
    } catch {
      return {
        ok: false,
        candidates: [],
        error: "Unable to reach place lookup service. You can still enter coordinates manually.",
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const defaultGeocodingProvider: GeocodingProvider = new NominatimGeocodingProvider();
