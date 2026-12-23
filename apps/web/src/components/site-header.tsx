"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Headphones, LogOut, Plus, Radio } from "lucide-react";
import { useAuth } from "./auth-provider";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader() {
  const { user, loading, logout, sessionError, retrySession } = useAuth();
  const pathname = usePathname();
  const active = pathname === "/rooms" || pathname.startsWith("/rooms/");

  return (
    <header className="sticky top-0 z-30 -mx-5 h-16 border-b border-border bg-background/90 px-5 backdrop-blur-xl sm:-mx-8 sm:px-8 lg:-mx-12 lg:px-12">
      <div className="mx-auto flex h-full max-w-[1400px] items-center justify-between gap-3">
        <Link href="/" aria-label="Orpheo home" className="flex shrink-0 items-center gap-2.5 font-semibold tracking-tight">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Headphones size={18} strokeWidth={2.3} />
          </span>
          <span className="text-base">Orpheo</span>
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-7 md:flex">
          <Link href="/rooms" aria-current={active ? "page" : undefined} className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
            <Radio size={15} /> Discover
          </Link>
          <Link href="/#how" className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">How it works</Link>
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <ThemeToggle />
          {loading ? (
            <span aria-label="Loading account" className="h-9 w-20 animate-pulse rounded-lg bg-muted" />
          ) : sessionError ? (
            <button type="button" onClick={() => void retrySession()} className="text-xs text-destructive hover:underline">Session unavailable · Retry</button>
          ) : user ? (
            <>
              <span className="hidden max-w-24 truncate text-xs text-muted-foreground sm:inline sm:max-w-40" data-testid="account-name">{user.profile?.displayName ?? user.email}</span>
              <Link href="/rooms/new" className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90">
                <Plus size={14} /><span className="hidden sm:inline">New room</span><span className="sm:hidden">Create</span>
              </Link>
              <button type="button" aria-label="Sign out" onClick={() => void logout()} className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="hidden text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:block">Log in</Link>
              <Link href="/register" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90">Get started</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
