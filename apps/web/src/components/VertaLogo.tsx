interface VertaLogoProps {
  className?: string;
}

export function VertaLogo({ className = 'h-6 w-6' }: VertaLogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="verta-fold-back" x1="14" y1="8" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4F46E5" />
          <stop offset="1" stopColor="#312E81" />
        </linearGradient>
        <linearGradient id="verta-fold-front" x1="12" y1="14" x2="54" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#C4B5FD" />
          <stop offset="0.45" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <path d="M16 14L38 8L50 38L28 56L16 14Z" fill="url(#verta-fold-back)" />
      <path d="M16 14L52 24L28 56L22 35L16 14Z" fill="url(#verta-fold-front)" />
      <path
        d="M16 14L38 35L28 56"
        stroke="#F8FAFC"
        strokeOpacity="0.88"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M16 14L52 24L38 35"
        stroke="#DDD6FE"
        strokeOpacity="0.58"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
