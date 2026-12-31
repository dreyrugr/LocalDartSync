"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabaseServer";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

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

  // 1. Check tournament exists and is open (using supabaseAdmin so RLS doesn't block guests)
  const { data: tournament, error: tournamentError } = await supabaseAdmin
    .from("tournaments")
    .select("id, status")
    .eq("id", tournamentId)
    .single();

  if (tournamentError || !tournament) {
    return { success: false, error: "Tournament not found." };
  }

  if (tournament.status !== "open") {
    return {
      success: false,
      error: `Sign-ups are currently closed (status: ${tournament.status}).`,
    };
  }

  // 2. Check if the user is logged in (optional—guests are allowed)
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const email = rawEmail || user?.email || null;

  // 3. Insert using supabaseAdmin so RLS doesn't reject valid guest/player sign-ups
  const { error } = await supabaseAdmin.from("tournament_signups").insert({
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
    return { success: false, error: error.message };
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  return {
    success: true,
    message: `You're signed up as ${playerName}!`,
  };
}
