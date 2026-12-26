"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** The same width at which the side menu of AppShell appears (lg). */
const SIDE_MENU = "(min-width: 64rem)";

const buttonClass =
  "h-11 w-11 shrink-0 items-center justify-center text-[var(--foreground)] hover:text-[var(--coral-strong)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--coral)]";

/** The side menu for screens that are too narrow to keep it open. */
export function MobileMenu({ children }: { children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  // Turning a tablet can bring the side menu back, and then this one is not needed.
  useEffect(() => {
    const wide = window.matchMedia(SIDE_MENU);
    const close = () => wide.matches && dialog.current?.close();
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  return (
    <div className="-ml-3 shrink-0 lg:ml-0">
      <button
        type="button"
        aria-label="메뉴 열기"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex lg:hidden ${buttonClass}`}
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        <Menu className="h-6 w-6" aria-hidden="true" />
      </button>

      <dialog
        ref={dialog}
        aria-label="메뉴"
        className="erp-menu m-0 h-dvh max-h-none w-[min(20rem,85vw)] max-w-none overflow-y-auto overscroll-contain border-r border-[var(--border)] bg-white p-0 text-[var(--foreground)] backdrop:bg-black/35"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          const target = event.target as HTMLElement;
          // The dialog itself is the target only outside of what is in it.
          if (target === event.currentTarget || target.closest("a"))
            event.currentTarget.close();
        }}
      >
        <div className="min-h-full pb-[env(safe-area-inset-bottom)]">
          <div className="sticky top-0 flex h-[4.5rem] items-center justify-between border-b border-[var(--border)] bg-white pl-6 pr-2">
            <p className="text-lg font-semibold">메뉴</p>
            <button
              type="button"
              aria-label="메뉴 닫기"
              className={`inline-flex ${buttonClass}`}
              onClick={() => dialog.current?.close()}
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </div>
  );
}
