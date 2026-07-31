import type {
    ErrorResponse,
    GenerateParams,
    GenerateResponse,
    ModelInfo,
    ShowResponse,
    TagsResponse,
} from './types';
import { logDebug } from '../lib/logger';

export type OllamaErrorKind =
    | 'unreachable'
    | 'timeout'
    | 'aborted'
    | 'model-not-found'
    | 'authentication'
    | 'http'
    | 'malformed';

export class OllamaError extends Error {
    readonly kind: OllamaErrorKind;
    readonly status?: number;

    constructor(kind: OllamaErrorKind, message: string, status?: number) {
        super(message);
        this.name = 'OllamaError';
        this.kind = kind;
        this.status = status;
    }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
    timeoutMs: number;
    signal?: AbortSignal;
}

export class OllamaClient {
    private readonly endpoint: string;
    private readonly fetchImpl: FetchLike;
    private readonly apiKey: string | undefined;

    constructor(endpoint: string, fetchImpl: FetchLike = fetch, apiKey?: string) {
        this.endpoint = endpoint.replace(/\/+$/, '');
        this.fetchImpl = fetchImpl;
        this.apiKey = apiKey;
    }

    async generate(params: GenerateParams, options: RequestOptions): Promise<GenerateResponse> {
        const body = JSON.stringify({ ...params, stream: false });
        const result = await this.request<GenerateResponse>('/api/generate', options, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        });

        if (typeof result.response !== 'string') {
            throw new OllamaError('malformed', '/api/generate returned no response field');
        }
        return result;
    }

    async listModels(options: RequestOptions): Promise<ModelInfo[]> {
        const result = await this.request<TagsResponse>('/api/tags', options, { method: 'GET' });

        if (!Array.isArray(result.models)) {
            throw new OllamaError('malformed', '/api/tags returned no models array');
        }
        return result.models;
    }

    async showModel(model: string, options: RequestOptions): Promise<ShowResponse> {
        const result = await this.request<ShowResponse>('/api/show', options, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model }),
        });

        if (!Array.isArray(result.capabilities)) {
            throw new OllamaError('malformed', '/api/show returned no capabilities array');
        }
        return result;
    }

    private async request<T>(path: string, options: RequestOptions, init: RequestInit): Promise<T> {
        if (options.signal?.aborted) {
            throw new OllamaError('aborted', 'request aborted before dispatch');
        }

        const startedAt = Date.now();
        const method = init.method ?? 'GET';
        logDebug(`ollama request started (method=${method}, path=${path}, timeoutMs=${options.timeoutMs})`);
        const timeout = AbortSignal.timeout(options.timeoutMs);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

        let response: Response;
        try {
            const headers = new Headers(init.headers);
            if (this.apiKey !== undefined) {
                headers.set('Authorization', `Bearer ${this.apiKey}`);
            }
            response = await this.fetchImpl(`${this.endpoint}${path}`, { ...init, headers, signal });
        } catch (error) {
            const translated = translateFetchFailure(error, timeout);
            logDebug(`ollama request failed (method=${method}, path=${path}, kind=${translated.kind}, elapsedMs=${Date.now() - startedAt})`);
            throw translated;
        }

        if (!response.ok) {
            logDebug(`ollama request failed (method=${method}, path=${path}, status=${response.status}, elapsedMs=${Date.now() - startedAt})`);
            throw await translateHttpFailure(response, path);
        }

        try {
            const result = await response.json() as T;
            logDebug(`ollama request completed (method=${method}, path=${path}, status=${response.status}, elapsedMs=${Date.now() - startedAt})`);
            return result;
        } catch {
            logDebug(`ollama request failed (method=${method}, path=${path}, kind=malformed, elapsedMs=${Date.now() - startedAt})`);
            throw new OllamaError('malformed', `${path} returned invalid JSON`);
        }
    }
}

function translateFetchFailure(error: unknown, timeout: AbortSignal): OllamaError {
    if (isAbort(error)) {
        return timeout.aborted
            ? new OllamaError('timeout', 'request timed out')
            : new OllamaError('aborted', 'request aborted');
    }
    // Undici reports every transport-level failure — refused, DNS, reset — as TypeError('fetch failed').
    if (error instanceof TypeError) {
        return new OllamaError('unreachable', describeCause(error));
    }
    return new OllamaError('unreachable', error instanceof Error ? error.message : String(error));
}

async function translateHttpFailure(response: Response, path: string): Promise<OllamaError> {
    const message = await readErrorMessage(response) ?? `${path} failed with HTTP ${response.status}`;

    if (response.status === 404 && /not found/i.test(message)) {
        return new OllamaError('model-not-found', message, response.status);
    }
    return new OllamaError('http', message, response.status);
}

async function readErrorMessage(response: Response): Promise<string | undefined> {
    try {
        const body = await response.json() as Partial<ErrorResponse>;
        return typeof body.error === 'string' ? body.error : undefined;
    } catch {
        return undefined;
    }
}

function isAbort(error: unknown): boolean {
    return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

function describeCause(error: TypeError): string {
    const cause = error.cause;
    if (cause instanceof Error) {
        const code = (cause as NodeJS.ErrnoException).code;
        return code ? `${code}: ${cause.message}` : cause.message;
    }
    return error.message;
}
