export interface GenerateOptions {
    temperature: number;
    num_predict: number;
    num_ctx?: number;
    stop?: string[];
}

export interface GenerateRequestBody {
    model: string;
    prompt: string;
    suffix?: string;
    stream: false;
    /** Duration string such as "30m", or "-1" to keep the model resident indefinitely. */
    keep_alive?: string;
    options: GenerateOptions;
}

export type GenerateParams = Omit<GenerateRequestBody, 'stream'>;

export interface GenerateResponse {
    model: string;
    response: string;
    done: boolean;
    done_reason?: string;
    prompt_eval_count?: number;
    eval_count?: number;
    eval_duration?: number;
    total_duration?: number;
}

export interface ModelInfo {
    name: string;
    /** Absent on older Ollama versions. FIM-capable models include "insert". */
    capabilities?: string[];
}

export interface TagsResponse {
    models: ModelInfo[];
}

export interface ShowResponse {
    capabilities: string[];
}

export interface ErrorResponse {
    error: string;
}
