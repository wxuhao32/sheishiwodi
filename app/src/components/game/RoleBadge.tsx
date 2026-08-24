import { cn } from "@/lib/utils";
import type { Role } from "@/lib/game/types";

export function RoleBadge({
  role,
  size = "md",
}: {
  role: Role;
  size?: "sm" | "md";
}) {
  const undercover = role === "undercover";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full font-medium tracking-wide",
        size === "sm" ? "px-2 py-0.5 text-micro" : "px-2.5 py-1 text-xs",
        undercover
          ? "bg-undercover/10 text-undercover"
          : "bg-civilian/10 text-civilian",
      )}
    >
      {undercover ? "卧底" : "平民"}
    </span>
  );
}
