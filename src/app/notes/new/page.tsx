"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

interface CreateResult {
  note: { id: string; title: string };
  shareLink: {
    token: string;
    url: string;
    shareType: string;
    accessType: string;
    expiresAt: string | null;
    accessKey: string | null;
  };
}

export default function NewNotePage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [shareType, setShareType] = useState<"ONE_TIME" | "TIME_BASED">("TIME_BASED");
  const [accessType, setAccessType] = useState<"PUBLIC" | "PASSWORD">("PUBLIC");
  const [expiresAt, setExpiresAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CreateResult | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          content,
          shareType,
          accessType,
          expiresAt: shareType === "TIME_BASED" ? new Date(expiresAt).toISOString() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create note.");
        return;
      }
      setResult(data);
    } finally {
      setLoading(false);
    }
  }

  if (result) {
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${result.shareLink.url}`
        : result.shareLink.url;

    return (
      <Card>
        <CardHeader>
          <CardTitle>Note created 🎉</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Share link</Label>
            <div className="flex gap-2">
              <Input readOnly value={fullUrl} />
              <Button
                type="button"
                variant="outline"
                onClick={() => navigator.clipboard.writeText(fullUrl)}
              >
                Copy
              </Button>
            </div>
          </div>

          {result.shareLink.accessKey && (
            <div>
              <Label>Access key (shown only once - save it now)</Label>
              <div className="flex gap-2">
                <Input readOnly value={result.shareLink.accessKey} className="font-mono" />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigator.clipboard.writeText(result.shareLink.accessKey!)}
                >
                  Copy
                </Button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Anyone opening the link will need this key to view the note. It cannot be
                retrieved again after you leave this page.
              </p>
            </div>
          )}

          <div className="text-sm text-muted-foreground">
            Share type: <strong>{result.shareLink.shareType}</strong> · Access:{" "}
            <strong>{result.shareLink.accessType}</strong>
            {result.shareLink.expiresAt && (
              <> · Expires: {new Date(result.shareLink.expiresAt).toLocaleString()}</>
            )}
          </div>

          <div className="flex gap-2">
            <Button onClick={() => router.push(`/notes/${result.note.id}`)}>
              View note
            </Button>
            <Button variant="outline" onClick={() => router.push("/")}>
              Back home
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New Note</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="title">Title</Label>
            <Input id="title" required value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          <div>
            <Label htmlFor="content">Content</Label>
            <Textarea
              id="content"
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="shareType">Share type</Label>
              <Select
                id="shareType"
                value={shareType}
                onChange={(e) => setShareType(e.target.value as "ONE_TIME" | "TIME_BASED")}
              >
                <option value="TIME_BASED">Time-based</option>
                <option value="ONE_TIME">One-time access</option>
              </Select>
            </div>

            <div>
              <Label htmlFor="accessType">Access type</Label>
              <Select
                id="accessType"
                value={accessType}
                onChange={(e) => setAccessType(e.target.value as "PUBLIC" | "PASSWORD")}
              >
                <option value="PUBLIC">Public</option>
                <option value="PASSWORD">Password-protected</option>
              </Select>
            </div>
          </div>

          {shareType === "TIME_BASED" && (
            <div>
              <Label htmlFor="expiresAt">Expires at</Label>
              <Input
                id="expiresAt"
                type="datetime-local"
                required
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
          )}

          {accessType === "PASSWORD" && (
            <p className="text-xs text-muted-foreground">
              A random access key will be generated automatically after you submit - you
              don&apos;t need to pick one.
            </p>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <Button type="submit" disabled={loading}>
            {loading ? "Creating..." : "Create note & generate link"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
