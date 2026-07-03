"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface ShareLinkRow {
  id: string;
  token: string;
  shareType: "ONE_TIME" | "TIME_BASED";
  accessType: "PUBLIC" | "PASSWORD";
  status: "ACTIVE" | "USED" | "EXPIRED" | "REVOKED";
  expiresAt: string | null;
  viewCount: number;
  createdAt: string;
}

const statusVariant: Record<ShareLinkRow["status"], "success" | "warning" | "destructive" | "outline"> = {
  ACTIVE: "success",
  USED: "outline",
  EXPIRED: "warning",
  REVOKED: "destructive",
};

export function ShareLinkList({ noteId, links }: { noteId: string; links: ShareLinkRow[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRevoke(shareLinkId: string) {
    setBusyId(shareLinkId);
    setError(null);
    try {
      const res = await fetch(`/api/notes/${noteId}/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareLinkId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to revoke link.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  if (links.length === 0) {
    return <p className="text-sm text-muted-foreground">No share links yet.</p>;
  }

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-destructive">{error}</p>}
      {links.map((link) => {
        const url =
          typeof window !== "undefined" ? `${window.location.origin}/share/${link.token}` : `/share/${link.token}`;
        return (
          <div key={link.id} className="rounded-md border border-border p-3 text-sm">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="space-x-2">
                <Badge variant={statusVariant[link.status]}>{link.status}</Badge>
                <span className="text-muted-foreground">
                  {link.shareType} · {link.accessType}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Views: {link.viewCount}</span>
                {link.status === "ACTIVE" && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busyId === link.id}
                    onClick={() => handleRevoke(link.id)}
                  >
                    {busyId === link.id ? "Revoking..." : "Revoke"}
                  </Button>
                )}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <code className="break-all rounded bg-muted px-2 py-1 text-xs">{url}</code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigator.clipboard.writeText(url)}
              >
                Copy
              </Button>
            </div>
            {link.expiresAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                Expires: {new Date(link.expiresAt).toLocaleString()}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
