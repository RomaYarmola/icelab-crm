"use client";

import { useState } from "react";
import { cn } from "@/utils/cn";
import CopyIcon from "../icons/CopyIcon";
import TickIcon from "../icons/TickIcon";

interface CopyValueButtonProps {
  /** Що видно й що потрапляє в буфер. */
  value: string;
  /** Що це за номер, для читалки: «номер ТТН». */
  label: string;
  className?: string;
}

/**
 * Номер у рядку тексту, який копіюється одним натисканням (D391): саме значення й значок поруч.
 * Після копіювання значок стає галочкою. Стоїть вище за розтягнуте посилання рядка (`RowItem`),
 * тож не відкриває картку. Якщо буфер недоступний, номер стає текстом, який виділяється цілком.
 */
export default function CopyValueButton({ value, label, className }: CopyValueButtonProps) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
      window.setTimeout(() => setState("idle"), 2000);
    } catch {
      setState("manual");
    }
  }

  if (state === "manual") {
    return (
      <b className={cn("relative z-10 font-semibold text-navy select-all", className)}>{value}</b>
    );
  }
  const isCopied = state === "copied";
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={isCopied ? `Скопійовано ${label} ${value}` : `Скопіювати ${label} ${value}`}
      title={isCopied ? "Скопійовано" : "Скопіювати"}
      // Невидимий `after` збільшує зону дотику на телефоні, не змінюючи висоту рядка.
      className={cn(
        "relative z-10 inline-flex items-center gap-1 rounded-full align-bottom font-semibold text-navy transition after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-blue",
        className,
      )}
    >
      {value}
      {isCopied ? (
        <TickIcon className="size-4 shrink-0 text-green" />
      ) : (
        <CopyIcon className="size-4 shrink-0 text-blue" />
      )}
      <span role="status" className="sr-only">
        {isCopied ? "Скопійовано" : ""}
      </span>
    </button>
  );
}
