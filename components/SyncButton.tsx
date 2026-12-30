"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SyncButton({ userId }: { userId: string }) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const handleSync = async () => {
    setSyncing(true);
    setMessage(null);
    setIsError(false);

    try {
      const res = await fetch("/api/tournaments/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });

      const data = await res.json();

      if (!res.ok) {
        setIsError(true);
        setMessage(data.error || "Sync failed");
        return;
      }

      setMessage(`Synced ${data.synced ?? 0} tournament${data.synced === 1 ? "" : "s"}`);
      router.refresh();
    } catch {
      setIsError(true);
      setMessage("Network error while syncing");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      {message && (
        <span
          className={`text-xs font-medium ${
            isError
              ? "text-red-600 dark:text-red-400"
              : "text-emerald-600 dark:text-emerald-400"
          }`}
        >
          {message}
        </span>
      )}
      <button
        type="button"
        onClick={handleSync}
        disabled={syncing}
        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {syncing ? "Syncing..." : "Sync from Challonge"}
      </button>
    </div>
  );
}
