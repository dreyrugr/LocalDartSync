"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server"; // adjust import to your server client path

export type SignupResult =
  | { success: true; message: string }
  | { success: false; error: string };

export async function submitTournamentSignup(
  tournamentId: string,
  formData: FormData
): Promise<SignupResult> {
  const playerName = String(formData.get("player_name") ?? "").trim();
  const rawEmail = String(formData.get("email") ?? "").trim();
  const doNotWantWalker = formData.get("do_not_want_walker") === "on";

  if (!playerName) {
    return { success: false, error: "Please enter a player name." };
  }

  const supabase = await createClient();

  // Check if the user is logged in (optional—guests are allowed)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const email = rawEmail || user?.email || null;

  const { error } = await supabase.from("tournament_signups").insert({
    tournament_id: tournamentId,
    user_id: user?.id ?? null,
    player_name: playerName,
    email,
    walker_eligible: !doNotWantWalker,
    source: "self",
  });

  if (error) {
    // 23505 = unique_violation on (tournament_id, lower(trim(player_name)))
    if (error.code === "23505") {
      return {
        success: false,
        error: `"${playerName}" is already signed up for this tournament.`,
      };
    }
    // 42501 = RLS rejected insert (most likely tournament status !== 'open')
    if (error.code === "42501") {
      return {
        success: false,
        error: "Sign-ups are currently closed for this tournament.",
      };
    }
    return { success: false, error: error.message };
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  return {
    success: true,
    message: `You're signed up as ${playerName}!`,
  };
}
