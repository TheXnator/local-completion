import * as assert from 'assert';
import { CompletionCache } from '../completion/cache';

suite('CompletionCache', () => {
    test('returns an exact cached completion', () => {
        const cache = new CompletionCache();
        cache.set('model', 'const answer = ', ';', '42');

        assert.strictEqual(cache.get('model', 'const answer = ', ';'), '42');
    });

    test('reuses the untyped remainder when the prefix extends a cached prompt', () => {
        const cache = new CompletionCache();
        cache.set('model', 'const answer = ', ';', 'calculateAnswer()');

        assert.strictEqual(cache.get('model', 'const answer = calculate', ';'), 'Answer()');
    });

    test('does not reuse an entry with a different model or suffix', () => {
        const cache = new CompletionCache();
        cache.set('model-a', 'return ', ';', 'answer');

        assert.strictEqual(cache.get('model-b', 'return a', ';'), undefined);
        assert.strictEqual(cache.get('model-a', 'return a', ','), undefined);
    });

    test('evicts the least recently used entry', () => {
        const cache = new CompletionCache(2);
        cache.set('model', 'one', '', '1');
        cache.set('model', 'two', '', '2');
        cache.get('model', 'one', '');
        cache.set('model', 'three', '', '3');

        assert.strictEqual(cache.get('model', 'one', ''), '1');
        assert.strictEqual(cache.get('model', 'two', ''), undefined);
        assert.strictEqual(cache.get('model', 'three', ''), '3');
    });
});