import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const wamsEntry = fileURLToPath(import.meta.resolve("@toneflix/studio-wams"));
const wamsRoot = resolve(dirname(wamsEntry), "..");
const source = resolve(wamsRoot, "plugins");
const destination = resolve(process.cwd(), "public", "studio-wams");

await rm(destination, { recursive: true, force: true });
await mkdir(dirname(destination), { recursive: true });
await cp(source, destination, { recursive: true });
process.stdout.write("Self-hosted Toneflix WAM assets copied to public/studio-wams\n");
