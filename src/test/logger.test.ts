import * as assert from 'assert';
import { logDebug, logInfo, setLogLevel, setLogSink } from '../lib/logger';

suite('logger', () => {
    teardown(() => {
        setLogLevel('info');
        setLogSink(undefined);
    });

    test('suppresses debug output until explicitly enabled', () => {
        const lines: string[] = [];
        setLogSink(line => lines.push(line));

        logDebug('hidden');
        logInfo('visible');

        assert.strictEqual(lines.length, 1);
        assert.ok(lines[0].endsWith('[INFO] visible'));
    });

    test('emits debug output when enabled', () => {
        const lines: string[] = [];
        setLogSink(line => lines.push(line));
        setLogLevel('debug');

        logDebug('request started');

        assert.strictEqual(lines.length, 1);
        assert.ok(lines[0].endsWith('[DEBUG] request started'));
    });
});