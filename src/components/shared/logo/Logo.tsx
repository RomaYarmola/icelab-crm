import Image from "next/image";
import { cn } from "@/utils/cn";

type LogoVariant = "full" | "mark" | "white" | "white-mark";

interface LogoProps {
  /**
   * `full`: кристал і напис ICELAB, `mark`: лише кристал. `white` і `white-mark`: ті самі білі, для
   * темного тла (бічна панель, екран входу).
   */
  variant?: LogoVariant;
  className?: string;
  priority?: boolean;
}

const files: Record<LogoVariant, { src: string; width: number; height: number; size: string }> = {
  full: { src: "/images/logo/logo.svg", width: 62, height: 55, size: "w-13.5" },
  mark: { src: "/images/logo/mark.svg", width: 48, height: 48, size: "w-7.5" },
  white: { src: "/images/logo/white-logo.svg", width: 62, height: 55, size: "w-13.5" },
  "white-mark": { src: "/images/logo/white-mark.svg", width: 48, height: 48, size: "w-7.5" },
};

/** Логотип IceLab (файли з сайту компанії, public/images/logo). */
export default function Logo({ variant = "full", className = "", priority = false }: LogoProps) {
  const { src, width, height, size } = files[variant];

  return (
    <Image
      src={src}
      alt="IceLab"
      width={width}
      height={height}
      priority={priority}
      // SVG віддаємо як є: оптимізатор зображень для векторних файлів не потрібен.
      unoptimized
      className={cn("block h-auto", size, className)}
    />
  );
}
