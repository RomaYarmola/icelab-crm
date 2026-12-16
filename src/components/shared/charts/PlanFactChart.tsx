import { cn } from "@/utils/cn";

export interface PlanFactPoint {
  /** Підпис під стовпчиком: «Січ». */
  label: string;
  plan: number | null;
  /** `null` для місяців, що ще не настали: лінія на них не йде. */
  fact: number | null;
  lastYear: number;
}

interface PlanFactChartProps {
  /** Опис графіка для екранних читалок; числа дублюйте таблицею поруч. */
  label: string;
  points: PlanFactPoint[];
  /** Номер поточного місяця: його стовпчик темніший, крапка більша, підпис жирний. */
  currentIndex?: number | null;
  /** Підпис значення на осі: «2 т». */
  formatTick: (value: number) => string;
}

const W = 1100;
const H = 300;
const L = 48;
const R = 8;
const T = 14;
const B = 30;
const IW = W - L - R;
const IH = H - T - B;

/** Плавна лінія через точки, як у прототипі. */
function smooth(points: [number, number][]): string {
  return points
    .map(([x, y], index) => {
      if (index === 0) return `M${x.toFixed(1)},${y.toFixed(1)}`;
      const [px, py] = points[index - 1]!;
      const dx = (x - px) / 2.6;
      return `C${(px + dx).toFixed(1)},${py.toFixed(1)} ${(x - dx).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join("");
}

/**
 * Графік «План і факт» (D322), як в аналітиці прототипу: план стовпчиками, факт лінією з
 * крапками й заливкою під нею, минулий рік пунктиром. Без бібліотек (D206), кольори з токенів
 * `chart-*`. Графік для ока: ті самі числа завжди мають бути таблицею поруч.
 */
export default function PlanFactChart({
  label,
  points,
  currentIndex = null,
  formatTick,
}: PlanFactChartProps) {
  const count = points.length || 1;
  const values = points.flatMap((p) => [p.plan ?? 0, p.fact ?? 0, p.lastYear]);
  const top = Math.max(1, ...values) * 1.08;
  const step = 10 ** Math.floor(Math.log10(top));
  const max = Math.ceil(top / step) * step;
  const x = (index: number) => L + (IW * (index + 0.5)) / count;
  const y = (value: number) => T + IH - (value / max) * IH;
  const barWidth = (IW / count) * 0.5;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => max * k);

  const factPoints = points
    .map((p, index) => (p.fact === null ? null : ([x(index), y(p.fact)] as [number, number])))
    .filter((p): p is [number, number] => p !== null);
  const factLine = factPoints.length > 0 ? smooth(factPoints) : "";
  const factArea =
    factPoints.length > 1
      ? `${factLine}L${factPoints.at(-1)![0]},${T + IH}L${factPoints[0]![0]},${T + IH}Z`
      : "";
  const lastYearLine = smooth(points.map((p, index) => [x(index), y(p.lastYear)]));

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      className="h-auto w-full min-w-150"
    >
      <defs>
        <linearGradient id="plan-fact-area" x1="0" x2="0" y1="0" y2="1">
          <stop
            offset="0"
            stopColor="currentColor"
            stopOpacity={0.14}
            className="text-chart-fact"
          />
          <stop offset="1" stopColor="currentColor" stopOpacity={0} className="text-chart-fact" />
        </linearGradient>
      </defs>
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={L}
            x2={W - R}
            y1={y(tick)}
            y2={y(tick)}
            className="stroke-grey-border"
            strokeDasharray={tick ? "3 5" : undefined}
          />
          <text
            x={L - 10}
            y={y(tick) + 4}
            textAnchor="end"
            className="fill-grey-muted text-caption"
          >
            {tick ? formatTick(tick) : "0"}
          </text>
        </g>
      ))}
      {points.map((p, index) =>
        p.plan ? (
          <rect
            key={`plan-${p.label}`}
            x={x(index) - barWidth / 2}
            y={y(p.plan)}
            width={barWidth}
            height={T + IH - y(p.plan)}
            rx={7}
            className={index === currentIndex ? "fill-chart-plan-current" : "fill-chart-plan"}
          />
        ) : null,
      )}
      {factArea ? <path d={factArea} fill="url(#plan-fact-area)" /> : null}
      <path
        d={lastYearLine}
        fill="none"
        className="stroke-chart-last-year"
        strokeWidth={2}
        strokeDasharray="2 6"
        strokeLinecap="round"
      />
      {factLine ? (
        <path
          d={factLine}
          fill="none"
          className="stroke-chart-fact"
          strokeWidth={2.8}
          strokeLinecap="round"
        />
      ) : null}
      {points.map((p, index) =>
        p.fact === null ? null : (
          <circle
            key={`fact-${p.label}`}
            cx={x(index)}
            cy={y(p.fact)}
            r={index === currentIndex ? 6 : 4}
            strokeWidth={index === currentIndex ? 2.5 : 2}
            className={
              index === currentIndex
                ? "fill-white stroke-chart-fact"
                : "fill-chart-fact stroke-white"
            }
          />
        ),
      )}
      {points.map((p, index) => (
        <text
          key={`label-${p.label}`}
          x={x(index)}
          y={H - 8}
          textAnchor="middle"
          className={cn(
            "text-caption",
            index === currentIndex ? "fill-navy font-bold" : "fill-grey-text font-medium",
          )}
        >
          {p.label}
        </text>
      ))}
    </svg>
  );
}
