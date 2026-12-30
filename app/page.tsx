import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import SyncButton from "@/components/SyncButton";

export const dynamic = "force-dynamic";

const DEFAULT_USER_ID = "72b3ab51-47c8-406e-93eb-7aeb82d36acf";

const STATUS_STYLES: Record<string, string> = {
  open: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  in_progress:
    "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  completed: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

export default async function HomePage() {
  const { data: tournaments, error } = await supabaseAdmin
    .from("tournaments")
    .select(
      "id, challonge_id, challonge_url, title, status, format, start_time, synced_at"
    )
    .order("synced_at", { ascending: false });

  return (
    <main className="min-h-screen bg-zinc-50 py-10 dark:bg-zinc-950">
      <div className="mx-auto max-w-4xl space-y-6 px-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-5 dark:border-zinc-800">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">LocalDartSync</h1>
            <p className="mt-1 text-sm text-zinc-500">
              Select a tournament to manage walk-ins, draw random pairs, or view
              final results.
            </p>
          </div>
          <SyncButton userId={DEFAULT_USER_ID} />
        </header>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            Failed to load tournaments: {error.message}
          </div>
        )}

        {/* Tournament List */}
        {!tournaments || tournaments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
            <p className="text-sm text-zinc-500">
              No tournaments synced yet. Click{" "}
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                Sync from Challonge
              </span>{" "}
              to pull your active tournaments.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {tournaments.map((t) => {
              const statusClass =
                STATUS_STYLES[t.status] ?? STATUS_STYLES.completed;

              return (
                <Link
                  key={t.id}
                  href={`/tournaments/${t.id}`}
                  className="group flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:border-blue-500 hover:shadow dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-500"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-base font-semibold group-hover:text-blue-600 dark:group-hover:text-blue-400">
                        {t.title}
                      </h2>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusClass}`}
                      >
                        {t.status.replace("_", " ")}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      {t.format && (
                        <span className="rounded bg-zinc-100 px-2 py-0.5 font-medium capitalize dark:bg-zinc-800">
                          {t.format.replace("_", " ")}
                        </span>
                      )}
                      {t.synced_at && (
                        <span>
                          Synced {new Date(t.synced_at).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 text-xs font-medium text-blue-600 dark:text-blue-400">
                    {t.status === "completed"
                      ? "View results →"
                      : "Manage walk-ins & pairs →"}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
