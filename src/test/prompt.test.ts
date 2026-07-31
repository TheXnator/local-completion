import * as assert from 'assert';
import { buildFimPrompt, PromptInput } from '../completion/prompt';

const FILE = ['import os', '', 'def add(a, b):', '    return a + b', '', 'def sub(a, b):', '    pass'];

function input(overrides: Partial<PromptInput> = {}): PromptInput {
    return {
        lines: FILE,
        line: 3,
        character: 4,
        prefixLines: 100,
        suffixLines: 50,
        languageId: 'python',
        path: 'src/math.py',
        ...overrides,
    };
}

suite('buildFimPrompt', () => {
    test('splits the current line at the cursor', () => {
        const { prefix, suffix } = buildFimPrompt(input());

        assert.ok(prefix.endsWith('def add(a, b):\n    '), prefix);
        assert.ok(suffix.startsWith('return a + b\n'), suffix);
    });

    test('prepends a header in the language comment syntax', () => {
        assert.ok(buildFimPrompt(input()).prefix.startsWith('# src/math.py (python)\n'));
        assert.ok(buildFimPrompt(input({ languageId: 'typescript' })).prefix
            .startsWith('// src/math.py (typescript)\n'));
        assert.ok(buildFimPrompt(input({ languageId: 'lua' })).prefix
            .startsWith('-- src/math.py (lua)\n'));
    });

    test('omits the header for languages with no known line comment', () => {
        const { prefix } = buildFimPrompt(input({ languageId: 'html' }));

        assert.ok(prefix.startsWith('import os\n'), prefix);
    });

    test('honours the line budget on both sides', () => {
        const { prefix, suffix } = buildFimPrompt(input({ prefixLines: 1, suffixLines: 1 }));

        assert.strictEqual(prefix, '# src/math.py (python)\ndef add(a, b):\n    ');
        assert.strictEqual(suffix, 'return a + b\n');
    });

    test('handles a cursor at the start of the file', () => {
        const { prefix } = buildFimPrompt(input({ line: 0, character: 0 }));

        assert.strictEqual(prefix, '# src/math.py (python)\n');
    });

    test('handles a cursor on the last line', () => {
        const { suffix } = buildFimPrompt(input({ line: FILE.length - 1, character: 4 }));

        assert.strictEqual(suffix, 'pass');
    });

    test('tolerates a line index past the end of the document', () => {
        const { prefix, suffix } = buildFimPrompt(input({ line: 99, character: 0, prefixLines: 0 }));

        assert.strictEqual(prefix, '# src/math.py (python)\n');
        assert.strictEqual(suffix, '');
    });

    test('takes no context when the budget is zero', () => {
        const { prefix, suffix } = buildFimPrompt(input({ prefixLines: 0, suffixLines: 0 }));

        assert.strictEqual(prefix, '# src/math.py (python)\n    ');
        assert.strictEqual(suffix, 'return a + b');
    });
});
