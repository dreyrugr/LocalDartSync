"use client";

import { useMemo, useState } from "react";
import { generateRandomPairs, type PairingResult } from "@/lib/pairing";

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

type RosterPlayer = {
  id: string;
  player_name: string;
  email?: string | null;
  walker_eligible: boolean;
  source: "self" | "manual" | "bulk";
};

function normalizeSource(source: string): RosterPlayer["source"] {
  if (source === "manual" || source === "bulk") return source;
  return "self";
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

  const [roster, setRoster] = useState<RosterPlayer[]>(() => {
    const seen = new Set<string>();
    const initial: RosterPlayer[] = [];
    for (const s of initialSignups) {
      const name = s.player_name.trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      initial.push({
        id: s.id,
        player_name: name,
        email: s.email,
        walker_eligible: s.walker_eligible,
        source: normalizeSource(s.source),
      });
    }
    return initial;
  });

  const [bulkText, setBulkText] = useState("");
  const [singleName, setSingleName] = useState("");
  const [preferredWalker, setPreferredWalker] = useState<string>("");
  const [result, setResult] = useState<PairingResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [pushErrors, setPushErrors] = useState<{ name: string; reason: string }[]>([]);

  const hasPendingBulkText = bulkText.trim().length > 0;

  const trimmedNames = useMemo(
    () => roster.map((p) => p.player_name.trim()).filter(Boolean),
    [roster]
  );

  const nonWalkerNames = useMemo(() => {
    const set = new Set<string>();
    for (const p of roster) {
      const name = p.player_name.trim();
      if (name && !p.walker_eligible) set.add(name.toLowerCase());
    }
    return set;
  }, [roster]);

  const walkerCandidates = useMemo(
    () => trimmedNames.filter((name) => !nonWalkerNames.has(name.toLowerCase())),
    [trimmedNames, nonWalkerNames]
  );

  const isOdd = trimmedNames.length % 2 === 1;

  const appendNamesToRoster = (rawNames: string[], source: "manual" | "bulk") => {
    const cleaned = rawNames.map((n) => n.trim()).filter(Boolean);
    if (cleaned.length === 0) return;

    setRoster((prev) => {
      const existing = new Set(prev.map((p) => p.player_name.trim().toLowerCase()));
      const additions: RosterPlayer[] = [];

      for (const name of cleaned) {
        const key = name.toLowerCase();
        if (existing.has(key)) continue;
        existing.add(key);
        additions.push({
          id: crypto.randomUUID(),
          player_name: name,
          walker_eligible: true,
          source,
        });
      }

      return [...prev, ...additions];
    });

    setResult(null);
    setPushStatus(null);
    setPushErrors([]);
  };

  const handleAddBulkToRoster = () => {
    const incoming = bulkText.split(/[\n,]+/);
    appendNamesToRoster(incoming, "bulk");
    setBulkText("");
  };

  const handleAddSingleToRoster = () => {
    if (!singleName.trim()) return;
    appendNamesToRoster([singleName], "manual");
    setSingleName("");
  };

  const handleUpdatePlayerName = (id: string, nextName: string) => {
    setRoster((prev) =>
      prev.map((p) => (p.id === id ? { ...p, player_name: nextName } : p))
    );
    setResult(null);
  };

  const handleToggleWalker = (id: string) => {
    setRoster((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, walker_eligible: !p.walker_eligible } : p
      )
    );
  };

  const handleRemovePlayer = (id: string) => {
    setRoster((prev) => prev.filter((p) => p.id !== id));
    setResult(null);
  };

  const handleDrawPairs = () => {
    if (hasPendingBulkText || trimmedNames.length < 2) return;
    const pairing = generateRandomPairs(
      trimmedNames,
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

  const submitParticipants = async (
    payloadTeams: { name: string; seed: number }[],
    label: "teams" | "singles"
  ) => {
    setPushing(true);
    setPushStatus(null);
    setPushErrors([]);

    try {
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
        setPushStatus(data.error || `Failed to push ${label}`);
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

      setPushStatus(`Pushed ${data.pushed} ${label} to Challonge`);
    } catch {
      setPushStatus("Network error pushing to Challonge");
    } finally {
      setPushing(false);
    }
  };

  const handlePushTeamsToChallonge = async () => {
    if (!result || result.pairs.length === 0) return;
    const payloadTeams = result.pairs.map((pair, idx) => ({
      name: pair.displayName,
      seed: idx + 1,
    }));
    await submitParticipants(payloadTeams, "teams");
  };

  const handlePushSinglesToChallonge = async () => {
    if (hasPendingBulkText || trimmedNames.length === 0) return;
    const payloadSingles = trimmedNames.map((name, idx) => ({
      name,
      seed: idx + 1,
    }));
    await submitParticipants(payloadSingles, "singles");
  };

  const handleClearChallonge = async () => {
    const confirmed = window.confirm(
      `Remove ALL participants currently listed in "${tournament.title}" on Challonge?`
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
        setPushStatus(data.error || "Failed to clear participants on Challonge");
        return;
      }

      setPushStatus(
        data.deleted === 0
          ? "Challonge participant list is already empty"
          : `Cleared ${data.deleted} participants from Challonge`
      );
    } catch {
      setPushStatus("Network error clearing participants on Challonge");
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 overflow-x-hidden p-4 sm:p-6">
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
        <div className="space-y-6">
          {/* Step 1: Add Players (Bulk Textarea + Single Add) */}
          <section className="space-y-4 rounded-xl border p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">1. Add Players to Roster</h2>
              {hasPendingBulkText && (
                <span className="rounded bg-amber-950/60 px-2 py-0.5 text-xs font-medium text-amber-300">
                  Unsaved names in text area
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={singleName}
                onChange={(e) => setSingleName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSingleToRoster();
                  }
                }}
                placeholder="Add single player name..."
                className="min-h-11 flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 text-sm dark:border-zinc-700"
              />
              <button
                type="button"
                onClick={handleAddSingleToRoster}
                disabled={!singleName.trim()}
                className="min-h-11 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                Add Player
              </button>
            </div>

            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={5}
              placeholder={
                "Paste walk-in names (one per line or comma-separated) and save them into the roster below..."
              }
              className="w-full rounded-lg border border-zinc-300 bg-transparent p-3 text-base focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:text-sm dark:border-zinc-700"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddBulkToRoster}
                disabled={!hasPendingBulkText}
                className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Save Text Area to Roster
              </button>
              {hasPendingBulkText && (
                <button
                  type="button"
                  onClick={() => setBulkText("")}
                  className="min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-900 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  Discard Text
                </button>
              )}
            </div>
          </section>

          {/* Step 2: Editable Unified Roster */}
          <section className="space-y-4 rounded-xl border p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">
                2. Review &amp; Edit Roster ({trimmedNames.length})
              </h2>
              {roster.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRoster([]);
                    setResult(null);
                  }}
                  className="text-xs font-medium text-red-400 hover:underline"
                >
                  Clear All
                </button>
              )}
            </div>

            {roster.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-700 p-6 text-center text-sm text-zinc-500">
                No players in the roster yet. Add a player or save text area
                names above.
              </p>
            ) : (
              <ul className="max-h-80 divide-y divide-zinc-800 overflow-y-auto rounded-lg border border-zinc-800">
                {roster.map((player, idx) => (
                  <li
                    key={player.id}
                    className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm sm:flex-nowrap"
                  >
                    <span className="w-6 shrink-0 text-xs text-zinc-500">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={player.player_name}
                      onChange={(e) =>
                        handleUpdatePlayerName(player.id, e.target.value)
                      }
                      aria-label={`Player ${idx + 1} name`}
                      className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100"
                    />
                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={player.walker_eligible}
                        onChange={() => handleToggleWalker(player.id)}
                      />
                      Walker OK
                    </label>
                    <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                      {player.source}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemovePlayer(player.id)}
                      className="shrink-0 rounded px-2 py-1 text-xs font-medium text-red-400 hover:bg-red-950/40"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* Step 3: Finalize Format (Singles vs Random Pairs) */}
            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <h3 className="text-sm font-semibold text-zinc-200">
                3. Finalize Format
              </h3>

              {isOdd && trimmedNames.length >= 3 && (
                <div className="space-y-1.5 rounded-lg border border-amber-800 bg-amber-950/30 p-3">
                  <label
                    htmlFor="walker-select"
                    className="block text-xs font-medium text-amber-300"
                  >
                    Odd player count ({trimmedNames.length}) — Choose a walker for
                    pairs or leave random:
                  </label>
                  <select
                    id="walker-select"
                    value={preferredWalker}
                    onChange={(e) => setPreferredWalker(e.target.value)}
                    className="min-h-10 w-full rounded-md border border-amber-800 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-100"
                  >
                    <option value="">🎲 Pick walker randomly</option>
                    {walkerCandidates.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <button
                  type="button"
                  onClick={handlePushSinglesToChallonge}
                  disabled={
                    pushing || clearing || hasPendingBulkText || trimmedNames.length === 0
                  }
                  className="min-h-11 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pushing
                    ? "Pushing..."
                    : `Push Singles to Challonge (${trimmedNames.length})`}
                </button>

                <button
                  type="button"
                  onClick={handleDrawPairs}
                  disabled={
                    pushing || clearing || hasPendingBulkText || trimmedNames.length < 2
                  }
                  className="min-h-11 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {result ? "Re-Draw Random Pairs" : "Draw Random Pairs"}
                </button>

                <button
                  type="button"
                  onClick={handleClearChallonge}
                  disabled={clearing || pushing}
                  className="min-h-11 rounded-lg border border-red-900 bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-red-400 transition hover:bg-red-950/30 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto"
                >
                  {clearing ? "Clearing..." : "Clear Bracket"}
                </button>
              </div>

              {hasPendingBulkText && (
                <p className="text-xs text-amber-400">
                  Save or discard the names in the text area before pushing
                  singles or drawing pairs.
                </p>
              )}
            </div>
          </section>

          {/* Generated Pairs Preview (Only shown after Draw Random Pairs) */}
          {result && (
            <section className="space-y-4 rounded-xl border p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Generated Teams</h2>
                <button
                  type="button"
                  onClick={handleCopyForChallonge}
                  className="min-h-9 rounded-md border border-zinc-700 px-3 py-1.5 text-xs font-medium hover:bg-zinc-800"
                >
                  {copied ? "Copied!" : "Copy List"}
                </button>
              </div>

              <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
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
                <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-amber-800 bg-amber-950/30 px-3.5 py-2.5 text-sm">
                  <span className="shrink-0 font-medium text-amber-300">
                    Walker
                  </span>
                  <span className="min-w-0 break-words text-right font-semibold text-amber-100">
                    {result.walker}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-zinc-500">
                  {result.pairs.length} teams generated from {result.totalPlayers}{" "}
                  players{result.walker ? " (plus 1 walker)." : "."}
                </p>
                <button
                  type="button"
                  onClick={handlePushTeamsToChallonge}
                  disabled={pushing || clearing || result.pairs.length === 0}
                  className="min-h-11 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pushing
                    ? "Pushing Teams..."
                    : `Push Teams to Challonge (${result.pairs.length})`}
                </button>
              </div>
            </section>
          )}

          {/* Status & Partial Failure Output */}
          {pushStatus && (
            <p
              className={`text-xs font-medium ${
                pushErrors.length > 0 ? "text-amber-400" : "text-emerald-400"
              }`}
            >
              {pushStatus}
            </p>
          )}

          {pushErrors.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-amber-800 bg-amber-950/30 p-3 text-xs text-amber-200">
              {pushErrors.map((err) => (
                <li key={err.name} className="break-words">
                  <span className="font-semibold">{err.name}:</span> {err.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
