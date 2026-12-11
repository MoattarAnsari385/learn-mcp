import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		compatibilityDate: "2026-12-11",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			NOTES: bindings.kv({
				id: "c2be960c4deb47ccb22b774275a57f8e",
			}),
		},
	},
});
