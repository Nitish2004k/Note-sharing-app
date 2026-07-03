import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AccessType } from "@prisma/client";
import {
  checkShareLinkValidity,
  consumeShareLink,
  expireIfNeeded,
  SHARE_LINK_ERROR_MESSAGES,
} from "@/lib/shareLink";
import { getClientIp } from "@/lib/rateLimit";

// GET /api/share/[token]
//
// - PASSWORD-protected links: returns metadata only (title + "password
//   required"). No content, no view-count change - that happens in
//   POST /api/share/[token]/unlock once the password is verified correct.
// - PUBLIC links: this request IS the view. It atomically consumes the
//   link via consumeShareLink() so concurrent requests can't both "win" a
//   one-time link (see src/lib/shareLink.ts for how).
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  let link = await prisma.shareLink.findUnique({
    where: { token: params.token },
    include: { note: true },
  });

  if (!link) {
    return NextResponse.json({ error: SHARE_LINK_ERROR_MESSAGES.NOT_FOUND }, { status: 404 });
  }

  link = { ...(await expireIfNeeded(link)), note: link.note };

  const invalidReason = checkShareLinkValidity(link);
  if (invalidReason) {
    return NextResponse.json({ error: SHARE_LINK_ERROR_MESSAGES[invalidReason] }, { status: 410 });
  }

  if (link.accessType === AccessType.PASSWORD) {
    return NextResponse.json({
      requiresPassword: true,
      title: link.note.title,
      shareType: link.shareType,
      expiresAt: link.expiresAt,
    });
  }

  const result = await consumeShareLink(link);

  await prisma.accessLog.create({
    data: {
      shareLinkId: link.id,
      success: result.success,
      reason: result.reason,
      ipAddress: getClientIp(req),
    },
  });

  if (!result.success) {
    const reason = result.reason === "OK" ? "ALREADY_USED" : result.reason;
    return NextResponse.json({ error: SHARE_LINK_ERROR_MESSAGES[reason] }, { status: 410 });
  }

  return NextResponse.json({
    requiresPassword: false,
    note: { title: link.note.title, content: link.note.content },
    shareType: link.shareType,
  });
}
