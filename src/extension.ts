import * as vscode from 'vscode';
import { CompletionObserver, InlineCompletionProvider } from './completion/provider';
import { CONFIG_SECTION, getConfig } from './config';
import { logInfo, setLogLevel, setLogSink } from './lib/logger';
import { CompletionStatusBar } from './ui/statusBar';

const OUTPUT_CHANNEL_NAME = 'Local Completion';
const SELECTOR: vscode.DocumentSelector = { scheme: 'file' };
const TOGGLE_COMMAND = 'localCompletion.toggle';
const TRIGGER_COMMAND = 'localCompletion.trigger';
const SET_CLOUD_API_KEY_COMMAND = 'localCompletion.setCloudApiKey';
const CLOUD_API_KEY_SECRET = 'ollamaCloudApiKey';
const SAFE_MODEL_NAME = /^[a-zA-Z0-9_./:-]+$/;

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
    context.subscriptions.push(output);
    setLogSink(line => output.appendLine(line));

    const status = new CompletionStatusBar(TOGGLE_COMMAND);
    context.subscriptions.push(status);

    const missingModels = new Set<string>();
    const observer: CompletionObserver = {
        setState: (state, cloud) => status.setState(state, cloud),
        onModelMissing: model => showMissingModel(model, missingModels),
    };
    const provider = new InlineCompletionProvider(observer, () => cloudApiKey(context.secrets));
    context.subscriptions.push(vscode.languages.registerInlineCompletionItemProvider(SELECTOR, provider));
    context.subscriptions.push(vscode.commands.registerCommand(TOGGLE_COMMAND, toggleEnabled));
    context.subscriptions.push(vscode.commands.registerCommand(TRIGGER_COMMAND, () =>
        vscode.commands.executeCommand('editor.action.inlineSuggest.trigger')));
    context.subscriptions.push(vscode.commands.registerCommand(SET_CLOUD_API_KEY_COMMAND, async () => {
        const apiKey = await vscode.window.showInputBox({
            prompt: 'Ollama Cloud API key',
            password: true,
            ignoreFocusOut: true,
        });
        if (apiKey === undefined) {
            return;
        }
        await context.secrets.store(CLOUD_API_KEY_SECRET, apiKey.trim());
        void provider.initialize();
    }));
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration(`${CONFIG_SECTION}.logLevel`)) {
            setLogLevel(getConfig().logLevel);
        }
        if (event.affectsConfiguration(`${CONFIG_SECTION}.enabled`)
            || event.affectsConfiguration(`${CONFIG_SECTION}.endpoint`)
            || event.affectsConfiguration(`${CONFIG_SECTION}.model`)
            || event.affectsConfiguration(`${CONFIG_SECTION}.allowCloudModels`)) {
            void provider.initialize();
        }
    }));

    const config = getConfig();
    setLogLevel(config.logLevel);
    logInfo(`activated (endpoint=${config.endpoint}, model=${config.model}, enabled=${config.enabled})`);
    void provider.initialize();
}

export function deactivate(): void {
    setLogSink(undefined);
}

async function toggleEnabled(): Promise<void> {
    const configuration = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const enabled = configuration.get<boolean>('enabled') ?? true;
    await configuration.update('enabled', !enabled, vscode.ConfigurationTarget.Global);
}

function showMissingModel(model: string, missingModels: Set<string>): void {
    if (missingModels.has(model)) {
        return;
    }
    missingModels.add(model);
    void vscode.window.showWarningMessage(
        `The Ollama model '${model}' is not installed.`,
        'Pull model',
    ).then(action => {
        if (action === 'Pull model') {
            pullModel(model);
        }
    });
}

function pullModel(model: string): void {
    if (!SAFE_MODEL_NAME.test(model)) {
        logInfo(`refusing to pull model with unsupported name: ${model}`);
        return;
    }
    const terminal = vscode.window.createTerminal('Local Completion');
    terminal.show();
    terminal.sendText(`ollama pull ${model}`);
}

async function cloudApiKey(secrets: vscode.SecretStorage): Promise<string | undefined> {
    const stored = await secrets.get(CLOUD_API_KEY_SECRET);
    return stored?.trim() || process.env.OLLAMA_API_KEY?.trim() || undefined;
}
