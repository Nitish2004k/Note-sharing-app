import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth";
import { ShareStatus } from "@prisma/client";

// POST /api/notes/[id]/revoke  body: { shareLinkId: string }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const note = await prisma.note.findUnique({ where: { id: params.id } });
  if (!note || note.ownerId !== session.userId) {
    return NextResponse.json({ error: "Note not found." }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const shareLinkId = body?.shareLinkId as string | undefined;
  if (!shareLinkId) {
    return NextResponse.json({ error: "shareLinkId is required." }, { status: 400 });
  }

  const shareLink = await prisma.shareLink.findUnique({ where: { id: shareLinkId } });
  if (!shareLink || shareLink.noteId !== note.id) {
    return NextResponse.json({ error: "Share link not found." }, { status: 404 });
  }

  // Only ACTIVE links can be revoked; already-used/expired/revoked links are
  // left as-is so their terminal status (and its history) stays accurate.
  const result = await prisma.shareLink.updateMany({
    where: { id: shareLinkId, status: ShareStatus.ACTIVE },
    data: { status: ShareStatus.REVOKED },
  });

  if (result.count === 0) {
    return NextResponse.json(
      { error: "Link is not active and cannot be revoked (already used/expired/revoked)." },
      { status: 409 }
    );
  }

  return NextResponse.json({ ok: true });
}
