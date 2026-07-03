import { ShareLink, ShareStatus, ShareType } from "@prisma/client";
import { prisma } from "@/lib/db";

export type ShareLinkErrorReason =
  | "NOT_FOUND"
  | "REVOKED"
  | "EXPIRED"
  | "ALREADY_USED"
  | "LOCKED";

export const SHARE_LINK_ERROR_MESSAGES: Record<ShareLinkErrorReason, string> = {
  NOT_FOUND: "This share link does not exist.",
  REVOKED: "This share link has been revoked by the owner.",
  EXPIRED: "This share link has expired.",
  ALREADY_USED: "This one-time share link has already been used.",
  LOCKED: "Too many failed password attempts. Please try again later.",
};

/**
 * Read-only check: is this link currently unusable, and why?
 * Does NOT mutate anything - used before we decide whether to attempt the
 * atomic "consume" update.
 */
export function checkShareLinkValidity(link: ShareLink): ShareLinkErrorReason | null {
  if (link.status === ShareStatus.REVOKED) return "REVOKED";
  if (link.status === ShareStatus.USED) return "ALREADY_USED";
  if (link.status === ShareStatus.EXPIRED) return "EXPIRED";

  if (link.shareType === ShareType.TIME_BASED && link.expiresAt) {
    if (link.expiresAt.getTime() <= Date.now()) return "EXPIRED";
  }

  if (link.lockedUntil && link.lockedUntil.getTime() > Date.now()) {
    return "LOCKED";
  }

  return null;
}

/**
 * If a TIME_BASED link is past its expiry but still marked ACTIVE, flip it
 * to EXPIRED so the owner's dashboard and future reads see an accurate
 * status. Best-effort / idempotent - safe to call on every read.
 */
export async function expireIfNeeded(link: ShareLink): Promise<ShareLink> {
  if (
    link.shareType === ShareType.TIME_BASED &&
    link.expiresAt &&
    link.expiresAt.getTime() <= Date.now() &&
    link.status === ShareStatus.ACTIVE
  ) {
    await prisma.shareLink.updateMany({
      where: { id: link.id, status: ShareStatus.ACTIVE },
      data: { status: ShareStatus.EXPIRED },
    });
    return { ...link, status: ShareStatus.EXPIRED };
  }
  return link;
}

export interface ConsumeResult {
  success: boolean;
  reason: ShareLinkErrorReason | "OK";
}

/**
 * Atomically records one successful "view" of a share link.
 *
 * This is THE mechanism that prevents race conditions: rather than
 * "read status, decide in app code, then write", we issue a single
 * conditional SQL UPDATE (`WHERE status = 'ACTIVE' AND ...`) and check how
 * many rows it touched. Postgres row-level locking guarantees that if two
 * requests hit this at the same instant for the same ONE_TIME link, only
 * one UPDATE can match `status = 'ACTIVE'` - the other necessarily sees the
 * row already flipped to USED and matches zero rows.
 */
export async function consumeShareLink(link: ShareLink): Promise<ConsumeResult> {
  const now = new Date();
  const result = await prisma.shareLink.updateMany({
    where: {
      id: link.id,
      status: ShareStatus.ACTIVE,
      ...(link.shareType === ShareType.TIME_BASED
        ? { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
        : {}),
    },
    data: {
      viewCount: { increment: 1 },
      status: link.shareType === ShareType.ONE_TIME ? ShareStatus.USED : ShareStatus.ACTIVE,
      failedAttempts: 0,
      lockedUntil: null,
    },
  });

  if (result.count === 0) {
    const fresh = await prisma.shareLink.findUnique({ where: { id: link.id } });
    const reason = fresh ? checkShareLinkValidity(fresh) ?? "ALREADY_USED" : "NOT_FOUND";
    return { success: false, reason };
  }

  return { success: true, reason: "OK" };
}

const MAX_PASSWORD_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

/**
 * Records a failed password attempt and applies a lockout once the
 * per-link attempt threshold is crossed. Uses an atomic increment so
 * concurrent wrong guesses can't undercount each other.
 */
export async function registerFailedAttempt(link: ShareLink): Promise<void> {
  const updated = await prisma.shareLink.update({
    where: { id: link.id },
    data: { failedAttempts: { increment: 1 } },
  });

  if (updated.failedAttempts >= MAX_PASSWORD_ATTEMPTS) {
    await prisma.shareLink.update({
      where: { id: link.id },
      data: {
        lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000),
      },
    });
  }
}
