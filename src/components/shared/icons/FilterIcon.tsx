interface FilterIconProps {
  className?: string;
}

/** Три лінії, що звужуються: кнопка «Фільтри» (D324), як у прототипі. */
export default function FilterIcon({ className }: FilterIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
  );
}
