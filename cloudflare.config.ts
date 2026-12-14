import { bindings, defineConfig } from "cf/config";

// Landing page + anonymous comparison API on Cloudflare (Workers static assets + D1).
// Fresh database only. For existing rankings see DEVELOPMENT.md before deploying.
//   cf d1 create --name yearin-ai                            → paste the id below
//   cf d1 raw <DATABASE_ID> --sql="$(cat worker/schema.sql)"
//   openssl rand -hex 32 | cf workers secrets update SALT --worker yearin-ai --type secret_text
//                                                            → the pepper for anonymous ids (keep it secret)
// Every deploy (builds site/dist, then cf deploy):
//   SITE_URL=https://your.domain bun run deploy
export default defineConfig({
	accountId: "599228840df452ef6b4df93a2b67c0ee",
	worker: {
		name: "yearin-ai",
		compatibilityDate: "2026-11-27",
		entrypoint: "worker/entry.ts",
		domains: ["yearin.ai"],
		// no request logs: they would hold IPs next to the timing of each share
		observability: {
			enabled: false,
		},
		assets: {
			notFoundHandling: "404-page",
			runWorkerFirst: [
				"/api/*",
				"/r/*",
			],
		},
		env: {
			DB: bindings.d1({
				name: "yearin-ai",
				id: "71f17cb3-42fe-4994-abec-b34974127eb7",
			}),
			// 20 shares per minute per IP; the IP only keys the limiter (hashed in memory), it is never stored
			LIMITER: bindings.rateLimit({
				namespace: "2026",
				simple: {
					limit: 20,
					period: 60,
				},
			}),
			ASSETS: bindings.assets(),
		},
	},
});
