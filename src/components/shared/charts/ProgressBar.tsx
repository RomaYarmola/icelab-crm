/**
 * Смужка частки (D319), як `.prog` у прототипі: 8 px, градієнт кнопки на світлому тлі. Значення
 * дублюйте текстом поруч: смужка для ока, читалки її пропускають.
 */
export default function ProgressBar({ value, max }: { value: number; max: number }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-grey-light">
      <span
        className="block h-full rounded-full bg-gradient-button"
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}
