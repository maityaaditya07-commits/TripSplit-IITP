export type CurrencyCode = "INR" | "USD" | "EUR" | "GBP" | "JPY" | "AED" | "SGD" | "THB";

export type TripStatus = "upcoming" | "active" | "completed" | "archived";

export type MemberRole = "admin" | "member";

export type TransportMode =
  "car" | "taxi" | "bus" | "train" | "flight" | "bike" | "walking" | "ferry" | "other";

export type ExpenseCategory =
  | "accommodation"
  | "transport"
  | "food"
  | "activities"
  | "shopping"
  | "fuel"
  | "miscellaneous"
  | "stay"
  | "other";

export type SplitType = "equal" | "exact";

export type SettlementStatus = "recorded" | "confirmed" | "disputed" | "cancelled";

export interface NotificationPreview {
  id: string;
  title: string;
  description: string;
  timestampLabel: string;
  unread: boolean;
}
