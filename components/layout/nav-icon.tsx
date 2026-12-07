import { Compass, LayoutDashboard, Map, PlusCircle, UserCircle } from "lucide-react";
import type { NavDestination } from "@/lib/constants/navigation";

export function NavIcon({ icon, className }: { icon: NavDestination["icon"]; className?: string }) {
  switch (icon) {
    case "dashboard":
      return <LayoutDashboard className={className} aria-hidden="true" />;
    case "trips":
      return <Map className={className} aria-hidden="true" />;
    case "new-trip":
      return <PlusCircle className={className} aria-hidden="true" />;
    case "profile":
      return <UserCircle className={className} aria-hidden="true" />;
    default:
      return <Compass className={className} aria-hidden="true" />;
  }
}
