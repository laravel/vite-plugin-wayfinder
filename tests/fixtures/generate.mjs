// Stands in for `php artisan wayfinder:generate`, so the tests don't need PHP.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);

const log = (event) =>
    fs.appendFileSync("runs.log", `${JSON.stringify({ event, args })}\n`);

log("start");

if (fs.existsSync("delay")) {
    await new Promise((resolve) => setTimeout(resolve, 200));
}

if (fs.existsSync("noisy")) {
    process.stderr.write("Deprecated: vendor code\n".repeat(100_000));
}

if (fs.existsSync("fail")) {
    console.log("Your PHP version is too old.");
    process.exitCode = 1;
} else {
    const output =
        args.find((arg) => arg.startsWith("--path="))?.slice(7) ??
        "resources/js";
    const contents = fs.existsSync("routes/web.php")
        ? fs.readFileSync("routes/web.php", "utf8")
        : "";

    for (const directory of ["actions", "routes", "wayfinder"]) {
        if (args.includes(`--skip-${directory}`)) {
            continue;
        }

        const target = path.join(output, directory);

        fs.rmSync(target, { recursive: true, force: true });
        fs.mkdirSync(target, { recursive: true });
        fs.writeFileSync(
            path.join(target, "index.ts"),
            `export const ${directory} = ${JSON.stringify(contents)};\n`,
        );
    }
}

log("end");
