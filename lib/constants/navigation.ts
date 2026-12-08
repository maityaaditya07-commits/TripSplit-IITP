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
