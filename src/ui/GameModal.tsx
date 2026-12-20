import { useEffect, useRef, useState, type ReactNode } from "react";
import { audioManager } from "../audio/audioManager";
import { Icon } from "./Icons";
import styles from "./GameModal.module.css";

interface GameModalProps {
  open: boolean;
  eyebrow: string;
  title: string;
  footerNote?: string;
  confirmLabel?: string;
  size?: "md" | "lg";
  onClose: () => void;
  children: ReactNode;
}

const EXIT_MS = 210;

export function GameModal({
  open,
  eyebrow,
  title,
  footerNote,
  confirmLabel = "完成",
  size = "md",
  onClose,
  children,
}: GameModalProps) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const wasOpenRef = useRef(open);
  const cachedViewRef = useRef({ eyebrow, title, footerNote, confirmLabel, size, children });

  if (open) {
    cachedViewRef.current = { eyebrow, title, footerNote, confirmLabel, size, children };
  }

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      if (!wasOpenRef.current) {
        audioManager.playSfx("modalOpen");
      }
      wasOpenRef.current = true;
      return;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      audioManager.playSfx("modalClose");
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        setClosing(true);
        const timer = window.setTimeout(() => {
          setRendered(false);
          setClosing(false);
        }, EXIT_MS);
        return () => window.clearTimeout(timer);
      }
      setRendered(false);
      setClosing(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!rendered) return null;

  const view = open ? { eyebrow, title, footerNote, confirmLabel, size, children } : cachedViewRef.current;

  return (
    <div
      className={`${styles.backdrop} ${closing ? styles.backdropClosing : ""}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !closing) onClose();
      }}
    >
      <section
        className={`${styles.modal} ${view.size === "lg" ? styles.modalLg : ""} ${closing ? styles.modalClosing : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={view.title}
      >
        <header className={styles.header}>
          <div>
            <span>{view.eyebrow}</span>
            <h2>{view.title}</h2>
          </div>
          <button
            type="button"
            data-sfx="none"
            className={styles.closeBtn}
            onClick={() => !closing && onClose()}
            aria-label={`关闭${view.title}`}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className={styles.body}>{view.children}</div>

        <footer className={styles.footer}>
          <p>{view.footerNote ?? ""}</p>
          <button
            type="button"
            data-sfx="none"
            className="mg-btn mg-btn--sm"
            onClick={() => !closing && onClose()}
          >
            {view.confirmLabel}
          </button>
        </footer>
      </section>
    </div>
  );
}

export function ModalLoadingBody({ label = "正在加载内容…" }: { label?: string }) {
  return (
    <div className={styles.loadingBody} role="status">
      <i className={styles.spinner} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
