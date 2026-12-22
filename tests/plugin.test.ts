import path from "node:path";
import type { UserConfig } from "vite";
import { describe, expect, it, vi } from "vitest";
import { wayfinder, type WayfinderOptions } from "../src";
import { command, runs, sleep, useTemporaryProject, write } from "./helpers";

useTemporaryProject();

const setup = (
    options: WayfinderOptions = {},
    mode: "serve" | "build" = "serve",
) => {
    const plugin = wayfinder({ command, ...options }) as any;
    const info = vi.fn();
    const context = {
        info,
        error: (message: string) => {
            throw new Error(message);
        },
    };

    plugin.configResolved({ command: mode });

    return {
        info,
        start: (): Promise<void> => plugin.buildStart.call(context),
        edit: (file: string): Promise<void> | undefined =>
            plugin.handleHotUpdate({
                file: path.resolve(file),
                server: { config: { root: process.cwd() } },
            }),
        editRaw: (file: string): Promise<void> | undefined =>
            plugin.handleHotUpdate({
                file,
                server: { config: { root: process.cwd() } },
            }),
        config: (config: UserConfig): UserConfig | undefined =>
            plugin.config(config, { command: mode, mode: "test" }),
    };
};

const events = () => runs().map(({ event }) => event);

describe("command", () => {
    it.each<[string, WayfinderOptions, string[]]>([
        ["no flags by default", {}, []],
        ["skipDatabase", { skipDatabase: true }, ["--skip-database"]],
        ["actions: false", { actions: false }, ["--skip-actions"]],
        ["routes: false", { routes: false }, ["--skip-routes"]],
        ["formVariants", { formVariants: true }, ["--with-form"]],
        ["path with a space", { path: "my js" }, ["--path=my js"]],
    ])("passes %s", async (_, options, expected) => {
        await setup(options).start();

        expect(runs()[0].args).toEqual(expected);
    });

    it("reports what it generated", async () => {
        const { info, start } = setup({ routes: false, formVariants: true });

        await start();

        expect(info).toHaveBeenCalledWith(
            "Types generated for actions, form variants",
        );
    });
});

describe("errors", () => {
    it("includes what the command wrote to stdout", async () => {
        write("fail");

        await expect(setup().start()).rejects.toThrow(
            /Command failed[\s\S]*Your PHP version is too old\./,
        );
    });

    it("survives more than 1 MB of output", async () => {
        write("noisy");

        await expect(setup().start()).resolves.toBeUndefined();
    });
});

describe("hot updates", () => {
    it.each([
        "routes/web.php",
        "app/Http/Controllers/Admin/UserController.php",
    ])("regenerates when %s changes", async (file) => {
        const { start, edit } = setup();

        await start();
        await edit(file);

        expect(events()).toEqual(["start", "end", "start", "end"]);
    });

    it("ignores files outside the patterns", () => {
        const { edit } = setup();

        expect(edit("app/Models/User.php")).toBeUndefined();
        expect(edit("resources/js/app.ts")).toBeUndefined();
    });

    it("uses custom patterns", async () => {
        const { start, edit } = setup({ patterns: ["custom/*.php"] });

        await start();

        expect(edit("routes/web.php")).toBeUndefined();
        await edit("custom/routes.php");

        expect(events()).toHaveLength(4);
    });

    it("matches Windows paths", async () => {
        const { start, editRaw } = setup();

        await start();
        await editRaw(path.resolve("routes/web.php").replaceAll("/", "\\"));

        expect(events()).toHaveLength(4);
    });

    it("runs once for a burst of edits", async () => {
        const { start, edit } = setup();

        await start();
        await Promise.all([
            edit("routes/web.php"),
            edit("routes/api.php"),
            edit("routes/web.php"),
        ]);

        expect(events()).toEqual(["start", "end", "start", "end"]);
    });

    it("never overlaps runs", async () => {
        write("delay");
        const { start, edit } = setup();

        const first = start();
        const second = edit("routes/web.php");
        await sleep(150);
        const third = edit("routes/web.php");
        await Promise.all([first, second, third]);

        expect(events()).toEqual([
            "start",
            "end",
            "start",
            "end",
            "start",
            "end",
        ]);
    });

    it("keeps running after a failure", async () => {
        write("fail");
        const { start, edit } = setup();

        await expect(start()).rejects.toThrow();
        await expect(edit("routes/web.php")).rejects.toThrow();

        expect(events()).toHaveLength(4);
    });
});

describe("watch excludes", () => {
    const excludes = (options: WayfinderOptions, build: UserConfig["build"]) =>
        setup(options, "build").config({ build })?.build?.watch?.exclude;

    it("leaves one-off builds alone", () => {
        expect(setup({}, "build").config({})).toBeUndefined();
        expect(
            setup({}, "build").config({ build: { watch: null } }),
        ).toBeUndefined();
    });

    it("excludes the generated directories", () => {
        expect(excludes({}, { watch: {} })).toEqual([
            "resources/js/actions/**",
            "resources/js/routes/**",
            "resources/js/wayfinder/**",
        ]);
    });

    it("respects the path, actions and routes options", () => {
        expect(
            excludes({ path: "custom\\js", actions: false }, { watch: {} }),
        ).toEqual(["custom/js/routes/**", "custom/js/wayfinder/**"]);
        expect(excludes({ routes: false }, { watch: {} })).toEqual([
            "resources/js/actions/**",
            "resources/js/wayfinder/**",
        ]);
    });

    it.each(["rollupOptions", "rolldownOptions"])(
        "keeps excludes from %s",
        (key) => {
            expect(
                excludes(
                    {},
                    { watch: {}, [key]: { watch: { exclude: "mine/**" } } },
                ),
            ).toContain("mine/**");
        },
    );
});
