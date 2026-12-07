import type { TransportMode } from "@/types";

export interface RouteLegRequest {
  from: { latitude: number; longitude: number };
  to: { latitude: number; longitude: number };
  mode: TransportMode;
}

export interface RouteLegEstimate {
  available: boolean;
  isRealRoadRoute: boolean;
  distanceMeters: number | null;
  durationMinutes: number | null;
  geometryCoordinates: Array<[number, number]> | null;
  providerNotice: string;
}

export interface RoutingProvider {
  readonly name: string;
  readonly isProductionRoadRouting: boolean;
  readonly requiredConfiguration?: string;
  computeLegRoute(request: RouteLegRequest): Promise<RouteLegEstimate>;
}

/**
 * Default schematic provider (`ISSUE-005`, intentionally deferred):
 * Never fabricates road distances, travel durations, or road-following geometry.
 * Isolates routing behind `RoutingProvider` so a server-side routing backend (e.g. OpenRouteService
 * with `OPENROUTESERVICE_API_KEY` or a hosted OSRM instance) can be integrated cleanly later.
 */
export class SchematicRoutingProvider implements RoutingProvider {
  public readonly name = "Schematic Connector";
  public readonly isProductionRoadRouting = false;
  public readonly requiredConfiguration =
    "Server-side routing provider (e.g. OPENROUTESERVICE_API_KEY or self-hosted OSRM URL) not configured.";

  async computeLegRoute(request: RouteLegRequest): Promise<RouteLegEstimate> {
    return {
      available: false,
      isRealRoadRoute: false,
      distanceMeters: null,
      durationMinutes: null,
      geometryCoordinates: [
        [request.from.latitude, request.from.longitude],
        [request.to.latitude, request.to.longitude],
      ],
      providerNotice:
        "Visual schematic connection between stops. No road routing provider configured.",
    };
  }
}

export const defaultRoutingProvider: RoutingProvider = new SchematicRoutingProvider();
