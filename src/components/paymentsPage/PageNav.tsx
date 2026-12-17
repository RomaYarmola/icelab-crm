import Link from "next/link";
import Text from "../shared/texts/Text";

interface PageNavProps {
  /** Підпис для читалок екрана: «Сторінки виписки». */
  label: string;
  page: number;
  pages: number;
  /** Адреса сторінки з тими самими вкладкою й фільтрами. */
  hrefOf: (page: number) => string;
}

/**
 * Перехід між сторінками списку платежів (D341): «← Новіші», «Сторінка N з M», «Старіші →». Спільний
 * для «Виписки» й «Нерозпізнаних». Однієї сторінки не показує.
 */
export default function PageNav({ label, page, pages, hrefOf }: PageNavProps) {
  if (pages <= 1) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3">
      {page > 1 ? (
        <Link href={hrefOf(page - 1)} className="text-body font-semibold text-navy">
          ← Новіші
        </Link>
      ) : (
        <span />
      )}
      <Text variant="muted">
        Сторінка {page} з {pages}
      </Text>
      {page < pages ? (
        <Link href={hrefOf(page + 1)} className="text-body font-semibold text-navy">
          Старіші →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
