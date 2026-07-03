import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth";
import { generateShareToken, generateAccessKey, hashSecret } from "@/lib/crypto";
import { ShareType, AccessType } from "@prisma/client";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const notes = await prisma.note.findMany({
    where: { ownerId: session.userId },
    orderBy: { createdAt: "desc" },
    include: { shareLinks: true },
  });
  return NextResponse.json({ notes });
}

export async function POST(req: NextRequest) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const content = typeof body?.content === "string" ? body.content.trim() : "";
  const shareType = body?.shareType as ShareType;
  const accessType = body?.accessType as AccessType;
  const expiresAtRaw = body?.expiresAt as string | undefined;

  // --- validation -----------------------------------------------------
  if (!title || title.length > 200) {
    return NextResponse.json({ error: "Title is required (max 200 chars)." }, { status: 400 });
  }
  if (!content || content.length > 20000) {
    return NextResponse.json({ error: "Content is required (max 20000 chars)." }, { status: 400 });
  }
  if (!Object.values(ShareType).includes(shareType)) {
    return NextResponse.json({ error: "Invalid shareType." }, { status: 400 });
  }
  if (!Object.values(AccessType).includes(accessType)) {
    return NextResponse.json({ error: "Invalid accessType." }, { status: 400 });
  }

  let expiresAt: Date | null = null;
  if (shareType === ShareType.TIME_BASED) {
    if (!expiresAtRaw) {
      return NextResponse.json(
        { error: "expiresAt is required for time-based links." },
        { status: 400 }
      );
    }
    expiresAt = new Date(expiresAtRaw);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "expiresAt must be a valid future date/time." },
        { status: 400 }
      );
    }
  }

  let plainAccessKey: string | null = null;
  let passwordHash: string | null = null;
  if (accessType === AccessType.PASSWORD) {
    plainAccessKey = generateAccessKey();
    passwordHash = await hashSecret(plainAccessKey);
  }

  const token = generateShareToken();

  const note = await prisma.note.create({
    data: {
      title,
      content,
      ownerId: session.userId,
      shareLinks: {
        create: {
          token,
          shareType,
          accessType,
          expiresAt,
          passwordHash,
        },
      },
    },
    include: { shareLinks: true },
  });

  const shareLink = note.shareLinks[0];

  return NextResponse.json(
    {
      note: { id: note.id, title: note.title },
      shareLink: {
        id: shareLink.id,
        token: shareLink.token,
        url: `/share/${shareLink.token}`,
        shareType: shareLink.shareType,
        accessType: shareLink.accessType,
        expiresAt: shareLink.expiresAt,
        // Only ever returned here, at creation time. Never again.
        accessKey: plainAccessKey,
      },
    },
    { status: 201 }
  );
}
