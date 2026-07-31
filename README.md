# Local Completion

Private, local-first inline code completions for VS Code, powered by Ollama. Suggestions appear as ghost text while you type and use fill-in-the-middle generation against the current file.

## Requirements

- VS Code 1.125 or newer
- [Ollama](https://ollama.com/) running locally
- A fill-in-the-middle-capable model. The default is [`granite-code:8b`](https://ollama.com/library/granite-code:8b).

Pull the default model before using the extension:

```powershell
ollama pull granite-code:8b
```

## Privacy

By default, requests go only to `http://localhost:11434`; your code stays on your machine. Cloud models are disabled by default. Enabling `localCompletion.allowCloudModels` permits requests to Ollama Cloud, and the status bar displays a cloud indicator whenever one is active.

Direct Ollama Cloud access uses either `OLLAMA_API_KEY` or the secret stored by **Local Completion: Set Cloud API Key**. API keys are never read from workspace settings.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `localCompletion.enabled` | `true` | Enables inline completions. |
| `localCompletion.endpoint` | `http://localhost:11434` | Ollama server base URL. |
| `localCompletion.model` | `granite-code:8b` | FIM-capable model to use. The model must declare Ollama's `insert` capability. |
| `localCompletion.allowCloudModels` | `false` | Explicitly permits cloud-backed models. |
| `localCompletion.logLevel` | `info` | Output-channel verbosity; `debug` includes timing and request metadata, never code or API keys. |
| `localCompletion.multiline` | `false` | Allows multi-line suggestions at higher latency. |
| `localCompletion.debounceMs` | `150` | Delay before automatic requests. |
| `localCompletion.timeoutMs` | `1500` | Per-request timeout; defaults to 4000 for multiline mode. |
| `localCompletion.prefixLines` | `100` | Current-file lines before the cursor. |
| `localCompletion.suffixLines` | `50` | Current-file lines after the cursor. |
| `localCompletion.maxTokens` | `64` | Maximum generated tokens. |
| `localCompletion.keepAlive` | `30m` | Ollama model residency duration. |
| `localCompletion.disabledLanguages` | `[]` | Language IDs excluded from completion. |

## Commands

- **Local Completion: Toggle** enables or disables the extension.
- **Local Completion: Trigger Inline Completion** requests a suggestion without debounce.
- **Local Completion: Set Cloud API Key** stores a direct Ollama Cloud key in VS Code SecretStorage.

## Development

```powershell
yarn test
yarn package:vsix
```

`yarn test` compiles the extension and runs the VS Code extension-host suite. `yarn package:vsix` builds a production bundle and creates an installable VSIX in the repository root.

The activation warm-up runs in the background with a 30-second deadline so a cold model can load without delaying the editor. `localCompletion.timeoutMs` remains the interactive completion deadline; increase it when debug logs show `/api/generate` timing out at that limit.