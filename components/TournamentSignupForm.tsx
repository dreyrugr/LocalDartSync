"use client";

import { useState, useTransition } from "react";
import { submitTournamentSignup } from "@/app/tournaments/[id]/actions";

interface TournamentSignupFormProps {
  tournamentId: string;
  initialName?: string;
  initialEmail?: string;
  initialWalkerEligible?: boolean;
  isLoggedIn?: boolean;
}

export function TournamentSignupForm({
  tournamentId,
  initialName = "",
  initialEmail = "",
  initialWalkerEligible = true,
  isLoggedIn = false,
}: TournamentSignupFormProps) {
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function handleSubmit(formData: FormData) {
    setStatus(null);
    startTransition(async () => {
      const result = await submitTournamentSignup(tournamentId, formData);
      if (result.success) {
        setStatus({ type: "success", text: result.message });
      } else if ("error" in result) {
        setStatus({ type: "error", text: result.error });
      }
    });
  }  

  return (
    <form
      action={handleSubmit}
      className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-5"
    >
      <div>
        <h2 className="text-lg font-semibold text-zinc-100">
          Tournament Sign-Up
        </h2>
        <p className="text-sm text-zinc-400">
          {isLoggedIn
            ? "Prefilled from your profile—confirm below to lock in your spot."
            : "No account required. Enter your name to join the roster."}
        </p>
      </div>

      <div>
        <label
          htmlFor="player_name"
          className="mb-1 block text-sm font-medium text-zinc-300"
        >
          Player Name <span className="text-red-400">*</span>
        </label>
        <input
          id="player_name"
          name="player_name"
          type="text"
          required
          defaultValue={initialName}
          placeholder="e.g. Mike S."
          className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-base text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div>
        <label
          htmlFor="email"
          className="mb-1 block text-sm font-medium text-zinc-300"
        >
          Email <span className="text-zinc-500">(optional — for partner &amp; bracket link)</span>
        </label>
        <input
          id="email"
          name="email"
          type="email"
          defaultValue={initialEmail}
          placeholder="you@example.com"
          className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-base text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
        <input
          id="do_not_want_walker"
          name="do_not_want_walker"
          type="checkbox"
          defaultChecked={!initialWalkerEligible}
          className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-800 accent-blue-500"
        />
        <span className="text-sm text-zinc-300">
          I do <strong className="text-zinc-100">NOT</strong> want to be a
          walker if we have an odd number of players.
        </span>
      </label>

      {status && (
        <div
          className={`rounded-lg px-3 py-2 text-sm ${
            status.type === "success"
              ? "border border-emerald-800 bg-emerald-950/60 text-emerald-300"
              : "border border-red-800 bg-red-950/60 text-red-300"
          }`}
        >
          {status.text}
        </div>
      )}

      <button
        type="submit"
        disabled={isPending}
        className="min-h-11 w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
      >
        {isPending ? "Signing up..." : "Sign Up to Play"}
      </button>
    </form>
  );
}
