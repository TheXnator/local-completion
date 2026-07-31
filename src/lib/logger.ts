export type LogSink = (line: string) => void;
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

let sink: LogSink | undefined;
let minimumLevel: LogLevel = 'info';

export function setLogSink(next: LogSink | undefined): void {
    sink = next;
}

export function setLogLevel(level: LogLevel): void {
    minimumLevel = level;
}

export function logDebug(message: string): void {
    emit('debug', message);
}

export function logInfo(message: string): void {
    emit('info', message);
}

export function logWarn(message: string): void {
    emit('warn', message);
}

export function logError(message: string, error?: unknown): void {
    emit('error', error === undefined ? message : `${message}: ${describe(error)}`);
}

function emit(level: LogLevel, message: string): void {
    if (LEVELS[level] < LEVELS[minimumLevel]) {
        return;
    }
    sink?.(`[${new Date().toISOString()}] [${level.toUpperCase()}] ${message}`);
}

const LEVELS: Readonly<Record<LogLevel, number>> = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
};

function describe(error: unknown): string {
    if (error instanceof Error) {
        return error.stack ?? `${error.name}: ${error.message}`;
    }
    return String(error);
}
