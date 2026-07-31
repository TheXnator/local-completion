// FIM completion latency benchmark against a running Ollama instance.
// Usage: node bench/fim-latency.mjs [model]
// Produced the numbers in PLAN.md "Phase 0 results". Re-run this before changing
// any latency-related default, or when evaluating a different model.
const ENDPOINT = "http://localhost:11434";
const MODEL = process.argv[2] ?? "granite-code:8b";
const WARM_RUNS = 10;

// Realistic TS source: cursor sits mid-function with real code either side.
const FILE_LINES = [];
for (let i = 0; i < 500; i++) {
    FILE_LINES.push(
        [
            `import { workspace, window } from "vscode";`,
            ``,
            `export interface CompletionConfig {`,
            `    endpoint: string;`,
            `    model: string;`,
            `    debounceMs: number;`,
            `    timeoutMs: number;`,
            `    prefixLines: number;`,
            `    suffixLines: number;`,
            `}`,
            ``,
            `function readNumber(key: string, fallback: number): number {`,
            `    const value = workspace.getConfiguration("localCompletion").get<number>(key);`,
            `    return typeof value === "number" ? value : fallback;`,
            `}`,
        ][i % 15] ?? "",
    );
}

const CURSOR = 300;
const TARGET = `export function loadConfig(): CompletionConfig {\n    return {\n        endpoint: `;

function buildPrompt(prefixLines, suffixLines, typed) {
    const prefix = FILE_LINES.slice(CURSOR - prefixLines, CURSOR).join("\n") + "\n" + TARGET + typed;
    const suffix = "\n" + FILE_LINES.slice(CURSOR, CURSOR + suffixLines).join("\n");
    return { prefix, suffix };
}

async function generate(prefix, suffix, numPredict, stop = undefined, keepAlive = "30m") {
    const started = process.hrtime.bigint();
    const res = await fetch(`${ENDPOINT}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            model: MODEL,
            prompt: prefix,
            suffix,
            stream: false,
            keep_alive: keepAlive,
            options: { temperature: 0, num_predict: numPredict, num_ctx: 8192, ...(stop ? { stop } : {}) },
        }),
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }
    const body = await res.json();
    const wallMs = Number(process.hrtime.bigint() - started) / 1e6;
    return {
        wallMs,
        loadMs: (body.load_duration ?? 0) / 1e6,
        promptEvalMs: (body.prompt_eval_duration ?? 0) / 1e6,
        evalMs: (body.eval_duration ?? 0) / 1e6,
        promptTokens: body.prompt_eval_count ?? 0,
        evalTokens: body.eval_count ?? 0,
        response: body.response ?? "",
        doneReason: body.done_reason,
    };
}

function pct(values, p) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

async function unload() {
    await fetch(`${ENDPOINT}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, prompt: "", keep_alive: 0 }),
    });
    await new Promise((r) => setTimeout(r, 1500));
}

async function scenario(label, prefixLines, suffixLines, numPredict, stop = undefined) {
    const walls = [];
    let sample = null;
    for (let i = 0; i < WARM_RUNS; i++) {
        // Vary the tail like real typing does; keeps the prefix-cache behaviour realistic.
        const { prefix, suffix } = buildPrompt(prefixLines, suffixLines, "x".repeat(i % 3));
        const r = await generate(prefix, suffix, numPredict, stop);
        walls.push(r.wallMs);
        if (i === 0) {
            sample = r;
        }
    }
    console.log(
        `${label.padEnd(34)} p50=${pct(walls, 50).toFixed(0).padStart(5)}ms  p95=${pct(walls, 95).toFixed(0).padStart(5)}ms  ` +
        `min=${Math.min(...walls).toFixed(0).padStart(5)}ms  max=${Math.max(...walls).toFixed(0).padStart(5)}ms  ` +
        `promptTok=${sample.promptTokens} evalTok=${sample.evalTokens} promptEval=${sample.promptEvalMs.toFixed(0)}ms eval=${sample.evalMs.toFixed(0)}ms`,
    );
    return sample;
}

console.log(`model: ${MODEL}\n`);

await unload();
const { prefix, suffix } = buildPrompt(50, 25, "");
const cold = await generate(prefix, suffix, 128);
console.log(`COLD (model unloaded)              wall=${cold.wallMs.toFixed(0)}ms  load=${cold.loadMs.toFixed(0)}ms\n`);

const sample = await scenario("warm 50/25 lines, num_predict=128", 50, 25, 128);
await scenario("warm 50/25 lines, num_predict=64 ", 50, 25, 64);
await scenario("warm 50/25 lines, num_predict=32 ", 50, 25, 32);
await scenario("warm 150/75 lines, num_predict=128", 150, 75, 128);
await scenario("warm 300/150 lines, num_predict=128", 300, 150, 128);
await scenario("warm 20/10 lines, num_predict=128 ", 20, 10, 128);
await scenario("warm 50/25, single-line (stop=\\n)  ", 50, 25, 128, ["\n"]);

console.log(`\n--- sample completion (50/25, num_predict=128, done_reason=${sample.doneReason}) ---`);
console.log(JSON.stringify(sample.response));
