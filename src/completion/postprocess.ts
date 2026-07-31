const LANGUAGE_TAGS = new Set([
    'bash', 'c', 'cpp', 'csharp', 'css', 'go', 'html', 'java', 'javascript', 'json', 'jsx',
    'kotlin', 'lua', 'markdown', 'php', 'python', 'ruby', 'rust', 'shell', 'sql', 'swift',
    'ts', 'tsx', 'typescript', 'xml', 'yaml',
]);

export function postprocessCompletion(output: string, prefix: string, suffix: string): string | undefined {
    let completion = stripFences(output);
    completion = stripLanguageTag(completion);
    completion = removePrefixDuplicate(completion, prefix);
    completion = removeSuffixDuplicate(completion, suffix);
    completion = truncateAtBoundary(completion, prefix);

    return completion.trim().length === 0 ? undefined : completion;
}

function stripFences(output: string): string {
    const withoutOpening = output.replace(/^\s*```[^\r\n]*\r?\n?/, '');
    return withoutOpening.replace(/\r?\n?```\s*$/, '');
}

function stripLanguageTag(output: string): string {
    const match = /^([a-z0-9+-]+)\r?\n/i.exec(output);
    return match !== null && LANGUAGE_TAGS.has(match[1].toLowerCase())
        ? output.slice(match[0].length)
        : output;
}

function removePrefixDuplicate(output: string, prefix: string): string {
    const overlap = overlapLength(prefix, output);
    return output.slice(overlap);
}

function removeSuffixDuplicate(output: string, suffix: string): string {
    const overlap = overlapLength(output, suffix);
    return overlap === 0 ? output : output.slice(0, -overlap);
}

function overlapLength(left: string, right: string): number {
    const limit = Math.min(left.length, right.length);
    for (let length = limit; length > 0; length--) {
        if (left.endsWith(right.slice(0, length))) {
            return length;
        }
    }
    return 0;
}

function truncateAtBoundary(output: string, prefix: string): string {
    const baseIndent = indentation(prefix.slice(prefix.lastIndexOf('\n') + 1));
    const lines = output.split(/\r?\n/);
    const kept: string[] = [];
    let braces = 0;
    let hasContent = false;

    for (const line of lines) {
        const trimmed = line.trim();
        const lineIndent = indentation(line);
        const delta = braceDelta(line);

        if (hasContent && trimmed.length > 0 && lineIndent < baseIndent) {
            if (delta < 0 && braces + delta <= 0) {
                kept.push(line);
            }
            break;
        }

        kept.push(line);
        braces += delta;
        hasContent ||= trimmed.length > 0;

        if (hasContent && trimmed.length > 0 && lineIndent <= baseIndent && delta < 0 && braces <= 0) {
            break;
        }
    }

    return kept.join('\n');
}

function indentation(line: string): number {
    return /^\s*/.exec(line)?.[0].length ?? 0;
}

function braceDelta(line: string): number {
    return (line.match(/[\{\[]/g)?.length ?? 0) - (line.match(/[\}\]]/g)?.length ?? 0);
}