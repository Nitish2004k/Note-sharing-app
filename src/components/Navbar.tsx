import Link from "next/link";
import { getCurrentSession } from "@/lib/auth";
import { LogoutButton } from "@/components/LogoutButton";

export async function Navbar() {
  const session = await getCurrentSession();

  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
        <Link href="/" className="font-semibold">
          📝 NoteShare
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          {session ? (
            <>
              <Link href="/notes/new" className="hover:underline">
                New Note
              </Link>
              <span className="text-muted-foreground">{session.email}</span>
              <LogoutButton />
            </>
          ) : (
            <>
              <Link href="/login" className="hover:underline">
                Login
              </Link>
              <Link href="/register" className="hover:underline">
                Register
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
