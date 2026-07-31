import * as assert from 'assert';
import { isCloudModel, isDirectCloudEndpoint } from '../ollama/cloud';
import { FetchLike, OllamaClient } from '../ollama/client';

suite('cloud support', () => {
    test('recognizes direct and daemon-backed cloud models', () => {
        assert.strictEqual(isDirectCloudEndpoint('https://ollama.com'), true);
        assert.strictEqual(isDirectCloudEndpoint('https://ollama.com/'), true);
        assert.strictEqual(isDirectCloudEndpoint('http://localhost:11434'), false);
        assert.strictEqual(isCloudModel('http://localhost:11434', 'gpt-oss:120b-cloud'), true);
        assert.strictEqual(isCloudModel('http://localhost:11434', 'granite-code:8b'), false);
    });

    test('adds a bearer token to direct cloud requests', async () => {
        let seen: RequestInit | undefined;
        const fetchImpl: FetchLike = async (_input, init) => {
            seen = init;
            return new Response(JSON.stringify({ models: [] }));
        };
        const client = new OllamaClient('https://ollama.com', fetchImpl, 'secret-token');

        await client.listModels({ timeoutMs: 500 });

        assert.strictEqual(new Headers(seen?.headers).get('Authorization'), 'Bearer secret-token');
    });
});