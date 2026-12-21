import type { ReactNode } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-6">
        <Link href="/" className="font-serif text-2xl tracking-wide">
          {brand.logoText}
        </Link>
        <LocaleSwitcher
          itemClassName="text-muted hover:text-foreground"
          activeClassName="bg-foreground text-background hover:text-background"
        />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-6 pt-10 pb-24">
        <div className="w-full max-w-sm">
          <h1 className="mb-8 font-serif text-4xl font-light">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
