import Image from "next/image";
import Link from "next/link";
import {
  BriefcaseBusiness,
  FileSignature,
  FileText,
  Folder,
  GalleryHorizontalEnd,
  Gift,
  Landmark,
  LayoutDashboard,
  Megaphone,
  ReceiptText,
  Send,
  Truck,
  UsersRound,
} from "lucide-react";

import { MobileMenu } from "@/components/erp/mobile-menu";
import { SignOutButton } from "@/components/erp/sign-out-button";

import logo from "../../../assets/vs-logo-transparent.png";

const navItems = [
  { label: "대시보드", href: "/dashboard", icon: LayoutDashboard },
  { label: "리드", href: "/leads", icon: Megaphone },
  { label: "제안 현황", href: "/outreach", icon: Send },
  { label: "카드 현황", href: "/cards", icon: Gift },
  { label: "고객", href: "/clients", icon: UsersRound },
  { label: "벤더", href: "/vendors", icon: Truck },
  { label: "Jobs", href: "/jobs", icon: BriefcaseBusiness },
  { label: "Estimate", href: "/estimates", icon: FileSignature },
  { label: "PO / Bill", href: "/purchasing", icon: ReceiptText },
  { label: "Invoice", href: "/invoices", icon: FileText },
  { label: "어카운팅", href: "/accounting", icon: Landmark },
  { label: "프로젝트", href: "/projects", icon: Folder },
  { label: "포트폴리오", href: "/portfolio", icon: GalleryHorizontalEnd },
];

type AppShellProps = {
  children: React.ReactNode;
  userEmail: string;
  activePath: string;
};

export function AppShell({ children, userEmail, activePath }: AppShellProps) {
  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <aside className="fixed inset-y-0 left-0 hidden w-[17rem] border-r border-[var(--border)] bg-white lg:flex lg:flex-col">
        <div className="flex h-24 items-center border-b border-[var(--border)] px-5">
          <Image
            src={logo}
            alt="Visual Square"
            className="h-20 w-44 object-cover object-center"
            priority
          />
        </div>

        <NavLinks activePath={activePath} className="flex-1" />

        <div className="border-t border-[var(--border)] p-4 text-xs leading-5 text-[var(--muted)]">
          <p className="font-semibold text-[var(--foreground)]">Internal ERP</p>
          <p>Project-centered operations</p>
        </div>
      </aside>

      <div className="lg:pl-[17rem]">
        <header className="sticky top-0 z-20 flex h-[4.5rem] items-center justify-between border-b border-[var(--border)] bg-white/95 px-4 backdrop-blur lg:px-8">
          <MobileMenu>
            <NavLinks activePath={activePath} roomy />
          </MobileMenu>
          <div className="mr-auto flex min-w-0 items-center gap-2 lg:hidden">
            <Image
              src={logo}
              alt="Visual Square"
              className="h-9 w-9 shrink-0 object-contain max-[22.5rem]:hidden"
              priority
            />
            <span className="font-display truncate text-lg">Visual Square ERP</span>
          </div>
          <div className="mr-auto hidden lg:block">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
              Project-centered operations
            </p>
          </div>
          <div className="ml-3 flex shrink-0 items-center gap-3 whitespace-nowrap">
            <div className="hidden items-center gap-2 text-xs text-[var(--muted)] sm:flex">
              <span className="h-2 w-2 bg-[var(--coral)]" />
              <span className="max-w-[15rem] truncate">{userEmail}</span>
            </div>
            <SignOutButton />
          </div>
        </header>

        <main className="mx-auto max-w-[86rem] px-4 py-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

function NavLinks({
  activePath,
  className = "",
  roomy = false,
}: {
  activePath: string;
  className?: string;
  /** Taller rows, for a finger. */
  roomy?: boolean;
}) {
  return (
    <nav className={`space-y-1 px-3 py-4 ${className}`} aria-label="Primary">
      {navItems.map((item) => {
        const active =
          item.href === "/"
            ? activePath === "/"
            : activePath.startsWith(item.href);

        return (
          <Link
            key={item.label}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex ${roomy ? "h-12 text-base" : "h-10 text-sm"} w-full items-center border px-3 text-left font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)] ${
              active
                ? "border-[var(--coral)] bg-[var(--coral-quiet)] text-[var(--coral-strong)]"
                : "border-transparent text-[var(--muted)] hover:border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
            }`}
          >
            <item.icon className="mr-3 h-4 w-4" aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
