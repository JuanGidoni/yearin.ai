import { startServer } from "./server.ts";
import type { Stats } from "../shared/types.ts";

// Only the CLI can start this helper over a private IPC channel.
if (process.send) process.once("message", async ({ stats, port }: { stats: Stats; port: number }) => {
  try {
    const { url } = await startServer(stats, port);
    process.send!(url, (error: Error | null) => { if (error) process.exit(1); });
  } catch {
    process.exit(1);
  }
});
