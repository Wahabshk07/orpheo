import { cp, copyFile, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const wamsEntry = fileURLToPath(import.meta.resolve("@toneflix/studio-wams"));
const wamsRoot = resolve(dirname(wamsEntry), "..");
const source = resolve(wamsRoot, "plugins");
const appRoot = process.cwd();
const destination = resolve(appRoot, "public", "studio-wams");
const license = resolve(appRoot, "licenses", "TONEFLIX-MIT.txt");

await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true });
await copyFile(license, resolve(destination, "LICENSE.txt"));
process.stdout.write("Self-hosted Toneflix WAM assets and MIT notice copied to public/studio-wams\n");
