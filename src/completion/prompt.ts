export interface PromptInput {
    lines: readonly string[];
    line: number;
    character: number;
    prefixLines: number;
    suffixLines: number;
    languageId: string;
    path: string;
}

export interface FimPrompt {
    prefix: string;
    suffix: string;
}

// Languages whose line-comment token differs from "//". Anything absent and not in DOUBLE_SLASH
// gets no header at all — a header in the wrong syntax is worse than none.
const LINE_COMMENT: Readonly<Record<string, string>> = {
    python: '#',
    ruby: '#',
    shellscript: '#',
    powershell: '#',
    perl: '#',
    r: '#',
    yaml: '#',
    dockerfile: '#',
    makefile: '#',
    toml: '#',
    lua: '--',
    sql: '--',
    haskell: '--',
    elm: '--',
    clojure: ';',
    lisp: ';',
    vb: "'",
};

const DOUBLE_SLASH = new Set([
    'typescript', 'typescriptreact', 'javascript', 'javascriptreact', 'json', 'jsonc',
    'c', 'cpp', 'csharp', 'java', 'go', 'rust', 'php', 'swift', 'kotlin', 'scala',
    'dart', 'objective-c', 'objective-cpp', 'groovy', 'less', 'scss', 'zig',
]);

export function buildFimPrompt(input: PromptInput): FimPrompt {
    const { lines, line, character } = input;
    const current = lines[line] ?? '';

    const start = Math.max(0, line - input.prefixLines);
    const before = lines.slice(start, line);
    const head = header(input.languageId, input.path);
    const prefixBody = [...before, current.slice(0, character)].join('\n');

    const after = lines.slice(line + 1, line + 1 + input.suffixLines);
    const suffix = [current.slice(character), ...after].join('\n');

    return {
        prefix: head === undefined ? prefixBody : `${head}\n${prefixBody}`,
        suffix,
    };
}

function header(languageId: string, path: string): string | undefined {
    const token = LINE_COMMENT[languageId] ?? (DOUBLE_SLASH.has(languageId) ? '//' : undefined);
    return token === undefined ? undefined : `${token} ${path} (${languageId})`;
}
