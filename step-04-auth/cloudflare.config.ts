import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-11",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			NOTES: bindings.kv({
				id: "c9c0ee9d2e6947239cb3e491e795778d",
			}),
			DB: bindings.d1({
				id: "d17750e0-7e00-4078-93c8-db758530bd4f",
			}),
		},
	},
});
