import type { SVGProps } from "react";
import { stationGlyphPaths } from "../lib/stationGlyphs";

export type IconName =
  | "play"
  | "pause"
  | "clock"
  | "truck"
  | "bike"
  | "coin"
  | "alert"
  | "shield"
  | "debug"
  | "map"
  | "route"
  | "flag"
  | "check"
  | "close"
  | "chevron"
  | "restart"
  | "arrow"
  | "users"
  | "spark"
  | "upload"
  | "download"
  | "settings"
  | "sound"
  | "soundOff"
  | "sun"
  | "moon"
  | "infinity"
  | "build"
  | "home"
  | "school"
  | "academy"
  | "book"
  | "food"
  | "gate"
  | "lightbulb"
  | "message"
  | "exit"
  | "cursor"
  | "water"
  | "tree"
  | "cube"
  | "save"
  | "undo"
  | "redo"
  | "copy"
  | "marquee"
  | "lock"
  | "star"
  | "wrench"
  | "battery"
  | "grid"
  | "info"
  | "hand"
  | "fast";

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, ...props }: IconProps) {
  const commonProps = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...props,
  };

  switch (name) {
    case "play":
      return (
        <svg {...commonProps}>
          <path d="m8 5 10 7-10 7V5Z" fill="currentColor" stroke="none" />
        </svg>
      );
    case "pause":
      return (
        <svg {...commonProps}>
          <rect x="7" y="5" width="3.5" height="14" rx="1.2" fill="currentColor" stroke="none" />
          <rect x="13.5" y="5" width="3.5" height="14" rx="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "clock":
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3.1 2" />
        </svg>
      );
    case "truck":
      return (
        <svg {...commonProps}>
          <path d="M3 7h11v9H3zM14 10h3.4l3 3v3H14z" />
          <path d="M7.5 18.2a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17.5 18.2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
        </svg>
      );
    case "bike":
      return (
        <svg {...commonProps}>
          {/* 共享电动自行车：宽胎、U型踏板电池仓、直立车把与前筐 */}
          <circle cx="6.2" cy="17.2" r="3" />
          <circle cx="18" cy="17.2" r="3" />
          <path d="M4.2 13.6c1.1-1.3 3.4-1.3 4.6 0l1.4 2.9h4.6l1.5-8.7h2.4" />
          <path d="M16.1 10.6 18 17.2" />
          <path d="M5.2 10.2h4.8" />
          <path d="M17.2 10h3.1l-.6 3h-2.8" />
          <path d="M11.6 14.3h2.1" />
        </svg>
      );
    case "coin":
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M9 8.5 12 12l3-3.5M12 12v5M9.5 13h5M9.5 15.5h5" />
        </svg>
      );
    case "alert":
      return (
        <svg {...commonProps}>
          <path d="M12 3.8 21 20H3L12 3.8Z" />
          <path d="M12 9v5M12 17.2h.01" />
        </svg>
      );
    case "shield":
      return (
        <svg {...commonProps}>
          <path d="M12 3.5c2.2 1.6 4.5 2.2 7 2.4v5.4c0 4.3-2.6 7.4-7 9.2-4.4-1.8-7-4.9-7-9.2V5.9c2.5-.2 4.8-.8 7-2.4Z" />
          <path d="m8.7 12 2.1 2.1 4.5-4.7" />
        </svg>
      );
    case "debug":
      return (
        <svg {...commonProps}>
          <path d="M4 7h7M15 7h5M4 17h5M13 17h7" />
          <circle cx="13" cy="7" r="2" />
          <circle cx="11" cy="17" r="2" />
        </svg>
      );
    case "map":
      return (
        <svg {...commonProps}>
          <path d="m3.5 6 5-2.3 7 2.3 5-2.1v14l-5 2.1-7-2.3-5 2.3V6Z" />
          <path d="M8.5 3.7v14M15.5 6v14" />
        </svg>
      );
    case "route":
      return (
        <svg {...commonProps}>
          <circle cx="5" cy="18" r="2" />
          <circle cx="19" cy="6" r="2" />
          <path d="M7 18h3.5a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3H17" strokeDasharray="2.6 3" />
        </svg>
      );
    case "flag":
      return (
        <svg {...commonProps}>
          <path d="M6 21V4M6 5h11l-2 3.5L17 12H6" />
        </svg>
      );
    case "check":
      return (
        <svg {...commonProps}>
          <path d="m5 12.5 4.2 4.1L19 7" />
        </svg>
      );
    case "close":
      return (
        <svg {...commonProps}>
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...commonProps}>
          <path d="m9 6 6 6-6 6" />
        </svg>
      );
    case "restart":
      return (
        <svg {...commonProps}>
          <path d="M4 8V4m0 0h4M4.5 4.5A8.5 8.5 0 1 1 3.7 14" />
        </svg>
      );
    case "arrow":
      return (
        <svg {...commonProps}>
          <path d="M5 12h14M14 7l5 5-5 5" />
        </svg>
      );
    case "users":
      return (
        <svg {...commonProps}>
          <circle cx="9" cy="8" r="3" />
          <path d="M3.5 19c.4-3.2 2.2-5 5.5-5s5.1 1.8 5.5 5M15 5.6a2.8 2.8 0 0 1 0 5.4M16.5 14.3c2.3.4 3.7 1.9 4 4.7" />
        </svg>
      );
    case "spark":
      return (
        <svg {...commonProps}>
          <path d="m12 2 1.7 6.3L20 10l-6.3 1.7L12 18l-1.7-6.3L4 10l6.3-1.7L12 2Z" />
          <path d="m18.5 16 .7 2.3 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7.7-2.3Z" />
        </svg>
      );
    case "upload":
      return (
        <svg {...commonProps}>
          <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v5h14v-5" />
        </svg>
      );
    case "download":
      return (
        <svg {...commonProps}>
          <path d="M12 4v12m0 0 4.5-4.5M12 16l-4.5-4.5M5 14v5h14v-5" />
        </svg>
      );
    case "settings":
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z" />
        </svg>
      );
    case "sound":
      return (
        <svg {...commonProps}>
          <path d="M5 10v4h3l4 3V7l-4 3H5Z" />
          <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />
        </svg>
      );
    case "soundOff":
      return (
        <svg {...commonProps}>
          <path d="M5 10v4h3l4 3V7l-4 3H5Z" />
          <path d="m16 9.5 5 5M21 9.5l-5 5" />
        </svg>
      );
    case "sun":
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="3.5" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case "moon":
      return (
        <svg {...commonProps}>
          <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" />
        </svg>
      );
    case "infinity":
      return (
        <svg {...commonProps}>
          <path d="M8.5 8.2c-3.8 0-5.2 7.6.2 7.6 2.4 0 3.3-2.2 4.3-3.8 1-1.6 1.9-3.8 4.3-3.8 5.4 0 4 7.6.2 7.6-2.4 0-3.3-2.2-4.3-3.8-1-1.6-1.9-3.8-4.7-3.8Z" />
        </svg>
      );
    case "build":
      return (
        <svg {...commonProps}>
          <path d="m4 20 5-1 9.5-9.5-4-4L5 15l-1 5ZM12.5 7.5l4 4M13.8 5.2l1.6-1.6a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8l-1.6 1.6" />
        </svg>
      );
    case "home":
      return <svg {...commonProps}><path d={stationGlyphPaths.dormitory} /></svg>;
    case "school":
      return <svg {...commonProps}><path d={stationGlyphPaths.teaching} /></svg>;
    case "academy":
      return <svg {...commonProps}><path d={stationGlyphPaths.academy} /></svg>;
    case "book":
      return <svg {...commonProps}><path d={stationGlyphPaths.study} /></svg>;
    case "food":
      return <svg {...commonProps}><path d={stationGlyphPaths.food} /></svg>;
    case "gate":
      return <svg {...commonProps}><path d={stationGlyphPaths.gate} /></svg>;
    case "lightbulb":
      return (
        <svg {...commonProps}>
          <path d="M9 18h6M9.5 21h5M8.2 15.2A7 7 0 1 1 16 15.2c-.9.7-1.4 1.6-1.4 2.8H9.4c0-1.2-.5-2.1-1.2-2.8Z" />
        </svg>
      );
    case "message":
      return (
        <svg {...commonProps}>
          <path d="M4 5.5h16v11H9l-5 4v-15Z" />
          <path d="M8 10h8M8 13h5" />
        </svg>
      );
    case "exit":
      return (
        <svg {...commonProps}>
          <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />
        </svg>
      );
    case "cursor":
      return (
        <svg {...commonProps}>
          <path d="m5 3 14 9-6 1.5L10 20 5 3Z" />
        </svg>
      );
    case "marquee":
      return (
        <svg {...commonProps}>
          <path d="M5 8V5h3M16 5h3v3M19 16v3h-3M8 19H5v-3" strokeDasharray="2 2" />
        </svg>
      );
    case "copy":
      return (
        <svg {...commonProps}>
          <rect x="8" y="8" width="11" height="12" rx="1" />
          <path d="M16 8V5H5v12h3" />
        </svg>
      );
    case "water":
      return (
        <svg {...commonProps}>
          <path d="M12 3C8 8 6 11.2 6 14.5A6 6 0 0 0 18 14.5C18 11.2 16 8 12 3Z" />
        </svg>
      );
    case "tree":
      return (
        <svg {...commonProps}>
          <path d="M12 21v-6M7 15h10l-3-4h2l-4-5-4 5h2l-3 4Z" />
        </svg>
      );
    case "cube":
      return (
        <svg {...commonProps}>
          <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
          <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
        </svg>
      );
    case "save":
      return (
        <svg {...commonProps}>
          <path d="M4 4h13l3 3v13H4V4Z" />
          <path d="M8 4v6h8V4M8 20v-6h8v6" />
        </svg>
      );
    case "undo":
      return (
        <svg {...commonProps}>
          <path d="m9 7-5 5 5 5M5 12h8a6 6 0 0 1 6 6" />
        </svg>
      );
    case "redo":
      return (
        <svg {...commonProps}>
          <path d="m15 7 5 5-5 5M19 12h-8a6 6 0 0 0-6 6" />
        </svg>
      );
    case "lock":
      return (
        <svg {...commonProps}>
          <rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor" fillOpacity="0.16" />
          <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.4v2.4" />
        </svg>
      );
    case "star":
      return (
        <svg {...commonProps}>
          <path
            d="m12 3.2 2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8L12 3.2Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "wrench":
      return (
        <svg {...commonProps}>
          <path d="M14.7 6.3a4 4 0 0 0 5 5L13 18a2.1 2.1 0 1 1-3-3l6.7-6.7Z" />
          <path d="M14.7 6.3 11 2.6 8.4 5.2l3.7 3.7M4 20l3.4-3.4" />
        </svg>
      );
    case "battery":
      return (
        <svg {...commonProps}>
          <rect x="3" y="7" width="16" height="10" rx="2.2" />
          <path d="M21 10.5v3" />
          <path d="m11.5 9-2 3.2h3L10.5 15" />
        </svg>
      );
    case "grid":
      return (
        <svg {...commonProps}>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
        </svg>
      );
    case "info":
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5.5M12 7.8h.01" />
        </svg>
      );
    case "hand":
      return (
        <svg {...commonProps}>
          <path d="M9 11V5.2a1.6 1.6 0 0 1 3.2 0V10m0-.6V8.6a1.6 1.6 0 0 1 3.2 0V11m0-1a1.6 1.6 0 0 1 3.2 0v4.2c0 3.6-2.6 6.3-6.2 6.3-2.4 0-3.7-1-5-2.7l-2.6-3.6a1.6 1.6 0 0 1 2.5-2L9 14" />
        </svg>
      );
    case "fast":
      return (
        <svg {...commonProps}>
          <path d="m4 6 7 6-7 6V6ZM13 6l7 6-7 6V6Z" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return null;
  }
}
