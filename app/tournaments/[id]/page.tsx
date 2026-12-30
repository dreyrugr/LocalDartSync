import { notFound } from "next/navigation";
import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import TournamentManager from "@/components/TournamentManager";

export default async function TournamentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const { data: tournament, error } = await supabaseAdmin
    .from("tournaments")
    .select("id, challonge_id, challonge_url, organizer_id, title, status, format")
    .eq("id", id)
    .single();

  if (error || !tournament) {
    notFound();
  }

  return (
    <main className="min-h-screen bg-zinc-50 py-8 dark:bg-zinc-950">
      <div className="mx-auto max-w-4xl px-6">
        <Link
          href="/"
          className="text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          ← Back to Tournaments
        </Link>
      </div>
      <TournamentManager tournament={tournament} />
    </main>
  );
}
