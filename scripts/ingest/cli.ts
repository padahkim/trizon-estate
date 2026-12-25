import { lstat, open } from "node:fs/promises";
import { constants } from "node:fs";
import { join, parse, resolve, sep } from "node:path";
import { isQuarter, quartersEndingAt } from "../../src/lib/domain/quarters.ts";
import type { Quarter } from "../../src/types/market.ts";
import { readIngestEnv } from "./env.ts";
import { createPublisher, ingest, parseCriteria } from "./ingest.ts";
import type { IngestCriteria } from "./ingest.ts";
import { IngestError } from "./mlit.ts";

type Options = { help: true } | { quarter: Quarter; criteriaPath: string };
const HELP = "Usage: npm run ingest -- --quarter YYYY-QN --criteria /absolute/path/criteria.json\nRequires inherited MLIT_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Never reads environment files.\nCollects 20 quarters, then calls apply_market_snapshot once. Stops without writing when the chosen quarter has no rows yet (INGEST_REFERENCE_EMPTY). Live DB function/setup and finalized criteria are required before actual use.";

export function parseOptions(args: string[]): Options {
  if (args.length === 1 && args[0] === "--help") return { help: true };
  if (args.length !== 4) throw new IngestError("INGEST_ARGUMENTS");
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    if (!["--quarter", "--criteria"].includes(args[i]) || flags.has(args[i]) || !args[i + 1] || args[i + 1].startsWith("--")) throw new IngestError("INGEST_ARGUMENTS");
    flags.set(args[i], args[i + 1]);
  }
  const quarter = flags.get("--quarter"), criteriaPath = flags.get("--criteria");
  if (!isQuarter(quarter) || !criteriaPath) throw new IngestError("INGEST_ARGUMENTS");
  try { quartersEndingAt(quarter); } catch { throw new IngestError("INGEST_ARGUMENTS"); }
  return { quarter, criteriaPath };
}

function protectedName(path: string): boolean {
  return path.split(/[\\/]/).some((name) => /^\.env(?:\.|$)|\.env$/i.test(name));
}

/** Inspect explicit path components only; reject links before opening any content. */
export async function readCriteria(path: string): Promise<IngestCriteria> {
  try {
    const absolute = resolve(path);
    if (!/\.json$/i.test(path) || protectedName(path) || protectedName(absolute)) throw new Error();
    const root = parse(absolute).root;
    let current = root;
    for (const part of absolute.slice(root.length).split(sep)) {
      current = join(current, part);
      const stat = await lstat(current);
      if (stat.isSymbolicLink() || (current === absolute ? !stat.isFile() : !stat.isDirectory())) throw new Error();
    }
    // O_NOFOLLOW also closes the final-component link race between inspection and open.
    const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
    try { return parseCriteria(JSON.parse(await handle.readFile("utf8"))); }
    finally { await handle.close(); }
  } catch { throw new IngestError("INGEST_CRITERIA"); }
}

interface CliDependencies {
  environment?: Record<string, string | undefined>;
  readCriteria?: typeof readCriteria;
  ingest?: typeof ingest;
  out?: (line: string) => void;
  error?: (line: string) => void;
}

export async function runCli(args: string[], dependencies: CliDependencies = {}): Promise<number> {
  const out = dependencies.out ?? ((line: string) => console.log(line));
  const error = dependencies.error ?? ((line: string) => console.error(line));
  try {
    const options = parseOptions(args);
    if ("help" in options) { out(HELP); return 0; }
    const criteria = parseCriteria(await (dependencies.readCriteria ?? readCriteria)(options.criteriaPath));
    const environment = readIngestEnv(dependencies.environment ?? process.env);
    out(JSON.stringify({ stage: "collect" }));
    const summary = await (dependencies.ingest ?? ingest)({ quarter: options.quarter, criteria, mlitApiKey: environment.mlitApiKey }, {
      publishSnapshot: createPublisher(environment),
    });
    out(JSON.stringify({ stage: "completed", ...summary }));
    return 0;
  } catch (failure) {
    error(JSON.stringify({ stage: "failed", code: failure instanceof IngestError ? failure.code : "INGEST_FAILED" }));
    return 1;
  }
}

if (import.meta.main) process.exitCode = await runCli(process.argv.slice(2));
