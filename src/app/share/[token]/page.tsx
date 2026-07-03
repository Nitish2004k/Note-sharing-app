"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

type ViewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "needs_password"; title: string }
  | { status: "unlocked"; title: string; content: string };

export default function SharePage() {
  const params = useParams<{ token: string }>();
  const [state, setState] = useState<ViewState>({ status: "loading" });
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Guards against React 18 dev-mode StrictMode double-invoking effects,
  // which would otherwise fire this GET (and burn a one-time PUBLIC link)
  // twice on a single page load.
  const hasFetchedRef = useRef(false);

  useEffect(() => {
    if (hasFetchedRef.current) return;
    hasFetchedRef.current = true;

    async function load() {
      try {
        const res = await fetch(`/api/share/${params.token}`);
        const data = await res.json();
        if (!res.ok) {
          setState({ status: "error", message: data.error ?? "This link is invalid." });
          return;
        }
        if (data.requiresPassword) {
          setState({ status: "needs_password", title: data.title });
        } else {
          setState({ status: "unlocked", title: data.note.title, content: data.note.content });
        }
      } catch {
        setState({ status: "error", message: "Something went wrong loading this link." });
      }
    }
    load();
  }, [params.token]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlockError(null);
    setUnlocking(true);
    try {
      const res = await fetch(`/api/share/${params.token}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUnlockError(data.error ?? "Failed to unlock.");
        return;
      }
      setState({ status: "unlocked", title: data.note.title, content: data.note.content });
    } finally {
      setUnlocking(false);
    }
  }

  if (state.status === "loading") {
    return <p className="text-center text-muted-foreground py-16">Loading...</p>;
  }

  if (state.status === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Unable to open this link</CardTitle>
          <CardDescription>{state.message}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (state.status === "needs_password") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{state.title}</CardTitle>
          <CardDescription>This note is password-protected.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <Label htmlFor="password">Access key</Label>
              <Input
                id="password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="e.g. 8K3P-Q7RT"
              />
            </div>
            {unlockError && <p className="text-sm text-destructive">{unlockError}</p>}
            <Button type="submit" disabled={unlocking || !password}>
              {unlocking ? "Checking..." : "Unlock"}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{state.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="whitespace-pre-wrap text-sm">{state.content}</p>
      </CardContent>
    </Card>
  );
}
