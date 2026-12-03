import Link from "next/link";
import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";

/**
 * FITO logo lockup. The raster artwork is used as a mask over theme colours,
 * so the mark takes the accent and the wordmark the text colour in both the
 * light and dark themes.
 */
function Masked({ src, width, height, className, label }: { src: string; width: number; height: number; className: string; label?: string }) {
  const style: CSSProperties = { width, height, maskImage: `url(${src})`, WebkitMaskImage: `url(${src})`, maskSize: "contain", WebkitMaskSize: "contain", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat" };
  return <span className={cn("inline-block shrink-0", className)} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export function Logo({ href = "/", size = "md", className }: { href?: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const h = size === "sm" ? 22 : size === "lg" ? 34 : 26;
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5", className)} aria-label="FITO home">
      <Masked src="/brand/fito-mark-green.png" width={Math.round(h * 1.49)} height={h} className="bg-lime" />
      <Masked src="/brand/fito-wordmark-dark.png" width={Math.round(h * 0.82 * 3.96)} height={Math.round(h * 0.82)} className="bg-ink" label="FITO" />
    </Link>
  );
}

export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return <Masked src="/brand/fito-mark-green.png" width={Math.round(size * 1.49)} height={size} className={cn("bg-lime", className)} label="FITO" />;
}
