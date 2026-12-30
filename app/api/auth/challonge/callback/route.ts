import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// Admin client bypasses RLS to safely store server-only tokens
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");
  
  if (oauthError) {
    return NextResponse.json(
      { error: oauthError, description: errorDescription },
      { status: 400 }
    );
  }
  
  if (!code || !state) {
    return NextResponse.json(
      { error: "Missing code or state" },
      { status: 400 }
    );
  }
  const userId = req.nextUrl.searchParams.get('state');

  if (!code || !userId) {
    return NextResponse.json({ error: 'Missing code or state' }, { status: 400 });
  }

  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/challonge/callback`;

  const tokenRes = await fetch('https://api.challonge.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: process.env.CHALLONGE_CLIENT_ID!,
      client_secret: process.env.CHALLONGE_CLIENT_SECRET!,
      redirect_uri: redirectUri,
      code,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    return NextResponse.json({ error: 'Token exchange failed', details: errText }, { status: 500 });
  }

  const tokenData = await tokenRes.json();
  const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000).toISOString();

  await supabaseAdmin.from('challonge_tokens').upsert({
    user_id: userId,
    access_token: tokenData.access_token,
    refresh_token: tokenData.refresh_token,
    expires_at: expiresAt,
    scope: tokenData.scope,
    updated_at: new Date().toISOString(),
  });

  const { error: dbError } = await supabaseAdmin
    .from("challonge_tokens")
    .upsert(
      {
        user_id: userId, // check if your column is user_id or profile_id!
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        expires_at: new Date(Date.now() + tokenData.expires_in * 1000).toISOString(),
      },
      { onConflict: "user_id" }
    );
    
  if (dbError) {
    console.error("SUPABASE UPSERT ERROR:", dbError);
    return NextResponse.json(
      { error: "Failed to save Challonge token", details: dbError.message },
      { status: 500 }
    );
  }

  return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/?challonge=connected`);
}
