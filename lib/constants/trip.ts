import type { CurrencyCode, ExpenseCategory, TransportMode } from "@/types";

export const SUPPORTED_CURRENCIES: ReadonlyArray<{
  code: CurrencyCode;
  label: string;
  symbol: string;
}> = [
  { code: "INR", label: "Indian Rupee", symbol: "₹" },
  { code: "USD", label: "US Dollar", symbol: "$" },
  { code: "EUR", label: "Euro", symbol: "€" },
  { code: "GBP", label: "British Pound", symbol: "£" },
  { code: "AED", label: "UAE Dirham", symbol: "د.إ" },
  { code: "SGD", label: "Singapore Dollar", symbol: "S$" },
  { code: "THB", label: "Thai Baht", symbol: "฿" },
  { code: "JPY", label: "Japanese Yen", symbol: "¥" },
];

export const TRANSPORT_MODES: ReadonlyArray<{
  value: TransportMode;
  label: string;
}> = [
  { value: "car", label: "Car" },
  { value: "taxi", label: "Taxi / Cab" },
  { value: "train", label: "Train" },
  { value: "bus", label: "Bus" },
  { value: "flight", label: "Flight" },
  { value: "bike", label: "Bike / Two-Wheeler" },
  { value: "walking", label: "Walking" },
  { value: "ferry", label: "Ferry" },
  { value: "other", label: "Other" },
];

export const EXPENSE_CATEGORIES: ReadonlyArray<{
  value: ExpenseCategory;
  label: string;
}> = [
  { value: "accommodation", label: "Accommodation" },
  { value: "transport", label: "Transport" },
  { value: "food", label: "Food" },
  { value: "activities", label: "Activities" },
  { value: "shopping", label: "Shopping" },
  { value: "fuel", label: "Fuel" },
  { value: "miscellaneous", label: "Miscellaneous" },
];
