interface CacheEntry {
    model: string;
    prefix: string;
    suffix: string;
    completion: string;
}

export class CompletionCache {
    private readonly entries = new Map<string, CacheEntry>();

    constructor(private readonly capacity: number = 100) {
        if (!Number.isInteger(capacity) || capacity < 1) {
            throw new RangeError('capacity must be a positive integer');
        }
    }

    get(model: string, prefix: string, suffix: string): string | undefined {
        const key = cacheKey(model, prefix, suffix);
        const exact = this.entries.get(key);
        if (exact !== undefined && exact.model === model && exact.prefix === prefix && exact.suffix === suffix) {
            this.touch(key, exact);
            return exact.completion;
        }

        for (const [entryKey, entry] of [...this.entries].reverse()) {
            if (entry.model !== model || entry.suffix !== suffix || !prefix.startsWith(entry.prefix)) {
                continue;
            }

            const typed = prefix.slice(entry.prefix.length);
            if (entry.completion.startsWith(typed)) {
                this.touch(entryKey, entry);
                return entry.completion.slice(typed.length);
            }
        }

        return undefined;
    }

    set(model: string, prefix: string, suffix: string, completion: string): void {
        const key = cacheKey(model, prefix, suffix);
        this.touch(key, { model, prefix, suffix, completion });

        if (this.entries.size > this.capacity) {
            const oldest = this.entries.keys().next().value;
            if (oldest !== undefined) {
                this.entries.delete(oldest);
            }
        }
    }

    clear(): void {
        this.entries.clear();
    }

    private touch(key: string, entry: CacheEntry): void {
        this.entries.delete(key);
        this.entries.set(key, entry);
    }
}

function cacheKey(model: string, prefix: string, suffix: string): string {
    return `${hash(model)}:${hash(prefix)}:${hash(suffix)}`;
}

function hash(value: string): string {
    let result = 0x811C9DC5;
    for (let index = 0; index < value.length; index++) {
        result = Math.imul(result ^ value.charCodeAt(index), 0x01000193);
    }
    return (result >>> 0).toString(16);
}