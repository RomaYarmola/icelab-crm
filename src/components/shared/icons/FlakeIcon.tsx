interface FlakeIconProps {
  className?: string;
}

/** Сніжинка: знак бренду на банері входу. */
export default function FlakeIcon({ className }: FlakeIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25 3.8 16.75" />
      <path d="M9.6 4.4 12 6.5l2.4-2.1M9.6 19.6 12 17.5l2.4 2.1M4.4 10.9l3.1-.6-1-3M19.6 13.1l-3.1.6 1 3M17.5 7.3l-1 3 3.1.6M6.5 16.7l1-3-3.1-.6" />
    </svg>
  );
}
