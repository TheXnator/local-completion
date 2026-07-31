import * as assert from 'assert';
import { postprocessCompletion } from '../completion/postprocess';

suite('postprocessCompletion', () => {
    test('strips fenced code and a leading language tag', () => {
        const completion = postprocessCompletion('```typescript\nconst answer = 42;\n```', '', '');

        assert.strictEqual(completion, 'const answer = 42;');
    });

    test('removes text duplicated from the prompt prefix and suffix', () => {
        const completion = postprocessCompletion('return total;\n}', 'function sum() {\n    return ', '\n}');

        assert.strictEqual(completion, 'total;');
    });

    test('stops after a closing brace that returns to the surrounding indentation', () => {
        const completion = postprocessCompletion(
            'return total;\n}\n\nfunction unrelated() {}',
            'function sum() {\n    ',
            '',
        );

        assert.strictEqual(completion, 'return total;\n}');
    });

    test('drops whitespace-only output', () => {
        assert.strictEqual(postprocessCompletion('  \n\t', '', ''), undefined);
    });
});