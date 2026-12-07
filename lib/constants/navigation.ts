export interface NavDestination {
  id: string;
  label: string;
  href: string;
  icon: "dashboard" | "trips" | "new-trip" | "profile" | "home";
  badge?: string;
}

export const WORKSPACE_NAV_ITEMS: ReadonlyArray<NavDestination> = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/dashboard",
    icon: "dashboard",
  },
  {
    id: "trips",
    label: "Trips",
    href: "/trips",
    icon: "trips",
  },
  {
    id: "new-trip",
    label: "Plan a Trip",
    href: "/trips/new",
    icon: "new-trip",
  },
  {
    id: "profile",
    label: "Profile & Settings",
    href: "/profile",
    icon: "profile",
  },
];

export const TRIP_MODULES_ROADMAP: ReadonlyArray<{
  label: string;
  stage: string;
  status: "ready" | "upcoming";
}> = [
  { label: "Multi-Stop Route Planner & Maps", stage: "Core", status: "ready" },
  { label: "Group Expense Splitting", stage: "Core", status: "ready" },
  { label: "Member Window Eligibility", stage: "Core", status: "ready" },
  { label: "Net Balances & Repayments", stage: "Core", status: "ready" },
  { label: "Settlement Confirmations", stage: "Core", status: "ready" },
  { label: "Spend Analytics & CSV Export", stage: "Core", status: "ready" },
];
