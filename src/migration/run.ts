import { isIsoDate } from "@/utils/isoDate";

/** Режими прогону й запобіжники (B7, D78, D79). Чистий модуль, щоб правила перевірялись тестами. */

export type Mode = "check" | "rehearsal" | "production";

/** Лічильник замовлень staging після часткового імпорту: тестові номери не займають табличні. */
export const REVIEW_NEXT_NUMBER = 100_000;

export type RunFlags = {
  check?: boolean;
  rehearsal?: boolean;
  production?: boolean;
  since?: string;
};

export function resolveRun(flags: RunFlags): { mode: Mode; since: string | undefined } {
  const modes = (["check", "rehearsal", "production"] as const).filter((mode) => flags[mode]);
  if (modes.length !== 1) {
    throw new Error("Вкажіть один режим: --check, --rehearsal або --production.");
  }
  const mode = modes[0]!;
  const since = flags.since;
  if (since !== undefined && !isIsoDate(since)) {
    throw new Error("--since має бути датою РРРР-ММ-ДД, наприклад 2026-12-01.");
  }
  if (since !== undefined && mode === "production") {
    throw new Error("У бойову базу переносяться всі замовлення: --since тут не можна.");
  }
  return { mode, since };
}

export function assertEnvironment(mode: Mode, appEnv: string): void {
  const wanted = mode === "rehearsal" ? "staging" : mode === "production" ? "prod" : null;
  if (wanted && appEnv !== wanted) {
    throw new Error(`Режим --${mode} дозволений лише при APP_ENV=${wanted}, зараз: ${appEnv}.`);
  }
}

/** Часткова репетиція це огляд на staging; повна й бойовий прогін нумерують далі за таблицями (D25). */
export function nextNumberFor(mode: Mode, since: string | undefined): number | "after_max" {
  return mode === "rehearsal" && since ? REVIEW_NEXT_NUMBER : "after_max";
}

export type Checksums = Record<string, string>;
export type RehearsalRecord = { checksums: Checksums; since: string | null; finishedAt: string };

/** Бойовий прогін лише на тих самих файлах, що пройшли повну репетицію (D78). */
export function assertRehearsed(record: RehearsalRecord | null, checksums: Checksums): void {
  if (!record) throw new Error("Спершу повна репетиція: --rehearsal без --since на staging.");
  if (record.since !== null) {
    throw new Error(
      "Остання репетиція була часткова (--since): потрібна повна на тих самих файлах.",
    );
  }
  const names = new Set([...Object.keys(record.checksums), ...Object.keys(checksums)]);
  const changed = [...names].filter((name) => record.checksums[name] !== checksums[name]);
  if (changed.length > 0) {
    throw new Error(
      `Файли відрізняються від репетиції: ${changed.join(", ")}. Повторіть репетицію.`,
    );
  }
}
