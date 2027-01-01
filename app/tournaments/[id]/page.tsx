export const dynamic = "force-dynamic";
import { notFound } from "next/navigation";
import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createClient } from "@/lib/supabaseServer";
import TournamentManager from "@/components/TournamentManager";
import { TournamentSignupForm } from "@/components/TournamentSignupForm";
// import { OrganizerTournamentPanel } from "@/components/OrganizerTournamentPanel";

export default async function TournamentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // 1. Fetch tournament (public info)
  const { data: tournament, error } = await supabaseAdmin
    .from("tournaments")
    .select("id, challonge_id, challonge_url, organizer_id, title, status, format")
    .eq("id", id)
    .single();

  if (error || !tournament) {
    notFound();
  }

  // 2. Check logged-in user via cookie-aware server client
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let profile: {
    display_name: string;
    default_walker_eligible: boolean;
    role: string;
  } | null = null;

  if (user) {
    const { data, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("display_name, default_walker_eligible, role")
      .eq("id", user.id)
      .single();

    if (profileError) {
      console.log("[TournamentPage profileError]", profileError);
    }
    profile = data;
  }

  // 3. Evaluate role AFTER profile is loaded
  const isStaff = ["organizer", "admin"].includes(profile?.role ?? "");
  console.log("[TournamentPage auth]", {
    userId: user?.id ?? null,
    email: user?.email ?? null,
    role: profile?.role ?? null,
    isStaff,
  });

  // 4. Only query full signups (with emails) for organizer/admin
  let signups: {
    id: string;
    player_name: string;
    email: string | null;
    walker_eligible: boolean;
    source: string;
    partner_name: string | null;
  }[] = [];

  if (isStaff) {
    const { data } = await supabaseAdmin
      .from("tournament_signups")
      .select("id, player_name, email, walker_eligible, source, partner_name")
      .eq("tournament_id", tournament.id)
      .order("created_at", { ascending: true });
    signups = data ?? [];
  }

  return (
    <main className="min-h-screen bg-zinc-950 py-8 text-zinc-100">
      <div className="mx-auto max-w-4xl space-y-6 px-6">
        <Link
          href="/"
          className="inline-block text-sm font-medium text-zinc-400 hover:text-zinc-100"
        >
          ← Back to Tournaments
        </Link>

        {isStaff ? (
          // Swap in <OrganizerTournamentPanel ... /> once created,
          // or pass signups={signups} into <TournamentManager />
          <TournamentManager tournament={tournament} initialSignups={signups} />
        ) : tournament.status === "open" ? (
          <TournamentSignupForm
            tournamentId={tournament.id}
            isLoggedIn={Boolean(user)}
            initialName={profile?.display_name ?? ""}
            initialEmail={user?.email ?? ""}
            initialWalkerEligible={profile?.default_walker_eligible ?? true}
          />
        ) : (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 text-sm text-zinc-400">
            Sign-ups are closed for this tournament.
          </div>
        )}
      </div>
    </main>
  );
}
