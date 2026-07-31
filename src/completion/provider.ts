import * as vscode from 'vscode';
import { getConfig, localCompletionConfig } from '../config';
import { logDebug, logError, logWarn } from '../lib/logger';
import { isCloudModel, isDirectCloudEndpoint } from '../ollama/cloud';
import { OllamaClient, OllamaError } from '../ollama/client';
import { CompletionCache } from './cache';
import { postprocessCompletion } from './postprocess';
import { buildFimPrompt } from './prompt';

const NUM_CTX = 8192;
const MAX_DOCUMENT_LINES = 100000;
const SINGLE_LINE_STOP = ['\n'];
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;
const WARM_TIMEOUT_MS = 30000;

export type CompletionState = 'disabled' | 'generating' | 'ready' | 'unreachable' | 'model-missing' | 'model-unsupported' | 'cloud-disabled' | 'cloud-auth-required';

export interface CompletionObserver {
    setState(state: CompletionState, cloud: boolean): void;
    onModelMissing(model: string): void;
}

export type CloudApiKeyProvider = () => Promise<string | undefined>;

export class InlineCompletionProvider implements vscode.InlineCompletionItemProvider {
    private client: OllamaClient | undefined;
    private clientEndpoint: string | undefined;
    private activeAbort: AbortController | undefined;
    private readonly cache = new CompletionCache();
    private unreachableAttempts = 0;
    private retryAfter = 0;
    private unsupportedModelKey: string | undefined;

    constructor(
        private readonly observer?: CompletionObserver,
        private readonly cloudApiKey: CloudApiKeyProvider = async () => undefined,
    ) {
    }

    async provideInlineCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.InlineCompletionContext,
        token: vscode.CancellationToken,
    ): Promise<vscode.InlineCompletionItem[] | undefined> {
        const config = getConfig();
        if (!shouldComplete(document, context, token, config)) {
            return undefined;
        }
        if (this.isCloudDisabled(config)) {
            return undefined;
        }
        if (this.unsupportedModelKey === modelKey(config)) {
            return undefined;
        }
        if (Date.now() < this.retryAfter) {
            this.setState('unreachable', config);
            return undefined;
        }

        this.activeAbort?.abort();
        const abort = new AbortController();
        this.activeAbort = abort;
        const cancellation = token.onCancellationRequested(() => abort.abort());

        const prompt = buildFimPrompt({
            lines: document.getText().split('\n'),
            line: position.line,
            character: position.character,
            prefixLines: config.prefixLines,
            suffixLines: config.suffixLines,
            languageId: document.languageId,
            path: vscode.workspace.asRelativePath(document.uri),
        });

        try {
            const cached = this.cache.get(config.model, prompt.prefix, prompt.suffix);
            if (cached !== undefined) {
                if (Date.now() >= this.retryAfter) {
                    this.setState('ready', config);
                }
                return cached.trim().length === 0 || abort.signal.aborted
                    ? undefined
                    : [new vscode.InlineCompletionItem(cached, new vscode.Range(position, position))];
            }

            if (context.triggerKind !== vscode.InlineCompletionTriggerKind.Invoke) {
                await waitForDebounce(config.debounceMs, abort.signal);
            }
            if (abort.signal.aborted) {
                return undefined;
            }

            this.setState('generating', config);
            logDebug(`completion request (model=${config.model}, prefixChars=${prompt.prefix.length}, suffixChars=${prompt.suffix.length}, maxTokens=${config.maxTokens}, timeoutMs=${config.timeoutMs}, multiline=${config.multiline})`);
            const result = await (await this.clientFor(config)).generate({
                model: config.model,
                prompt: prompt.prefix,
                suffix: prompt.suffix,
                keep_alive: config.keepAlive,
                options: {
                    temperature: 0,
                    num_predict: config.maxTokens,
                    num_ctx: NUM_CTX,
                    ...(config.multiline ? {} : { stop: SINGLE_LINE_STOP }),
                },
            }, { timeoutMs: config.timeoutMs, signal: abort.signal });

            if (token.isCancellationRequested || abort.signal.aborted) {
                return undefined;
            }

            logDebug(`completion response (model=${result.model}, responseChars=${result.response.length}, doneReason=${result.done_reason ?? 'unknown'}, promptTokens=${result.prompt_eval_count ?? 'unknown'}, outputTokens=${result.eval_count ?? 'unknown'}, totalDurationMs=${durationMs(result.total_duration)})`);
            const completion = postprocessCompletion(result.response, prompt.prefix, prompt.suffix);
            if (completion === undefined) {
                this.recordReachable(config);
                return undefined;
            }
            this.cache.set(config.model, prompt.prefix, prompt.suffix, completion);
            this.recordReachable(config);
            return [new vscode.InlineCompletionItem(completion, new vscode.Range(position, position))];
        } catch (error) {
            this.report(error, config);
            return undefined;
        } finally {
            cancellation.dispose();
            if (this.activeAbort === abort) {
                this.activeAbort = undefined;
            }
        }
    }

    async initialize(): Promise<void> {
        const config = getConfig();
        this.unsupportedModelKey = undefined;
        if (!config.enabled) {
            this.setState('disabled', config);
            return;
        }
        if (this.isCloudDisabled(config)) {
            return;
        }

        try {
            const client = await this.clientFor(config);
            logDebug(`completion initialization (model=${config.model}, validationTimeoutMs=${config.timeoutMs}, warmTimeoutMs=${WARM_TIMEOUT_MS})`);
            const model = await client.showModel(config.model, { timeoutMs: config.timeoutMs });
            if (!model.capabilities.includes('insert')) {
                this.unsupportedModelKey = modelKey(config);
                this.setState('model-unsupported', config);
                logWarn(`configured model does not declare Ollama FIM support (model=${config.model})`);
                return;
            }
            this.setState('ready', config);
            await client.generate({
                model: config.model,
                prompt: '',
                keep_alive: config.keepAlive,
                options: {
                    temperature: 0,
                    num_predict: 1,
                    num_ctx: NUM_CTX,
                    ...(config.multiline ? {} : { stop: SINGLE_LINE_STOP }),
                },
            }, { timeoutMs: WARM_TIMEOUT_MS });
            this.recordReachable(config);
        } catch (error) {
            this.report(error, config);
        }
    }

    private async clientFor(config: localCompletionConfig): Promise<OllamaClient> {
        if (this.client === undefined || this.clientEndpoint !== config.endpoint) {
            if (this.clientEndpoint !== undefined) {
                this.cache.clear();
            }
            const apiKey = isDirectCloudEndpoint(config.endpoint) ? await this.cloudApiKey() : undefined;
            if (isDirectCloudEndpoint(config.endpoint) && apiKey === undefined) {
                throw new OllamaError('authentication', 'OLLAMA_API_KEY is required for direct Ollama Cloud access');
            }
            this.client = new OllamaClient(config.endpoint, fetch, apiKey);
            this.clientEndpoint = config.endpoint;
        }
        return this.client;
    }

    private isCloudDisabled(config: localCompletionConfig): boolean {
        if (!isCloudModel(config.endpoint, config.model) || config.allowCloudModels) {
            return false;
        }
        this.setState('cloud-disabled', config);
        return true;
    }

    private setState(state: CompletionState, config: localCompletionConfig): void {
        this.observer?.setState(state, isCloudModel(config.endpoint, config.model));
    }

    private recordReachable(config: localCompletionConfig): void {
        this.unreachableAttempts = 0;
        this.retryAfter = 0;
        this.setState('ready', config);
    }

    private report(error: unknown, config: localCompletionConfig): void {
        if (!(error instanceof OllamaError)) {
            logError('completion failed', error);
            this.setState('ready', config);
            return;
        }
        if (error.kind === 'aborted') {
            return;
        }
        if (error.kind === 'unreachable') {
            const delay = Math.min(INITIAL_BACKOFF_MS * 2 ** this.unreachableAttempts, MAX_BACKOFF_MS);
            this.unreachableAttempts++;
            this.retryAfter = Date.now() + delay;
            this.setState('unreachable', config);
        } else if (error.kind === 'model-not-found') {
            this.setState('model-missing', config);
            this.observer?.onModelMissing(config.model);
        } else if (error.kind === 'authentication') {
            this.setState('cloud-auth-required', config);
        } else {
            this.setState('ready', config);
        }
        logWarn(`completion failed (${error.kind}): ${error.message}`);
    }
}

function modelKey(config: localCompletionConfig): string {
    return `${config.endpoint}\0${config.model}`;
}

function durationMs(nanoseconds: number | undefined): string {
    return nanoseconds === undefined ? 'unknown' : (nanoseconds / 1_000_000).toFixed(0);
}

function waitForDebounce(delayMs: number, signal: AbortSignal): Promise<void> {
    if (delayMs === 0 || signal.aborted) {
        return Promise.resolve();
    }

    return new Promise(resolve => {
        const timer = setTimeout(done, delayMs);
        signal.addEventListener('abort', done, { once: true });

        function done(): void {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
        }
    });
}

function shouldComplete(
    document: vscode.TextDocument,
    context: vscode.InlineCompletionContext,
    token: vscode.CancellationToken,
    config: localCompletionConfig,
): boolean {
    return config.enabled
        && !token.isCancellationRequested
        && !document.isUntitled
        && document.lineCount <= MAX_DOCUMENT_LINES
        && !config.disabledLanguages.includes(document.languageId)
        // The IntelliSense widget is open and has a selection; ghost text would fight it.
        && context.selectedCompletionInfo === undefined;
}

