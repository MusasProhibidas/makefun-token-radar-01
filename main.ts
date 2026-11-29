// Token-launch radar entry (token-radar-01, Node 22, standard library only).
//
// What it does, end to end:
//   1. Reads the sealed DefiLlama snapshot (default /input, or --input).
//   2. Scores every protocol that records no token with the model in
//      lib/model.ts and builds the ranked board (342 rows, watchlist 40/40).
//   3. Writes /output/board.json and /output/data.js (the dashboard's data).
//   4. Copies this repository's dashboard/ and screenshots/ into /output.
//   5. Writes /output/dossier.json last, with the vendored make.fun
//      library, so the scorer can rebuild it byte for byte.
//
// Local run (no grader mounts):
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
// The program writes no timestamps and fetches nothing: two runs over the
// same snapshot write the same bytes.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

// The scorer's caps, as the kit's gate states them: the text cap shapes how
// much of the dashboard the judge reads, the rest refuse outright.
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fail(message: string, code = 1): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(code);
}

/** Read a `--name <value>` (or `--name=<value>`) argument, else the fallback. */
function option(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}` && i + 1 < argv.length) return argv[i + 1] as string;
    if (argv[i]!.startsWith(`--${name}=`)) return argv[i]!.slice(name.length + 3);
  }
  return fallback;
}

const inputArg = option("input", "/input");
const inputFile = inputArg.endsWith(".json") ? inputArg : join(inputArg, "snapshot.json");
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = option("output", process.env.MAKEFUN_OUTPUT_DIR ?? "/output");

const snapshot = parseSnapshot(readFileSync(inputFile, "utf8"));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "board.json"), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, "data.js"), dataScript(radar, snapshot));

/** Copy a directory's top-level regular files into `to`, skipping dot-names. */
function copyPlainFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith(".")) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashboardFiles = copyPlainFiles(join(here, "dashboard"), join(outDir, "dashboard"));
if (dashboardFiles.length < 3) fail(`dashboard/ holds ${dashboardFiles.length} files: hand in index.html, app.css and app.js`);

const shots = copyPlainFiles(join(here, "screenshots"), join(outDir, "screenshots"));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} images: hand in 3, the board, a detail view and a filtered view`);
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

// The dossier is written last: the scorer rebuilds it from this /output and
// compares the two byte for byte.
writeFileSync(
  join(outDir, "dossier.json"),
  buildDossier(outDir, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const top = board[0]!;
process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols in the snapshot, ${radar.meta.no_token_total} record no token, ${radar.meta.candidates_total} launch candidates after excluding bridges, wrapped and staked products, board ${board.length} rows (watchlist ${radar.meta.watchlist_covered}/${radar.meta.watchlist_total})\n` +
    `token-radar: #1 ${top.name} at $${top.implied_value_usd.toLocaleString("en-US")} implied value; total implied value $${radar.meta.total_implied_value_usd.toLocaleString("en-US")}\n` +
    `token-radar: wrote ${join(outDir, "board.json")}, ${join(outDir, "data.js")}, ${join(outDir, "dashboard")} (${dashboardFiles.length} files), ${join(outDir, "screenshots")} (${shots.length} images) and ${join(outDir, "dossier.json")}\n`,
);
