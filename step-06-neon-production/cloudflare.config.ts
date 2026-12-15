import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
		compatibilityDate: "2026-12-15",
		entrypoint: "src/index.ts",
		observability: {
			enabled: true,
		},
		env: {
			DB: bindings.d1({
				id: "27cacc48-d76e-4968-b6e4-d9f8b13e89c4",
			}),
			HYPERDRIVE: bindings.hyperdrive({
				id: "3585fabddc734d549c05c327c860142a",
				dev: {
					connectionString:
						process.env.NEON_URL ??
						"postgresql://unused:unused@127.0.0.1:5432/unused",
				},
			}),
		},
	},
});
