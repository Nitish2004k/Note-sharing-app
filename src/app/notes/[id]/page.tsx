import { notFound } from "next/navigation";
import { getCurrentSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShareLinkList } from "@/components/ShareLinkList";

export default async function NoteDetailPage({ params }: { params: { id: string } }) {
  const session = await getCurrentSession();
  if (!session) notFound();

  const note = await prisma.note.findUnique({
    where: { id: params.id },
    include: { shareLinks: { orderBy: { createdAt: "desc" } } },
  });

  if (!note || note.ownerId !== session.userId) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{note.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="whitespace-pre-wrap text-sm">{note.content}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Share links</CardTitle>
        </CardHeader>
        <CardContent>
          <ShareLinkList
            noteId={note.id}
            links={note.shareLinks.map((l) => ({
              id: l.id,
              token: l.token,
              shareType: l.shareType,
              accessType: l.accessType,
              status: l.status,
              expiresAt: l.expiresAt ? l.expiresAt.toISOString() : null,
              viewCount: l.viewCount,
              createdAt: l.createdAt.toISOString(),
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
