interface PhoneIconProps {
  className?: string;
}

/** Слухавка: подзвонити (D325), як у прототипі. */
export default function PhoneIcon({ className }: PhoneIconProps) {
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
      <path d="M6.6 3.8h2.8l1.4 4-2 1.3a11 11 0 0 0 6.1 6.1l1.3-2 4 1.4v2.8a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 4.6 6a2 2 0 0 1 2-2.2z" />
    </svg>
  );
}
