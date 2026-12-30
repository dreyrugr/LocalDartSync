import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getValidChallongeToken } from "@/lib/challonge";

interface TeamPayload {
  name: string;
  seed?: number;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const userId = body.userId as string | undefined;
    const teams = (body.teams ?? []) as TeamPayload[];

    if (!userId) {
      return NextResponse.json(
        { error: "Missing userId in request body" },
        { status: 400 }
      );
    }

    if (!Array.isArray(teams) || teams.length === 0) {
      return NextResponse.json(
        { error: "No teams provided to push to Challonge" },
        { status: 400 }
      );
    }

    const { data: tournament, error: dbError } = await supabaseAdmin
      .from("tournaments")
      .select("id, challonge_id, community_id, status")
      .eq("id", id)
      .single();

    if (dbError || !tournament) {
      return NextResponse.json(
        { error: "Tournament not found" },
        { status: 404 }
      );
    }

    if (tournament.status === "completed") {
      return NextResponse.json(
        { error: "Cannot push participants to a completed tournament" },
        { status: 409 }
      );
    }

    const accessToken = await getValidChallongeToken(userId);

    const baseUrl = `https://api.challonge.com/v2.1/tournaments/${tournament.challonge_id}/participants.json`;
    const url = new URL(baseUrl);
    if (tournament.community_id) {
      url.searchParams.set("community_id", tournament.community_id);
    }

    const results: { name: string; ok: boolean; status: number; error?: string }[] =
      [];

    for (let i = 0; i < teams.length; i++) {
      const team = teams[i];
      const res = await fetch(url.toString(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Authorization-Type": "v2",
          Accept: "application/json",
          "Content-Type": "application/vnd.api+json",
        },
        body: JSON.stringify({
          data: {
            type: "participants",
            attributes: {
              name: team.name,
              seed: team.seed ?? i + 1,
            },
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        results.push({
          name: team.name,
          ok: false,
          status: res.status,
          error: errText,
        });
      } else {
        results.push({ name: team.name, ok: true, status: res.status });
      }
    }

    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) {
      return NextResponse.json(
        {
          error: `Pushed ${results.length - failed.length} of ${results.length} teams`,
          results,
        },
        { status: 207 }
      );
    }

    return NextResponse.json({
      pushed: results.length,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));

    const { data: tournament, error: dbError } = await supabaseAdmin
      .from("tournaments")
      .select("id, challonge_id, community_id, organizer_id, status")
      .eq("id", id)
      .single();

    if (dbError || !tournament) {
      return NextResponse.json(
        { error: "Tournament not found" },
        { status: 404 }
      );
    }

    if (tournament.status === "completed") {
      return NextResponse.json(
        { error: "Cannot clear participants from a completed tournament" },
        { status: 409 }
      );
    }

    const userId =
      (typeof body.userId === "string" && body.userId.trim()) ||
      tournament.organizer_id;

    if (!userId) {
      return NextResponse.json(
        { error: "Missing userId and no organizer_id on tournament" },
        { status: 400 }
      );
    }

    const accessToken = await getValidChallongeToken(userId);

    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Authorization-Type": "v2",
      Accept: "application/json",
      "Content-Type": "application/vnd.api+json",
    };

    // 1. Fetch all current participants on Challonge
    const listUrl = new URL(
      `https://api.challonge.com/v2.1/tournaments/${tournament.challonge_id}/participants.json`
    );
    if (tournament.community_id) {
      listUrl.searchParams.set("community_id", tournament.community_id);
    }

    const listRes = await fetch(listUrl.toString(), { headers });
    if (!listRes.ok) {
      const errText = await listRes.text();
      return NextResponse.json(
        { error: "Failed to fetch participants from Challonge", details: errText },
        { status: listRes.status }
      );
    }

    const listJson = await listRes.json();
    const participants: { id: string }[] = listJson?.data ?? [];

    if (participants.length === 0) {
      return NextResponse.json({ deleted: 0, message: "No participants to clear" });
    }

    // 2. Delete each participant
    let deleted = 0;
    const failed: { id: string; status: number }[] = [];

    for (const p of participants) {
      const delUrl = new URL(
        `https://api.challonge.com/v2.1/tournaments/${tournament.challonge_id}/participants/${p.id}.json`
      );
      if (tournament.community_id) {
        delUrl.searchParams.set("community_id", tournament.community_id);
      }

      const delRes = await fetch(delUrl.toString(), {
        method: "DELETE",
        headers,
      });

      if (delRes.ok) {
        deleted++;
      } else {
        failed.push({ id: p.id, status: delRes.status });
      }
    }

    if (failed.length > 0) {
      return NextResponse.json(
        {
          error: `Cleared ${deleted} of ${participants.length} teams`,
          deleted,
          failed,
        },
        { status: 207 }
      );
    }

    return NextResponse.json({ deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
