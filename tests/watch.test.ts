import fs from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { wayfinder } from "../src";
import { command, sleep, useTemporaryProject, write } from "./helpers";

// CI points this at an alias, because Vitest itself doesn't support every Vite version we do.
const { build } = (await import(
    process.env.VITE_PACKAGE ?? "vite"
)) as typeof import("vite");

useTemporaryProject();

type Watcher = Extract<Awaited<ReturnType<typeof build>>, { close: unknown }>;

let watcher: Watcher | undefined;

afterEach(async () => {
    await watcher?.close();
    watcher = undefined;
});

const main = `
    import { actions } from "./resources/js/actions/index.ts";
    import { routes } from "./resources/js/routes/index.ts";
    import { wayfinder } from "./resources/js/wayfinder/index.ts";
    import ignored from "./ignored.js";
    console.log(actions, routes, wayfinder, ignored);
`;

it("rebuilds after an edit without looping", async () => {
    write("routes/web.php", "first");
    write("ignored.js", "export default 1;");
    write("main.js", main);

    let builds = 0;

    watcher = (await build({
        configFile: false,
        logLevel: "silent",
        plugins: [wayfinder({ command })],
        build: {
            watch: {},
            rollupOptions: {
                input: "main.js",
                output: { entryFileNames: "out.js" },
                watch: { exclude: ["ignored.js"] },
            },
        },
    })) as Watcher;

    watcher.on("event", (event) => {
        if (event.code === "BUNDLE_END") {
            builds++;
        }
    });

    const buildsAfter = async (edit: () => void) => {
        const before = builds;
        edit();
        await vi.waitFor(() => expect(builds).toBeGreaterThan(before), 10_000);
    };

    await vi.waitFor(() => expect(builds).toBeGreaterThan(0), 10_000);
    await sleep(1000);

    await buildsAfter(() => {
        write("routes/web.php", "second");
        write("main.js", `${main}\n// edited`);
    });
    // One edit can fire several file events, so check that builds stop, not that there was one.
    await sleep(1000);
    const settled = builds;
    await sleep(1500);

    expect(builds).toBe(settled);
    expect(fs.readFileSync("dist/out.js", "utf8")).toContain("second");

    write("ignored.js", "export default 2;");
    await sleep(1000);

    expect(builds).toBe(settled);
});
