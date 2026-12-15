import logoUrl from "@/assets/knowly-logo.png";
import { cn } from "@/lib/utils";

type LogoProps = {
  className?: string;
  alt?: string;
};

/**
 * The universal Knowly brand mark (shared with the desktop app icons).
 * Bound Edition surfaces sit it in a quiet tinted `icon-tile`; the mark
 * itself is unchanged Paper & Ink artwork.
 */
export function Logo({ className, alt = "Knowly" }: LogoProps) {
  return (
    <img
      src={logoUrl}
      alt={alt}
      width={128}
      height={128}
      draggable={false}
      className={cn("size-9 shrink-0 select-none rounded-xl object-contain", className)}
    />
  );
}
