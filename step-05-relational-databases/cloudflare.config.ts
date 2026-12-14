import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-05",
		compatibilityDate: "2026-12-13",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			DB: bindings.d1({
				id: "64465b1e-e5ed-4145-9854-1115d86010eb",
			}),
		},
	},
});
