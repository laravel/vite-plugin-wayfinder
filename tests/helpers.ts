import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach } from "vitest";

const fixture = fileURLToPath(
    new URL("./fixtures/generate.mjs", import.meta.url),
);

export const command = `node "${fixture}"`;

export const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

export const write = (file: string, contents = "") => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
};

export const runs = (): { event: "start" | "end"; args: string[] }[] =>
    fs.existsSync("runs.log")
        ? fs
              .readFileSync("runs.log", "utf8")
              .trim()
              .split("\n")
              .map((line) => JSON.parse(line))
        : [];

export const useTemporaryProject = () => {
    const original = process.cwd();
    let directory: string;

    beforeEach(() => {
        // macOS and Windows hand out aliased temp paths, which Vite resolves to the real ones.
        directory = fs.realpathSync.native(
            fs.mkdtempSync(path.join(os.tmpdir(), "wayfinder-")),
        );
        process.chdir(directory);
    });

    afterEach(() => {
        process.chdir(original);
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
    });
};
