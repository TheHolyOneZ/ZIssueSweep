import { useId } from "react";

const SIGNAL = "var(--signal)";

export function Logo({ size = 22 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  if (size < 32)
    return (
      <svg
        width={size}
        height={size}
        viewBox="209 201 606 606"
        aria-hidden
        className="shrink-0"
        fill={SIGNAL}
      >
        <defs>
          <clipPath id={`${id}-foot`}>
            <rect x="331" y="0" width="693" height="716" />
          </clipPath>
        </defs>
        <path d="M226 211H344V241H256V329H226Z" />
        <path d="M798 211H680V241H768V329H798Z" />
        <path d="M226 797H344V767H256V679H226Z" />
        <path d="M798 797H680V767H768V679H798Z" />
        <path d="M331 304H634.4L587.8 354H331Z" />
        <rect x="331" y="666" width="373" height="50" />
        <line
          x1="687.2"
          y1="322"
          x2="264.1"
          y2="776"
          stroke={SIGNAL}
          strokeWidth="52"
          strokeLinecap="round"
          clipPath={`url(#${id}-foot)`}
        />
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="217 209 590 590" aria-hidden className="shrink-0" fill={SIGNAL}>
      <defs>
        <linearGradient
          id={`${id}-top`}
          gradientUnits="userSpaceOnUse"
          x1="396.2"
          y1="455.4"
          x2="598.2"
          y2="356.8"
        >
          <stop offset="0" style={{ stopColor: SIGNAL, stopOpacity: 0 }} />
          <stop offset="1" style={{ stopColor: SIGNAL }} />
        </linearGradient>
        <linearGradient
          id={`${id}-bottom`}
          gradientUnits="userSpaceOnUse"
          x1="660.8"
          y1="567.2"
          x2="291.4"
          y2="663.1"
        >
          <stop offset="0" style={{ stopColor: SIGNAL, stopOpacity: 0 }} />
          <stop offset="1" style={{ stopColor: SIGNAL }} />
        </linearGradient>
        <clipPath id={`${id}-foot`}>
          <rect x="328" y="0" width="696" height="709.5" />
        </clipPath>
      </defs>
      <path d="M236 221H346V233.5H248.5V331H236Z" />
      <path d="M788 221H678V233.5H775.5V331H788Z" />
      <path d="M236 787H346V774.5H248.5V677H236Z" />
      <path d="M788 787H678V774.5H775.5V677H788Z" />
      <path d="M365 362H600.3L440.6 533.5Z" fill={`url(#${id}-top)`} />
      <path d="M560.1 452.8L661 663H364.3Z" fill={`url(#${id}-bottom)`} />
      <path d="M328 314H645L617.5 343.5H328Z" />
      <rect x="328" y="681" width="367.5" height="28.5" />
      <circle cx="657" cy="506" r="18.5" />
      <line
        x1="704.4"
        y1="298"
        x2="287.8"
        y2="745"
        stroke={SIGNAL}
        strokeWidth="28.5"
        strokeLinecap="round"
        clipPath={`url(#${id}-foot)`}
      />
    </svg>
  );
}
