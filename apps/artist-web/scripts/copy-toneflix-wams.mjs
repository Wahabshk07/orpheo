import { createRequire } from "node:module";
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const require = createRequire(import.meta.url);
const studioEntry = require.resolve("@toneflix/studio");
const studioRequire = createRequire(studioEntry);
const wamsEntry = studioRequire.resolve("@toneflix/studio-wams");
const source = resolve(dirname(wamsEntry), "..", "plugins");
const destination = resolve(process.cwd(), "public", "studio-wams");

await rm(destination, { recursive: true, force: true });
await mkdir(dirname(destination), { recursive: true });
await cp(source, destination, { recursive: true });
process.stdout.write("Self-hosted Toneflix WAM assets copied to public/studio-wams\n");
