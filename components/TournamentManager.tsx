"use client";

import { useMemo, useState } from "react";
import {
  generateRandomPairs,
  parsePlayerRoster,
  type PairingResult,
} from "@/lib/pairing";

interface Signup {
  id: string;
  player_name: string;
  email: string | null;
  walker_eligible: boolean;
  source: string;
  partner_name: string | null;
}

interface Tournament {
  id: string;
  challonge_id: string;
  challonge_url: string;
  organizer_id: string;
  title: string;
  status: string;
  format: string | null;
}

export default function TournamentManager({
  tournament,
  initialSignups = [],
}: {
  tournament: Tournament;
  initialSignups?: Signup[];
}) {
  const isCompleted = tournament.status === "completed";
  const challongeLink = `https://challonge.com/${tournament.challonge_url}`;
  const [rawRoster, setRawRoster] = useState("");
  const [preferredWalker, setPreferredWalker] = useState<string>("");
  const [result, setResult] = useState<PairingResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [pushErrors, setPushErrors] = useState<{ name: string; reason: string }[]>([]);

  const walkInPlayers = useMemo(() => parsePlayerRoster(rawRoster), [rawRoster]);

  // Combine online sign-ups + manual walk-ins (case-insensitive dedupe)
  const { players, nonWalkerNames } = useMemo(() => {
    const seen = new Set<string>();
    const combined: string[] = [];
    const noWalk = new Set<string>();

    for (const s of initialSignups) {
      const name = s.player_name.trim();
      const key = name.toLowerCase();
      if (name && !seen.has(key)) {
        seen.add(key);
        combined.push(name);
        if (!s.walker_eligible) noWalk.add(key);
      }
    }

    for (const name of walkInPlayers) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(name);
      }
    }

    return { players: combined, nonWalkerNames: noWalk };
  }, [initialSignups, walkInPlayers]);

  const walkerCandidates = useMemo(
    () => players.filter((p) => !nonWalkerNames.has(p.toLowerCase())),
    [players, nonWalkerNames]
  );

  const isOdd = players.length % 2 === 1;

  // Count raw non-empty entries so we can show how many duplicates were removed
  const rawEntryCount = useMemo(
    () =>
      rawRoster
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean).length,
    [rawRoster]
  );
  const duplicateCount = Math.max(0, rawEntryCount - players.length);

  const handleDrawPairs = () => {
    if (players.length < 2) return;
    const pairing = generateRandomPairs(
      players,
      isOdd && preferredWalker ? preferredWalker : null
    );
    setResult(pairing);
    setCopied(false);
    setPushStatus(null);
    setPushErrors([]);
  };

  const handleCopyForChallonge = async () => {
    if (!result) return;
    const lines = result.pairs.map((p) => p.displayName);
    if (result.walker) {
      lines.push(`${result.walker} (Walker)`);
    }
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const parseChallongeError = (raw?: string, status?: number): string => {
    if (!raw) return `HTTP ${status ?? "error"}`;
    try {
      const parsed = JSON.parse(raw);
      const detail =
        parsed?.errors?.[0]?.detail ??
        parsed?.errors?.[0]?.title ??
        parsed?.error;
      if (detail) return String(detail);
    } catch {
      // Fallback to raw text if not JSON
    }
    return raw.length > 120 ? `${raw.slice(0, 120)}…` : raw;
  };

  const handlePushToChallonge = async () => {
    if (!result || result.pairs.length === 0) return;
    setPushing(true);
    setPushStatus(null);
    setPushErrors([]);

    try {
      const payloadTeams = result.pairs.map((pair, idx) => ({
        name: pair.displayName,
        seed: idx + 1,
      }));

      const res = await fetch(`/api/tournaments/${tournament.id}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: tournament.organizer_id,
          teams: payloadTeams,
        }),
      });

      const data = await res.json();
      if (!res.ok && res.status !== 207) {
        setPushStatus(data.error || "Failed to push teams");
        return;
      }

      if (res.status === 207 && Array.isArray(data.results)) {
        const failed = data.results
          .filter((r: { ok: boolean }) => !r.ok)
          .map((r: { name: string; status: number; error?: string }) => ({
            name: r.name,
            reason: parseChallongeError(r.error, r.status),
          }));
        setPushErrors(failed);
        setPushStatus(data.error);
        return;
      }

      setPushStatus(`Pushed ${data.pushed} teams to Challonge`);
    } catch {
      setPushStatus("Network error pushing to Challonge");
    } finally {
      setPushing(false);
    }
  };
  const [clearing, setClearing] = useState(false);

  const handleClearChallonge = async () => {
    const confirmed = window.confirm(
      `Remove ALL teams currently listed in "${tournament.title}" on Challonge?`
    );
    if (!confirmed) return;
  
    setClearing(true);
    setPushStatus(null);
    setPushErrors([]);
  
    try {
      const res = await fetch(`/api/tournaments/${tournament.id}/participants`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: tournament.organizer_id }),
      });
  
      const data = await res.json();
      if (!res.ok && res.status !== 207) {
        setPushStatus(data.error || "Failed to clear teams on Challonge");
        return;
      }
  
      setPushStatus(
        data.deleted === 0
          ? "Challonge participant list is already empty"
          : `Cleared ${data.deleted} teams from Challonge`
      );
    } catch {
      setPushStatus("Network error clearing teams on Challonge");
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 overflow-x-hidden p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4 dark:border-zinc-800">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight">
            {tournament.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-zinc-500">
            <span className="rounded bg-zinc-900 px-2 py-0.5 font-medium capitalize dark:bg-zinc-800">
              {tournament.status.replace("_", " ")}
            </span>
            {tournament.format && (
              <span className="rounded bg-zinc-900 px-2 py-0.5 font-medium capitalize dark:bg-zinc-800">
                {tournament.format.replace("_", " ")}
              </span>
            )}
            <a
              href={challongeLink}
              target="_blank"
              rel="noreferrer"
              className="whitespace-nowrap text-blue-600 hover:underline dark:text-blue-400"
            >
              Open on Challonge →
            </a>
          </div>
        </div>
      </div>

      {isCompleted ? (
        <section className="rounded-xl border p-6 text-center shadow-sm sm:p-8 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-lg font-semibold">Tournament Completed</h2>
          <p className="mt-2 text-sm text-zinc-500">
            This tournament has wrapped up and is no longer accepting walk-ins.
            View the final bracket and match stats on Challonge.
          </p>
          <a
            href={challongeLink}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 sm:w-auto"
          >
            View Final Results &amp; Stats →
          </a>
        </section>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {/* Left: Walk-In Roster Input */}
          <section className="space-y-4 rounded-xl border p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Walk-In Roster</h2>
              <span className="shrink-0 text-sm font-medium text-zinc-600 dark:text-zinc-400">
                {players.length} {players.length === 1 ? "player" : "players"}
              </span>
            </div>

            {initialSignups.length > 0 && (
              <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                <p className="text-xs font-medium text-zinc-400">
                  Online Sign-Ups ({initialSignups.length})
                </p>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
                  {initialSignups.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-zinc-200">{s.player_name}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {s.email && (
                          <span className="max-w-[140px] truncate text-zinc-500">
                            {s.email}
                          </span>
                        )}
                        {!s.walker_eligible && (
                          <span className="rounded bg-amber-950/70 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            No Walk
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <textarea
              value={rawRoster}
              onChange={(e) => setRawRoster(e.target.value)}
              rows={10}
              placeholder={
                "Paste or type player names (one per line or comma-separated)\n\ne.g.\nAlex\nJordan\nSam\nTaylor\nCasey"
              }
              className="w-full rounded-lg border border-zinc-300 bg-transparent p-3 text-base focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:text-sm dark:border-zinc-700"
            />

            {duplicateCount > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {duplicateCount} duplicate{" "}
                {duplicateCount === 1 ? "name" : "names"} automatically ignored.
              </p>
            )}

            {/* Optional Walker Lock */}
            {isOdd && players.length >= 3 && (
              {walkerCandidates.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              <div className="space-y-1.5 rounded-lg p-3 dark:bg-amber-950/30">
                <label
                  htmlFor="walker-select"
                  className="block text-xs font-medium text-amber-800 dark:text-amber-300"
                >
                  Odd player count ({players.length}) — Choose a walker or leave
                  random:
                </label>
                <select
                  id="walker-select"
                  value={preferredWalker}
                  onChange={(e) => setPreferredWalker(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-base sm:min-h-10 sm:text-sm dark:border-amber-800 dark:bg-zinc-900"
                >
                  <option value="">🎲 Pick walker randomly</option>
                  {players.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleDrawPairs}
              disabled={players.length < 2}
              className="min-h-11 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {result ? "Re-Draw Random Pairs" : "Draw Random Pairs"}
            </button>
          </section>

          {/* Right: Generated Pairs */}
          <section className="space-y-4 rounded-xl border p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Generated Teams</h2>
              {result && (
                <button
                  type="button"
                  onClick={handleCopyForChallonge}
                  className="min-h-9 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-900 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  {copied ? "Copied!" : "Copy List"}
                </button>
              )}
            </div>

            {!result ? (
              <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 sm:h-64 dark:border-zinc-700">
                Add at least 2 players and click &ldquo;Draw Random Pairs&rdquo;
                to generate teams.
              </div>
            ) : (
              <div className="space-y-3">
                <ul className="divide-y divide-zinc-200 rounded-lg border dark:divide-zinc-800 dark:border-zinc-800">
                  {result.pairs.map((pair, idx) => (
                    <li
                      key={pair.id}
                      className="flex min-w-0 items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <span className="shrink-0 font-medium text-zinc-400">
                        Team {idx + 1}
                      </span>
                      <span className="min-w-0 break-words text-right font-semibold">
                        {pair.displayName}
                      </span>
                    </li>
                  ))}
                </ul>

                {result.walker && (
                  <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-amber-300 px-3.5 py-2.5 text-sm dark:border-amber-800 dark:bg-amber-950/30">
                    <span className="shrink-0 font-medium text-amber-800 dark:text-amber-300">
                      Walker
                    </span>
                    <span className="min-w-0 break-words text-right font-semibold text-amber-900 dark:text-amber-100">
                      {result.walker}
                    </span>
                  </div>
                )}

                <p className="text-xs text-zinc-500">
                  {result.pairs.length} teams generated from{" "}
                  {result.totalPlayers} players
                  {result.walker ? " (plus 1 walker)." : "."}
                </p>
              </div>
            )}

            <div className="mt-4 space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={handlePushToChallonge}
                  disabled={pushing || !result || result.pairs.length === 0}
                  className="min-h-11 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  {pushing ? "Pushing to Challonge..." : "Push Teams to Challonge"}
                </button>
                {pushStatus && (
                  <p
                    className={`text-xs font-medium ${
                      pushErrors.length > 0
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    }`}
                  >
                    {pushStatus}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleClearChallonge}
                  disabled={clearing || pushing}
                  className="min-h-11 w-full rounded-lg border border-red-300 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto dark:border-red-900 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  {clearing ? "Clearing..." : "Clear Teams"}
                </button>
              </div>

              {pushErrors.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-amber-300 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  {pushErrors.map((err) => (
                    <li key={err.name} className="break-words">
                      <span className="font-semibold">{err.name}:</span>{" "}
                      {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
