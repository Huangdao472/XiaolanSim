import { App as CapApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

export type NativeExportResult = {
  mode: "shared" | "saved" | "cancelled";
  path?: string;
};

type BackHandlerEntry = {
  id: number;
  priority: number;
  handler: () => boolean;
};

const backHandlers: BackHandlerEntry[] = [];
const activeSubscribers = new Set<(isActive: boolean) => void>();
let nextBackHandlerId = 1;
let lastKnownActive = true;

/** Returns true when running inside a Capacitor native container (Android/iOS). */
export function isNativeApp(): boolean {
  return typeof window !== "undefined" && Capacitor.isNativePlatform();
}

/** Returns true when running inside the Capacitor Android app. */
export function isAndroidApp(): boolean {
  return isNativeApp() && Capacitor.getPlatform() === "android";
}

/** Sanitizes a map export filename and ensures it ends with `.json`. */
export function sanitizeExportFilename(rawName: string, fallback = "custom-map.json"): string {
  const cleanFallback = fallback.toLowerCase().endsWith(".json") ? fallback : `${fallback}.json`;
  const cleaned = rawName
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[/\\:*?"<>|]/g, "_")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  if (!cleaned) return cleanFallback;
  return cleaned.toLowerCase().endsWith(".json") ? cleaned : `${cleaned}.json`;
}

/** Triggers a synchronous browser download for a JSON file (Web). */
export function exportJsonFileWeb(filename: string, content: string): void {
  const safeName = sanitizeExportFilename(filename);
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = safeName;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Exports a JSON file on native Android using Share sheet (with fallback to Documents).
 */
export async function exportJsonFileNative(
  filename: string,
  content: string,
): Promise<NativeExportResult> {
  const safeName = sanitizeExportFilename(filename);
  try {
    await Filesystem.writeFile({
      path: safeName,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    const { uri } = await Filesystem.getUri({
      path: safeName,
      directory: Directory.Cache,
    });
    await Share.share({
      title: safeName,
      text: "小蓝调度员地图 JSON",
      url: uri,
      dialogTitle: "导出地图 JSON",
    });
    return { mode: "shared" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    if (/cancel/i.test(message)) {
      return { mode: "cancelled" };
    }
    const fallbackPath = `XiaolanDispatcher/${safeName}`;
    await Filesystem.writeFile({
      path: fallbackPath,
      data: content,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { mode: "saved", path: `Documents/${fallbackPath}` };
  }
}

/**
 * Registers a back-button handler. Higher priority runs first; ties run LIFO.
 */
export function registerBackHandler(handler: () => boolean, priority = 0): () => void {
  const entry: BackHandlerEntry = {
    id: nextBackHandlerId++,
    priority,
    handler,
  };
  backHandlers.push(entry);
  return () => {
    const index = backHandlers.findIndex((item) => item.id === entry.id);
    if (index >= 0) backHandlers.splice(index, 1);
  };
}

/** Dispatches a back press through registered handlers; returns true if handled. */
export function dispatchBackPress(): boolean {
  const ordered = [...backHandlers].sort((a, b) => b.priority - a.priority || b.id - a.id);
  for (const entry of ordered) {
    if (entry.handler()) return true;
  }
  return false;
}

/** Subscribes to foreground/background active state changes. */
export function subscribeAppActive(callback: (isActive: boolean) => void): () => void {
  activeSubscribers.add(callback);
  return () => {
    activeSubscribers.delete(callback);
  };
}

/** Initializes visibility, appStateChange, and Android hardware backButton listeners. */
export function initNativeLifecycle(options: {
  onActiveChange: (isActive: boolean) => void;
  onRootBack: () => void;
}): () => void {
  let disposed = false;
  lastKnownActive = typeof document === "undefined" ? true : !document.hidden;

  const emitActive = (isActive: boolean) => {
    if (disposed || isActive === lastKnownActive) return;
    lastKnownActive = isActive;
    options.onActiveChange(isActive);
    for (const subscriber of [...activeSubscribers]) {
      subscriber(isActive);
    }
  };

  const handleVisibility = () => {
    if (typeof document === "undefined") return;
    emitActive(!document.hidden);
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
  }

  const listenerCleanups: Array<() => void> = [];
  if (isNativeApp()) {
    const registerNativeListener = <T extends Promise<{ remove: () => Promise<void> }>>(
      promise: T,
    ) => {
      let handle: { remove: () => Promise<void> } | null = null;
      let removedBeforeResolve = false;
      void promise
        .then((resolved) => {
          if (disposed || removedBeforeResolve) {
            void resolved.remove().catch(() => {});
          } else {
            handle = resolved;
          }
        })
        .catch(() => {});
      listenerCleanups.push(() => {
        removedBeforeResolve = true;
        if (handle) {
          void handle.remove().catch(() => {});
          handle = null;
        }
      });
    };

    registerNativeListener(
      CapApp.addListener("appStateChange", ({ isActive }) => {
        emitActive(isActive);
      }),
    );
    registerNativeListener(
      CapApp.addListener("backButton", () => {
        if (!dispatchBackPress()) {
          options.onRootBack();
        }
      }),
    );
  }

  return () => {
    disposed = true;
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibility);
    }
    for (const cleanup of listenerCleanups) {
      cleanup();
    }
  };
}

/** Exits the native Android app when at root menu. */
export function exitNativeApp(): void {
  if (!isNativeApp()) return;
  void CapApp.exitApp();
}

/** Syncs `<meta name="theme-color">` and Android status bar color/style with app theme. */
export function syncNativeTheme(theme: "light" | "dark"): void {
  const color = theme === "dark" ? "#061326" : "#dbeeff";
  if (typeof document !== "undefined") {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", color);
  }
  if (!isNativeApp()) return;
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  void StatusBar.setBackgroundColor({ color }).catch(() => {});
  void StatusBar.setStyle({ style: theme === "dark" ? Style.Dark : Style.Light }).catch(() => {});
}

/** Hides the native splash screen once the React root has mounted. */
export function hideNativeSplash(): void {
  if (!isNativeApp()) return;
  void SplashScreen.hide().catch(() => {});
}

/** Opens an external HTTP(S) URL in the system browser / Chrome Custom Tabs. */
export async function openExternalUrl(url: string): Promise<void> {
  if (isNativeApp()) {
    try {
      await Browser.open({ url });
      return;
    } catch {
      // Fall through to window.open if Browser plugin fails.
    }
  }
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
