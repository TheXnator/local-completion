import * as vscode from 'vscode';
import type { CompletionState } from '../completion/provider';

export class CompletionStatusBar implements vscode.Disposable {
    private readonly item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);

    constructor(command: string) {
        this.item.command = command;
        this.setState('generating');
        this.item.show();
    }

    setState(state: CompletionState, cloud: boolean = false): void {
        const presentation = STATUS_PRESENTATIONS[state];
        this.item.text = cloud ? `${presentation.text} $(cloud)` : presentation.text;
        this.item.tooltip = cloud
            ? `Cloud-backed model: your code is sent to Ollama Cloud. ${presentation.tooltip}`
            : presentation.tooltip;
    }

    dispose(): void {
        this.item.dispose();
    }
}

const STATUS_PRESENTATIONS: Readonly<Record<CompletionState, { text: string; tooltip: string }>> = {
    disabled: {
        text: '$(circle-slash) Local Completion',
        tooltip: 'Local Completion is disabled. Click to enable.',
    },
    generating: {
        text: '$(sync~spin) Local Completion',
        tooltip: 'Local Completion is generating.',
    },
    ready: {
        text: '$(check) Local Completion',
        tooltip: 'Local Completion is ready. Click to disable.',
    },
    unreachable: {
        text: '$(plug) Local Completion',
        tooltip: 'Ollama is unreachable. Retrying after backoff.',
    },
    'model-missing': {
        text: '$(warning) Local Completion',
        tooltip: 'The configured Ollama model is not installed.',
    },
    'model-unsupported': {
        text: '$(warning) Local Completion',
        tooltip: 'The configured model does not support Ollama fill-in-the-middle completions.',
    },
    'cloud-disabled': {
        text: '$(lock) Local Completion',
        tooltip: 'Cloud models are disabled. Enable localCompletion.allowCloudModels to send code to Ollama Cloud.',
    },
    'cloud-auth-required': {
        text: '$(key) Local Completion',
        tooltip: 'Direct Ollama Cloud access needs an API key. Run Local Completion: Set Cloud API Key.',
    },
};