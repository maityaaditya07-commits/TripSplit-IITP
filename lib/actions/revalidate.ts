import { revalidatePath } from "next/cache";

/**
 * Revalidates all interdependent trip workspace routes after mutations
 * that affect expenses, splits, balances, settlements, or analytics.
 */
export function revalidateTripWorkspace(tripId: string): void {
  revalidatePath(`/trips/${tripId}/expenses`);
  revalidatePath(`/trips/${tripId}/balances`);
  revalidatePath(`/trips/${tripId}/settlements`);
  revalidatePath(`/trips/${tripId}/analytics`);
  revalidatePath(`/trips/${tripId}/overview`);
}
