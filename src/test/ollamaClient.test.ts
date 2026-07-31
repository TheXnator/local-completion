import * as assert from 'assert';
import { setLogLevel, setLogSink } from '../lib/logger';
import { FetchLike, OllamaClient, OllamaError, OllamaErrorKind } from '../ollama/client';

const OPTIONS = { timeoutMs: 500 };

function jsonFetch(status: number, body: unknown, capture?: (init: RequestInit) => void): FetchLike {
    return async (_input, init) => {
        capture?.(init);
        return new Response(JSON.stringify(body), { status });
    };
}

// AbortSignal.timeout does not hold the event loop open, so a request that only ever settles via
// abort needs something else keeping the process alive.
function hangingFetch(): FetchLike {
    return (_input, init) => new Promise((_resolve, reject) => {
        const keepAlive = setInterval(() => { }, 1000);
        init.signal?.addEventListener('abort', () => {
            clearInterval(keepAlive);
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
        });
    });
}

async function kindOf(run: () => Promise<unknown>): Promise<OllamaErrorKind> {
    try {
        await run();
    } catch (error) {
        assert.ok(error instanceof OllamaError, `expected OllamaError, got ${String(error)}`);
        return error.kind;
    }
    throw new assert.AssertionError({ message: 'expected a rejection' });
}

suite('OllamaClient', () => {
    test('posts a non-streaming request and returns the response', async () => {
        let seen: RequestInit | undefined;
        const client = new OllamaClient('http://localhost:11434/', jsonFetch(200, {
            model: 'granite-code:8b',
            response: 'return a + b',
            done: true,
        }, init => { seen = init; }));

        const result = await client.generate({
            model: 'granite-code:8b',
            prompt: 'def add(a, b):\n    ',
            suffix: '\n',
            keep_alive: '30m',
            options: { temperature: 0, num_predict: 64, stop: ['\n'] },
        }, OPTIONS);

        assert.strictEqual(result.response, 'return a + b');
        assert.strictEqual(JSON.parse(String(seen?.body)).stream, false);
    });

    test('logs request timing without logging prompt contents at debug level', async () => {
        const lines: string[] = [];
        setLogSink(line => lines.push(line));
        setLogLevel('debug');
        const client = new OllamaClient('http://localhost:11434', jsonFetch(200, {
            model: 'granite-code:8b',
            response: 'completion',
            done: true,
        }));

        try {
            await client.generate({
                model: 'granite-code:8b',
                prompt: 'private source code',
                suffix: 'private suffix',
                options: { temperature: 0, num_predict: 1 },
            }, OPTIONS);

            assert.ok(lines.some(line => line.includes('ollama request started')));
            assert.ok(lines.some(line => line.includes('ollama request completed')));
            assert.ok(lines.every(line => !line.includes('private source code') && !line.includes('private suffix')));
        } finally {
            setLogLevel('info');
            setLogSink(undefined);
        }
    });

    test('parses the model list', async () => {
        const client = new OllamaClient('http://localhost:11434', jsonFetch(200, {
            models: [{ name: 'granite-code:8b', capabilities: ['completion', 'insert'] }],
        }));

        const models = await client.listModels(OPTIONS);

        assert.deepStrictEqual(models[0].capabilities, ['completion', 'insert']);
    });

    test('gets model capabilities', async () => {
        let seen: RequestInit | undefined;
        const client = new OllamaClient('http://localhost:11434', jsonFetch(200, {
            capabilities: ['completion', 'insert'],
        }, init => { seen = init; }));

        const model = await client.showModel('granite-code:8b', OPTIONS);

        assert.deepStrictEqual(model.capabilities, ['completion', 'insert']);
        assert.strictEqual(JSON.parse(String(seen?.body)).model, 'granite-code:8b');
    });

    test('distinguishes a missing model from other HTTP failures', async () => {
        const missing = new OllamaClient('http://x', jsonFetch(404, { error: "model 'nope' not found" }));
        const broken = new OllamaClient('http://x', jsonFetch(500, { error: 'boom' }));

        assert.strictEqual(await kindOf(() => missing.generate({
            model: 'nope',
            prompt: '',
            options: { temperature: 0, num_predict: 1 },
        }, OPTIONS)), 'model-not-found');
        assert.strictEqual(await kindOf(() => broken.listModels(OPTIONS)), 'http');
    });

    test('reports transport failures as unreachable', async () => {
        const client = new OllamaClient('http://x', async () => {
            throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
        });

        assert.strictEqual(await kindOf(() => client.listModels(OPTIONS)), 'unreachable');
    });

    test('reports an expired deadline as a timeout', async () => {
        const client = new OllamaClient('http://x', hangingFetch());

        assert.strictEqual(await kindOf(() => client.listModels({ timeoutMs: 10 })), 'timeout');
    });

    test('reports a caller-driven abort separately from a timeout', async () => {
        const client = new OllamaClient('http://x', hangingFetch());
        const caller = new AbortController();
        setTimeout(() => caller.abort(), 10);

        assert.strictEqual(await kindOf(() => client.listModels({ timeoutMs: 5000, signal: caller.signal })), 'aborted');
    });

    test('does not dispatch when the caller has already cancelled', async () => {
        const caller = new AbortController();
        caller.abort();
        const client = new OllamaClient('http://x', async () => {
            throw new assert.AssertionError({ message: 'should not have dispatched' });
        });

        assert.strictEqual(await kindOf(() => client.listModels({ timeoutMs: 500, signal: caller.signal })), 'aborted');
    });

    test('rejects malformed payloads', async () => {
        const client = new OllamaClient('http://x', jsonFetch(200, { models: 'nope' }));

        assert.strictEqual(await kindOf(() => client.listModels(OPTIONS)), 'malformed');
    });
});
