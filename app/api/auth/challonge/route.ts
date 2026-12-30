import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get('userId') ?? '';
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/challonge/callback`;

  const scopes = [
    "me",
    "tournaments:read",
    "tournaments:write",
    "matches:read",
    "matches:write",
    "participants:read",
    "participants:write",
    "communities:manage",
  ].join(" ");
  const params = new URLSearchParams({
    client_id: process.env.CHALLONGE_CLIENT_ID!,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes,
    state: userId, // Pair this with an HttpOnly CSRF cookie in production
  });

  return NextResponse.redirect(
    `https://api.challonge.com/oauth/authorize?${params.toString()}`
  );
}
