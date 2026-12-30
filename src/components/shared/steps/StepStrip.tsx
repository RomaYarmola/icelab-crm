import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import TickIcon from "../icons/TickIcon";

export interface StripStep {
  /** Значок у кружечку; без нього кружечок з номером кроку, як на «Накладних» у прототипі (D328). */
  icon?: ReactNode;
  title: string;
  hint?: string;
  /** `done`: зроблено (зелена галочка); `current`: зараз цей крок (градієнт і синя рамка). */
  state?: "done" | "current";
}

interface StepStripProps {
  /** Назва для екранних читалок: «Як створити накладні». */
  label: string;
  steps: StripStep[];
}

/**
 * Смуга кроків (D319), як `.ttn-steps` і `.flow` у прототипі: як працює екран у трьох кроках,
 * поточний підсвічено. На телефоні кроки один під одним, від md в один рядок.
 */
export default function StepStrip({ label, steps }: StepStripProps) {
  return (
    <ol aria-label={label} className="grid gap-2 md:grid-flow-col md:auto-cols-fr">
      {steps.map((step, index) => (
        <li
          key={step.title}
          aria-current={step.state === "current" ? "step" : undefined}
          className={cn(
            "flex min-w-0 items-center gap-3 rounded-field border border-grey-border bg-white px-3.5 py-3",
            step.state === "current" && "border-blue shadow-focus",
          )}
        >
          <span
            className={cn(
              "grid size-7.5 shrink-0 place-items-center rounded-full bg-blue-soft text-grey-text *:size-4",
              step.state === "current" && "bg-gradient-button text-white",
              step.state === "done" && "bg-status-packed text-status-packed-text",
            )}
          >
            {step.state === "done" ? (
              <TickIcon />
            ) : (
              (step.icon ?? (
                // Рядок без власної висоти, цифра по центру кружечка в обох напрямках.
                <span className="grid place-items-center text-small leading-none font-semibold tabular-nums">
                  {index + 1}
                </span>
              ))
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-body font-semibold text-navy">{step.title}</span>
            {step.hint ? <span className="text-small text-grey-muted">{step.hint}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
