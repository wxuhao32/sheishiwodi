import type { AvatarId } from "@/lib/game/types";
import { cn } from "@/lib/utils";

const TONES: Record<AvatarId, { bg: string; ink: string }> = {
  ning: { bg: "#e8d5c4", ink: "#6b3f2a" },
  lin: { bg: "#d5e3de", ink: "#1f4e46" },
  man: { bg: "#efe3c9", ink: "#7a5a28" },
  bei: { bg: "#d9dde3", ink: "#3a4450" },
};

function Face({ id, ink }: { id: AvatarId; ink: string }) {
  if (id === "ning") {
    return (
      <>
        <path d="M18 10c6 0 11 5 11 12v6H7v-6c0-7 5-12 11-12Z" fill={ink} opacity="0.9" />
        <circle cx="18" cy="24" r="9" fill="#f3e6db" />
        <circle cx="15" cy="23.5" r="1.1" fill={ink} />
        <circle cx="21" cy="23.5" r="1.1" fill={ink} />
        <path d="M16.2 27.2c1.2.9 2.4.9 3.6 0" stroke={ink} strokeWidth="1.1" fill="none" strokeLinecap="round" />
      </>
    );
  }
  if (id === "lin") {
    return (
      <>
        <path d="M8 16c2-8 8-11 10-11s8 3 10 11c.4 2-2 3-4 2-2 6-10 6-12 0-2 1-4.4 0-4-2Z" fill={ink} />
        <circle cx="18" cy="24" r="9" fill="#efe7dc" />
        <path d="M9 18c3-4 6-5 9-5s6 1 9 5" fill={ink} />
        <circle cx="15" cy="24" r="1.1" fill={ink} />
        <circle cx="21" cy="24" r="1.1" fill={ink} />
        <path d="M16.4 27.4c1.1.7 2.1.7 3.2 0" stroke={ink} strokeWidth="1.1" fill="none" strokeLinecap="round" />
      </>
    );
  }
  if (id === "man") {
    return (
      <>
        <circle cx="18" cy="9.5" r="3.2" fill={ink} />
        <path d="M12 14c2-4 12-4 14 0 1 2-1 3-3 3H15c-2 0-4-1-3-3Z" fill={ink} />
        <circle cx="18" cy="24" r="9" fill="#f6ead6" />
        <path d="M10 18c2.4-3 5-4 8-4s5.6 1 8 4" fill={ink} />
        <circle cx="15.2" cy="23.6" r="1.1" fill={ink} />
        <circle cx="20.8" cy="23.6" r="1.1" fill={ink} />
        <path d="M16.5 27.2c.9.8 2.1.8 3 0" stroke={ink} strokeWidth="1.1" fill="none" strokeLinecap="round" />
      </>
    );
  }
  return (
    <>
      <path d="M9 12 18 7l9 5v6H9v-6Z" fill={ink} />
      <circle cx="18" cy="24" r="9" fill="#ece7e1" />
      <path d="M9 16h18v4H9z" fill={ink} />
      <rect x="14" y="22.6" width="2" height="2" rx="0.4" fill={ink} />
      <rect x="20" y="22.6" width="2" height="2" rx="0.4" fill={ink} />
      <path d="M16 27h4" stroke={ink} strokeWidth="1.2" strokeLinecap="round" />
    </>
  );
}

export function Avatar({
  id,
  className,
  size = 56,
}: {
  id: AvatarId;
  className?: string;
  size?: number;
}) {
  const tone = TONES[id];
  return (
    <svg
      viewBox="0 0 36 36"
      width={size}
      height={size}
      className={cn("shrink-0 overflow-hidden rounded-full", className)}
      aria-hidden
    >
      <rect width="36" height="36" rx="18" fill={tone.bg} />
      <g transform="translate(0,1)">
        <Face id={id} ink={tone.ink} />
      </g>
    </svg>
  );
}
