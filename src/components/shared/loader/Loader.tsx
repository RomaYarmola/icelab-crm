import { cn } from "@/utils/cn";
import CrystalLoaderIcon from "../icons/CrystalLoaderIcon";

interface LoaderProps {
  className?: string;
  /** Підпис для екранних читалок. */
  label?: string;
}

/**
 * Екран завантаження: кристал із логотипа по центру області. Використовується в loading.tsx розділів і у вікнах
 * (`RouteModal`). З'являється плавно, щоб на швидких переходах не блимати (D382).
 */
export default function Loader({ className = "", label = "Завантаження" }: LoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex min-h-[50dvh] w-full animate-fade-in items-center justify-center text-blue",
        className,
      )}
    >
      <CrystalLoaderIcon />
      <span className="sr-only">{label}</span>
    </div>
  );
}
