import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!
);

interface ChallongeTokenRow {
  user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
}

/**
 * Returns a valid Challonge OAuth access token for the given Supabase user ID.
 * Automatically refreshes and persists a new token if expired (or expiring within 60s).
 */
export async function getValidChallongeToken(userId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from("challonge_tokens")
    .select("user_id, access_token, refresh_token, expires_at")
    .eq("user_id", userId)
    .single<ChallongeTokenRow>();

  if (error || !data) {
    throw new Error(`No Challonge token found for user ${userId}`);
  }

  const expiresAtMs = new Date(data.expires_at).getTime();
  const isExpiringSoon = Date.now() >= expiresAtMs - 60_000;

  if (!isExpiringSoon) {
    return data.access_token;
  }

  // Token expired or expiring within 60 seconds — refresh it
  const tokenRes = await fetch("https://api.challonge.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: data.refresh_token,
      client_id: process.env.CHALLONGE_CLIENT_ID!,
      client_secret: process.env.CHALLONGE_CLIENT_SECRET!,
      redirect_uri: `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/challonge/callback`,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Failed to refresh Challonge token: ${errText}`);
  }

  const refreshed = await tokenRes.json();
  const newExpiresAt = new Date(
    Date.now() + refreshed.expires_in * 1000
  ).toISOString();

  const { error: updateError } = await supabaseAdmin
    .from("challonge_tokens")
    .update({
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token,
      expires_at: newExpiresAt,
    })
    .eq("user_id", userId);

  if (updateError) {
    throw new Error(`Failed to save refreshed token: ${updateError.message}`);
  }

  return refreshed.access_token;
}
