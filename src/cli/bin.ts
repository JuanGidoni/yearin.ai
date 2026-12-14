// Entry of the standalone executables (`bun run build:bin`, no Node or npm needed). One binary is the CLI,
// its parse workers (main.ts starts itself as a Worker) and the private preview server, which main.ts forks
// with YEARIN_AI_PREVIEW and an IPC channel. The recap page is embedded under web/ (server.ts finds it).
if (process.env.YEARIN_AI_PREVIEW && process.send) await import("./preview.ts");
else await import("./main.ts");
