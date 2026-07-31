import * as vscode from 'vscode';
import type { LogLevel } from './lib/logger';

export const CONFIG_SECTION = 'localCompletion';

const MULTILINE_TIMEOUT_MS = 4000;

export interface localCompletionConfig {
    enabled: boolean;
    endpoint: string;
    model: string;
    allowCloudModels: boolean;
    logLevel: LogLevel;
    multiline: boolean;
    debounceMs: number;
    timeoutMs: number;
    prefixLines: number;
    suffixLines: number;
    maxTokens: number;
    keepAlive: string;
    disabledLanguages: string[];
}

export function getConfig(): localCompletionConfig {
    const raw = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const multiline = read<boolean>(raw, 'multiline');

    return {
        enabled: read<boolean>(raw, 'enabled'),
        endpoint: read<string>(raw, 'endpoint').trim().replace(/\/+$/, ''),
        model: read<string>(raw, 'model').trim(),
        allowCloudModels: read<boolean>(raw, 'allowCloudModels'),
        logLevel: read<LogLevel>(raw, 'logLevel'),
        multiline,
        debounceMs: read<number>(raw, 'debounceMs'),
        timeoutMs: multiline && !isSetByUser(raw, 'timeoutMs')
            ? MULTILINE_TIMEOUT_MS
            : read<number>(raw, 'timeoutMs'),
        prefixLines: read<number>(raw, 'prefixLines'),
        suffixLines: read<number>(raw, 'suffixLines'),
        maxTokens: read<number>(raw, 'maxTokens'),
        keepAlive: read<string>(raw, 'keepAlive').trim(),
        disabledLanguages: read<string[]>(raw, 'disabledLanguages'),
    };
}

// Defaults live only in package.json; undefined here means the two have drifted apart, which is a
// packaging bug rather than a runtime condition.
function read<T>(raw: vscode.WorkspaceConfiguration, key: string): T {
    const value = raw.get<T>(key);
    if (value === undefined) {
        throw new Error(`${CONFIG_SECTION}.${key} has no contributed default`);
    }
    return value;
}

function isSetByUser(raw: vscode.WorkspaceConfiguration, key: string): boolean {
    const inspected = raw.inspect(key);
    return inspected?.globalValue !== undefined
        || inspected?.workspaceValue !== undefined
        || inspected?.workspaceFolderValue !== undefined;
}
