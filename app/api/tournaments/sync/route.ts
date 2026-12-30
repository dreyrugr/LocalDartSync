import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getValidChallongeToken } from "@/lib/challonge";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!
);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const userId = body.userId as string | undefined;

    if (!userId) {
      return NextResponse.json(
        { error: "Missing userId in request body" },
        { status: 400 }
      );
    }

    const accessToken = await getValidChallongeToken(userId);

    // 1. Build the URL WITH community_id BEFORE calling fetch()
    const communityId =
      body.communityId ?? process.env.CHALLONGE_COMMUNITY_ID ?? null;

    const url = new URL("https://api.challonge.com/v2.1/tournaments.json");
    if (communityId) {
      url.searchParams.set("community_id", communityId);
    }

    // 2. Fetch tournaments from Challonge v2.1
    const challongeRes = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Authorization-Type": "v2",
        Accept: "application/json",
        "Content-Type": "application/vnd.api+json",
      },
    });

    if (!challongeRes.ok) {
      const errorText = await challongeRes.text();
      return NextResponse.json(
        { error: "Challonge API error", details: errorText },
        { status: challongeRes.status }
      );
    }

    const json = await challongeRes.json();
    const rawTournaments = json.data ?? [];

    // 3. Log rawTournaments (so we can see the exact archived field shape)
    console.log(
      "RAW CHALLONGE TOURNAMENTS:",
      JSON.stringify(rawTournaments, null, 2)
    );

    const activeTournaments = rawTournaments.filter((t: any) => {
      const state = t.attributes?.state?.toLowerCase();
      const isArchived =
        Boolean(t.attributes?.archived) ||
        Boolean(t.attributes?.archived_at) ||
        state === "archived";
      return !isArchived;
    });

    const mapFormat = (tournamentType?: string): string | null => {
      if (!tournamentType) return null;
      const lower = tournamentType.toLowerCase();
      if (lower.includes("double")) return "double_elim";
      if (lower.includes("single")) return "single_elim";
      return null;
    };

    const mapStatus = (state?: string): string => {
      switch (state?.toLowerCase()) {
        case "underway":
        case "group_stages_underway":
        case "awaiting_review":
        case "in_progress":
          return "in_progress";
        case "complete":
        case "completed":
          return "completed";
        case "pending":
        case "open":
        default:
          return "open";
      }
    };

    const rowsToUpsert = activeTournaments.map((t: any) => ({
      challonge_id: t.id,
      challonge_url: t.attributes.url,
      community_id: t.attributes.community_id ?? communityId ?? null,
      title: t.attributes.name,
      status: mapStatus(t.attributes.state),
      organizer_id: userId,
      format: mapFormat(t.attributes.tournament_type),
      start_time: t.attributes.start_at ?? null,
      synced_at: new Date().toISOString(),
    }));

    if (rowsToUpsert.length > 0) {
      const { error: upsertError } = await supabaseAdmin
        .from("tournaments")
        .upsert(rowsToUpsert, { onConflict: "challonge_id" });

      if (upsertError) {
        return NextResponse.json(
          {
            error: "Failed to save tournaments to Supabase",
            details: upsertError.message,
          },
          { status: 500 }
        );
      }

      // Remove tournaments no longer returned by Challonge (e.g., archived or deleted)
      const activeIds = rowsToUpsert.map((r: any) => r.challonge_id);
      await supabaseAdmin
        .from("tournaments")
        .delete()
        .eq("organizer_id", userId)
        .not("challonge_id", "in", `(${activeIds.join(",")})`);
    }

    return NextResponse.json({
      synced: rowsToUpsert.length,
      tournaments: rowsToUpsert,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
