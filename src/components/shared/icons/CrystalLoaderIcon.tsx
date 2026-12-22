import { cn } from "@/utils/cn";

interface CrystalLoaderIconProps {
  className?: string;
}

/**
 * Кристал із логотипа, грані якого спалахують по черзі (D382): екран завантаження розділу чи вікна.
 * Порядок граней за колом, рух задає `animate-crystal` у globals.css. Колір береться з тексту
 * батьківського елемента. У кнопках лишається дрібне кільце `LoaderIcon`.
 */
export default function CrystalLoaderIcon({ className }: CrystalLoaderIconProps) {
  return (
    <svg
      viewBox="7.24 -5.56 48 48"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("animate-crystal size-16", className)}
      aria-hidden="true"
    >
      <path d="M34.7022 0.114525C34.928 -0.0861138 35.283 -0.0138834 35.4124 0.259008L38.202 6.14581L32.6061 16.0182L25.199 8.56005L34.7022 0.114525Z" />
      <path d="M52.2554 35.8029L33.4736 16.8917L38.8224 7.45533L52.2554 35.8029Z" />
      <path d="M50.3667 35.584L27.3802 27.6419L32.8666 17.9627L50.3667 35.584Z" />
      <path d="M50.1391 36.7597H22.2118L26.7857 28.6908L50.1391 36.7597Z" />
      <path d="M25.6462 28.2968L21.1581 36.2147L10.2334 22.9716L25.6462 28.2968Z" />
      <path d="M31.999 17.0893L26.2404 27.248L10.3493 21.7575L24.3115 9.34868L31.999 17.0893Z" />
    </svg>
  );
}
