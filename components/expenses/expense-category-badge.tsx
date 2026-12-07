import { BedDouble, Car, Fuel, ShoppingBag, Tag, Ticket, Utensils } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ExpenseCategory } from "@/types";

const CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; variant: "default" | "violet" | "success" | "secondary" | "outline" }
> = {
  accommodation: { label: "Accommodation", variant: "violet" },
  stay: { label: "Accommodation", variant: "violet" },
  transport: { label: "Transport", variant: "default" },
  food: { label: "Food", variant: "success" },
  activities: { label: "Activities", variant: "violet" },
  shopping: { label: "Shopping", variant: "outline" },
  fuel: { label: "Fuel", variant: "default" },
  miscellaneous: { label: "Miscellaneous", variant: "secondary" },
  other: { label: "Miscellaneous", variant: "secondary" },
};

export function ExpenseCategoryBadge({ category }: { category: string }) {
  const meta = CATEGORY_META[category as ExpenseCategory] ?? CATEGORY_META.miscellaneous;

  let Icon = Tag;
  switch (category) {
    case "accommodation":
    case "stay":
      Icon = BedDouble;
      break;
    case "transport":
      Icon = Car;
      break;
    case "food":
      Icon = Utensils;
      break;
    case "activities":
      Icon = Ticket;
      break;
    case "shopping":
      Icon = ShoppingBag;
      break;
    case "fuel":
      Icon = Fuel;
      break;
    default:
      Icon = Tag;
  }

  return (
    <Badge variant={meta.variant} className="gap-1">
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </Badge>
  );
}
