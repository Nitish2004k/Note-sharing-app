import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AccessType } from "@prisma/client";
import {
  checkShareLinkValidity,
  consumeShareLink,
  expireIfNeeded,
  registerFailedAttempt,
  SHARE_LINK_ERROR_MESSAGES,
} from "@/lib/shareLink";
import { verifySecret } from "@/lib/crypto";
import { getClientIp, isRateLimited } from "@/lib/rateLimit";

// POST /api/share/[token]/unlock   body: { password: string }
//
// Wrong-password attempts never touch viewCount. They DO count towards the
// per-link lockout (failedAttempts / lockedUntil) to slow down brute force.
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const ip = getClientIp(req);
  if (isRateLimited(`${ip}:${params.token}`)) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429 }
    );
  }

  let link = await prisma.shareLink.findUnique({
    where: { token: params.token },
    include: { note: true },
  });

  if (!link) {
    return NextResponse.json({ error: SHARE_LINK_ERROR_MESSAGES.NOT_FOUND }, { status: 404 });
  }
  if (link.accessType !== AccessType.PASSWORD) {
    return NextResponse.json({ error: "This link does not require a password." }, { status: 400 });
  }

  link = { ...(await expireIfNeeded(link)), note: link.note };

  const invalidReason = checkShareLinkValidity(link);
  if (invalidReason) {
    return NextResponse.json({ error: SHARE_LINK_ERROR_MESSAGES[invalidReason] }, { status: 410 });
  }

  const body = await req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : "";

  const isCorrect = link.passwordHash ? await verifySecret(password, link.passwordHash) : false;

  if (!isCorrect) {
    await registerFailedAttempt(link);
    await prisma.accessLog.create({
      data: { shareLinkId: link.id, success: false, reason: "WRONG_PASSWORD", ipAddress: ip },
    });
    return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
  }

  // Correct password confirmed. The actual "consumption" (view count +
  // one-time expiry) happens through the same atomic conditional UPDATE
  // used for public links, so two people submitting the right password at
  // the same instant on a ONE_TIME link still can't both get through.
  const result = await consumeShareLink(link);

  await prisma.accessLog.create({
    data: {
      shareLinkId: link.id,
      success: result.success,
      reason: result.reason,
      ipAddress: ip,
    },
  });

  if (!result.success) {
    const reason = result.reason === "OK" ? "ALREADY_USED" : result.reason;
    return NextResponse.json({ error: SHARE_LINK_ERROR_MESSAGES[reason] }, { status: 410 });
  }

  return NextResponse.json({
    note: { title: link.note.title, content: link.note.content },
    shareType: link.shareType,
  });
}
