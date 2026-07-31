const OLLAMA_CLOUD_ORIGIN = 'https://ollama.com';

export function isDirectCloudEndpoint(endpoint: string): boolean {
    try {
        return new URL(endpoint).origin === OLLAMA_CLOUD_ORIGIN;
    } catch {
        return false;
    }
}

export function isCloudModel(endpoint: string, model: string): boolean {
    return isDirectCloudEndpoint(endpoint) || model.endsWith('-cloud');
}