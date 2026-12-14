import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
		compatibilityDate: "2026-12-14",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			DB: bindings.d1({
				id: "27cacc48-d76e-4968-b6e4-d9f8b13e89c4",
			}),
		},
	},
});
