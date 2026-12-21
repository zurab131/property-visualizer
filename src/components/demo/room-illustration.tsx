import { useId } from "react";

type Variant = "shell" | "finished";

export interface RoomPalette {
  wall: string;
  backWall: string;
  ceiling: string;
  floorLight: string;
  floorDark: string;
  sofa: string;
  accent: string;
}

export const defaultPalette: RoomPalette = {
  wall: "#efe9df",
  backWall: "#e6ddcf",
  ceiling: "#f7f4ef",
  floorLight: "#c9a77c",
  floorDark: "#a9845a",
  sofa: "#d9d2c5",
  accent: "#2f5d50",
};

// One-point perspective room: frame 1200x800, back wall 360..840 x 200..560.
const CEILING = "0,0 1200,0 840,200 360,200";
const FLOOR = "0,800 1200,800 840,560 360,560";
const LEFT_WALL = "0,0 360,200 360,560 0,800";
const RIGHT_WALL = "1200,0 840,200 840,560 1200,800";
const DOOR = "150,268 260,289 260,627 150,700";

function plankLines(count: number) {
  return Array.from({ length: count + 1 }, (_, i) => ({
    x1: (i * 1200) / count,
    x2: 360 + (i * 480) / count,
  }));
}

/**
 * Decorative illustration of the same room as a bare concrete shell or a finished interior.
 * Purely visual: used on the landing until real before/after renders exist.
 */
export function RoomIllustration({
  variant,
  palette = defaultPalette,
  className,
}: {
  variant: Variant;
  palette?: RoomPalette;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const sky = `sky-${id}`;
  const concrete = `concrete-${id}`;
  const light = `light-${id}`;
  const floorGrad = `floor-${id}`;

  const isShell = variant === "shell";

  return (
    <svg
      viewBox="0 0 1200 800"
      className={className}
      role="img"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bcd3e3" />
          <stop offset="0.7" stopColor="#e9e4da" />
          <stop offset="1" stopColor="#f3e6d3" />
        </linearGradient>
        <filter id={concrete} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7" />
          <feColorMatrix type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.44  0 0 0 0 0.42  0 0 0 0.55 0" />
          <feComposite in2="SourceGraphic" operator="in" />
          <feBlend in="SourceGraphic" mode="multiply" />
        </filter>
        <radialGradient id={light} cx="0.5" cy="0.15" r="0.75">
          <stop offset="0" stopColor="#fff6e6" stopOpacity="0.75" />
          <stop offset="1" stopColor="#fff6e6" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={floorGrad} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={palette.floorDark} />
          <stop offset="1" stopColor={palette.floorLight} />
        </linearGradient>
      </defs>

      {/* Window view (behind back wall opening) */}
      <rect x="430" y="250" width="340" height="220" fill={`url(#${sky})`} />
      <path
        d="M430 430 L480 405 L530 418 L590 392 L650 410 L700 398 L770 420 L770 470 L430 470 Z"
        fill="#9fb0a2"
        opacity="0.8"
      />
      <path d="M430 448 L520 436 L610 444 L700 432 L770 446 L770 470 L430 470 Z" fill="#7f9384" />

      {isShell ? (
        <g filter={`url(#${concrete})`}>
          <polygon points={CEILING} fill="#7d7a75" />
          <polygon points={LEFT_WALL} fill="#8c8984" />
          <polygon points={RIGHT_WALL} fill="#86837e" />
          <path d="M360 200 H840 V560 H360 Z M430 250 V470 H770 V250 Z" fill="#94918b" fillRule="evenodd" />
          <polygon points={FLOOR} fill="#6f6b65" />
        </g>
      ) : (
        <g>
          <polygon points={CEILING} fill={palette.ceiling} />
          <polygon points={LEFT_WALL} fill={palette.wall} />
          <polygon points={RIGHT_WALL} fill={palette.wall} opacity="0.92" />
          <path
            d="M360 200 H840 V560 H360 Z M430 250 V470 H770 V250 Z"
            fill={palette.backWall}
            fillRule="evenodd"
          />
          <polygon points={FLOOR} fill={`url(#${floorGrad})`} />
          {plankLines(14).map((l) => (
            <line
              key={l.x1}
              x1={l.x1}
              y1="800"
              x2={l.x2}
              y2="560"
              stroke="#8a6a45"
              strokeOpacity="0.28"
              strokeWidth="2"
            />
          ))}
        </g>
      )}

      {/* Formwork seams / skirting */}
      {isShell ? (
        <g stroke="#5f5c57" strokeOpacity="0.45" strokeWidth="2">
          <line x1="360" y1="320" x2="430" y2="320" />
          <line x1="770" y1="320" x2="840" y2="320" />
          <line x1="360" y1="440" x2="430" y2="440" />
          <line x1="770" y1="440" x2="840" y2="440" />
          <line x1="0" y1="260" x2="360" y2="330" />
          <line x1="1200" y1="260" x2="840" y2="330" />
          <path d="M600 200 V236 C600 246 612 248 612 258" fill="none" stroke="#2b2a28" strokeOpacity="0.9" />
          <ellipse cx="520" cy="530" rx="60" ry="10" fill="#5a5751" stroke="none" opacity="0.35" />
          <ellipse cx="260" cy="740" rx="120" ry="18" fill="#5a5751" stroke="none" opacity="0.3" />
        </g>
      ) : (
        <g>
          <polygon points="360,552 840,552 840,560 360,560" fill="#ffffff" opacity="0.7" />
          {/* window frame */}
          <rect x="430" y="250" width="340" height="220" fill="none" stroke="#2a2a28" strokeWidth="6" />
          <line x1="600" y1="250" x2="600" y2="470" stroke="#2a2a28" strokeWidth="4" />
          {/* light pool */}
          <polygon points="430,470 770,470 900,800 300,800" fill={`url(#${light})`} />
        </g>
      )}

      {/* Door */}
      {isShell ? (
        <polygon points={DOOR} fill="#3d3b38" />
      ) : (
        <g>
          <polygon points={DOOR} fill="#b48b5e" />
          <polygon points={DOOR} fill="none" stroke="#8a6a45" strokeWidth="3" />
          <circle cx="245" cy="470" r="5" fill="#2a2a28" />
        </g>
      )}

      {!isShell && (
        <g>
          {/* rug */}
          <polygon points="430,600 790,600 880,720 340,720" fill="#efe7da" opacity="0.95" />
          <polygon
            points="430,600 790,600 880,720 340,720"
            fill="none"
            stroke={palette.accent}
            strokeOpacity="0.35"
            strokeWidth="3"
          />
          {/* sofa */}
          <rect x="470" y="480" width="300" height="70" rx="18" fill={palette.sofa} />
          <rect x="455" y="530" width="330" height="60" rx="16" fill={palette.sofa} />
          <rect x="455" y="530" width="330" height="60" rx="16" fill="#000" opacity="0.06" />
          <rect x="500" y="500" width="70" height="44" rx="12" fill={palette.accent} opacity="0.85" />
          <rect x="672" y="500" width="70" height="44" rx="12" fill="#efe7da" />
          <rect x="470" y="590" width="10" height="14" fill="#2a2a28" />
          <rect x="760" y="590" width="10" height="14" fill="#2a2a28" />
          {/* coffee table */}
          <ellipse cx="615" cy="650" rx="95" ry="18" fill="#3a332c" />
          <rect x="608" y="650" width="14" height="34" fill="#3a332c" />
          <circle cx="595" cy="638" r="9" fill="#f3efe8" />
          {/* plant */}
          <rect x="378" y="600" width="44" height="52" rx="6" fill="#d8cfc2" />
          <g fill="#4d6b4f">
            <ellipse cx="400" cy="560" rx="20" ry="44" />
            <ellipse cx="378" cy="575" rx="14" ry="36" transform="rotate(-25 378 575)" />
            <ellipse cx="422" cy="575" rx="14" ry="36" transform="rotate(25 422 575)" />
          </g>
          {/* pendant lamp */}
          <line x1="615" y1="100" x2="615" y2="210" stroke="#2a2a28" strokeWidth="2" />
          <path d="M575 240 Q615 196 655 240 Z" fill="#2a2a28" />
          <ellipse cx="615" cy="242" rx="22" ry="5" fill="#fff3d6" />
          {/* art on right wall */}
          <polygon
            points="930,250 1040,215 1040,390 930,400"
            fill="#f8f5ef"
            stroke="#2a2a28"
            strokeWidth="3"
          />
          <polygon points="950,280 1020,258 1020,360 950,368" fill={palette.accent} opacity="0.55" />
          {/* shelf on right wall */}
          <polygon points="900,470 1080,450 1080,462 900,480" fill="#8a6a45" />
          <rect x="930" y="430" width="16" height="42" fill="#d8cfc2" />
          <rect x="1000" y="416" width="40" height="42" rx="20" fill="#c9bfae" />
        </g>
      )}
    </svg>
  );
}
