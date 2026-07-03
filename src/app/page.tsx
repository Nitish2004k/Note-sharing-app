import Link from "next/link";
import { getCurrentSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default async function HomePage() {
  const session = await getCurrentSession();

  if (!session) {
    return (
      <div className="text-center py-16">
        <h1 className="text-2xl font-bold mb-2">NoteShare</h1>
        <p className="text-muted-foreground mb-6">
          Write a note and share it with an expiring, optionally password-protected link.
        </p>
        <div className="flex justify-center gap-3">
          <Link href="/login"><Button>Login</Button></Link>
          <Link href="/register"><Button variant="outline">Register</Button></Link>
        </div>
      </div>
    );
  }

  const notes = await prisma.note.findMany({
    where: { ownerId: session.userId },
    orderBy: { createdAt: "desc" },
    include: { shareLinks: true },
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Your Notes</h1>
        <Link href="/notes/new"><Button>+ New Note</Button></Link>
      </div>

      {notes.length === 0 ? (
        <p className="text-muted-foreground">You haven&apos;t created any notes yet.</p>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => (
            <Link key={note.id} href={`/notes/${note.id}`}>
              <Card className="hover:bg-muted/50 transition-colors">
                <CardHeader>
                  <CardTitle>{note.title}</CardTitle>
                </CardHeader>
                <CardContent className="pt-0 text-sm text-muted-foreground">
                  {note.shareLinks.length} share link(s) · updated{" "}
                  {new Date(note.updatedAt).toLocaleString()}
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
