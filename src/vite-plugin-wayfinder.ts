import { exec } from "child_process";
import { minimatch } from "minimatch";
import osPath from "path";
import { PluginContext } from "rollup";
import { promisify } from "util";
import { BuildOptions, HmrContext, Plugin } from "vite";

const execAsync = promisify(exec);

const debounceMs = 100;

export interface WayfinderOptions {
    patterns?: string[];
    actions?: boolean;
    routes?: boolean;
    formVariants?: boolean;
    skipDatabase?: boolean;
    path?: string;
    command?: string;
}

let context: PluginContext;

export const wayfinder = ({
    patterns = ["routes/**/*.php", "app/**/Http/**/*.php"],
    actions = true,
    routes = true,
    formVariants = false,
    skipDatabase = false,
    path,
    command = "php artisan wayfinder:generate",
}: WayfinderOptions = {}): Plugin => {
    const args: string[] = [];
    const generating: string[] = [];

    if (skipDatabase) {
        args.push("--skip-database");
    }

    if (!actions) {
        args.push("--skip-actions");
    } else {
        generating.push("actions");
    }

    if (!routes) {
        args.push("--skip-routes");
    } else {
        generating.push("routes");
    }

    if (formVariants) {
        args.push("--with-form");
        generating.push("form variants");
    }

    if (path) {
        args.push(`--path="${path}"`);
    }

    const outputPath = (path ?? "resources/js").replaceAll("\\", "/");
    const generatedDirectories = [
        ...(actions ? ["actions"] : []),
        ...(routes ? ["routes"] : []),
        "wayfinder",
    ];

    let serving = false;

    const generate = async () => {
        try {
            // PHP deprecation warnings can exceed Node's 1 MB default, which kills the command.
            await execAsync(`${command} ${args.join(" ")}`, {
                maxBuffer: Infinity,
            });
        } catch (error) {
            // Node leaves stdout out of the error message, but Artisan can report failures there.
            const { stdout } = error as { stdout?: string };

            context.error(
                ["Error generating types: " + error, stdout?.trim()]
                    .filter(Boolean)
                    .join("\n"),
            );
        }

        context.info(`Types generated for ${generating.join(", ")}`);
    };

    // Two runs writing the same output directory at once can leave torn files,
    // so every run queues behind the previous one.
    let tail: Promise<void> = Promise.resolve();

    const runCommand = () => {
        const result = tail.then(generate, generate);

        tail = result.catch(() => {});

        return result;
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: Promise<void> | undefined;
    let settle:
        | { resolve: () => void; reject: (error: unknown) => void }
        | undefined;

    const scheduleCommand = () => {
        pending ??= new Promise<void>((resolve, reject) => {
            settle = { resolve, reject };
        });

        clearTimeout(timer);

        timer = setTimeout(() => {
            const { resolve, reject } = settle!;

            pending = undefined;
            settle = undefined;

            runCommand().then(resolve, reject);
        }, debounceMs);

        return pending;
    };

    return {
        name: "@laravel/vite-plugin-wayfinder",
        enforce: "pre",
        config({ build }) {
            // Setting `build.watch` turns watch mode on, so leave it alone for one-off builds.
            if (!build?.watch) {
                return;
            }

            // Vite 8 renames `rollupOptions`, but still accepts the old name.
            const { rolldownOptions } = build as Pick<
                BuildOptions,
                "rollupOptions"
            > & { rolldownOptions?: BuildOptions["rollupOptions"] };

            const bundlerWatch = (rolldownOptions ?? build.rollupOptions)
                ?.watch;

            // `build.watch.exclude` replaces the bundler's own list, so carry that over.
            const existing = (bundlerWatch && bundlerWatch.exclude) || [];

            return {
                build: {
                    watch: {
                        // Every build rewrites these files, so watching them would trigger another build.
                        exclude: [
                            ...[existing].flat(),
                            ...generatedDirectories.map((directory) =>
                                osPath.posix.join(outputPath, directory, "**"),
                            ),
                        ],
                    },
                },
            };
        },
        configResolved(config) {
            serving = config.command === "serve";
        },
        buildStart() {
            context = this;
            return runCommand();
        },
        handleHotUpdate({ file, server }) {
            if (!shouldRun(patterns, { file, server })) {
                return;
            }

            return serving ? scheduleCommand() : runCommand();
        },
    };
};

const shouldRun = (
    patterns: string[],
    opts: Pick<HmrContext, "file" | "server">,
): boolean => {
    const file = opts.file.replaceAll("\\", "/");

    return patterns.some((pattern) => {
        pattern = osPath
            .resolve(opts.server.config.root, pattern)
            .replaceAll("\\", "/");

        return minimatch(file, pattern);
    });
};
