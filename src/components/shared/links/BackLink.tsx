"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import ChevronIcon from "../icons/ChevronIcon";
import { useIsInRouteModal } from "../modal/modalContext";

interface BackLinkProps {
  href: string;
  /** Куди повертає: назва попереднього екрана («Профіль», «Користувачі»). */
  children: ReactNode;
  className?: string;
}

/**
 * Посилання «назад» зверху екрана: стрілка-значок і назва попереднього екрана. Висота 44 px, при
 * наведенні біле тло. Лівий відступ від'ємний, щоб кінчик стрілки стояв рівно з лівим краєм
 * вмісту екрана (у значка є власні поля). У вікні за адресою (D320) не показується: там є «Закрити».
 */
export default function BackLink({ href, children, className }: BackLinkProps) {
  const isInRouteModal = useIsInRouteModal();
  if (isInRouteModal) return null;
  return (
    <Link
      href={href}
      className={cn(
        "-ml-3 inline-flex min-h-11 w-fit items-center gap-1 rounded-full pr-4 pl-1.5 text-button text-grey-text transition active:scale-[98%] hover:bg-white hover:text-navy",
        className,
      )}
    >
      <ChevronIcon className="size-5 shrink-0 rotate-90" />
      <span>{children}</span>
    </Link>
  );
}
