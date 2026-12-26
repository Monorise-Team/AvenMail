/**
 * Punkt startowy serwera Next.js: w środowisku Node.js uruchamia cykliczne odpytywanie kanału zdarzeń Core,
 * potwierdzanie usunięcia danych osób, eksport danych firmy i ich usunięcie po końcu umowy (K-26).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startCoreEventPolling } = await import("./server/event-feed");
    startCoreEventPolling();
    const { startPersonRemovals } = await import("./server/person-removals");
    startPersonRemovals();
    const { startDataExports } = await import("./server/data-exports");
    startDataExports();
    const { startDataDeletions } = await import("./server/data-deletions");
    startDataDeletions();
  }
}
