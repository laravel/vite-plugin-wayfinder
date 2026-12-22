import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["tests/**/*.test.ts"],
        // The plugin resolves paths from the working directory, and only forks can change it.
        pool: "forks",
        testTimeout: 30_000,
    },
});
