import * as assert from 'assert';
import * as vscode from 'vscode';

suite('extension wiring', () => {
    test('activates and registers its commands', async () => {
        const extension = vscode.extensions.all.find(candidate =>
            candidate.packageJSON.name === 'local-completions');
        assert.ok(extension, 'development extension was not found');

        await extension.activate();
        const commands = await vscode.commands.getCommands(true);

        assert.ok(commands.includes('localCompletion.toggle'));
        assert.ok(commands.includes('localCompletion.trigger'));
        assert.ok(commands.includes('localCompletion.setCloudApiKey'));
    });
});
