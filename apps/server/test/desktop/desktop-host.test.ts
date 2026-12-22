import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { DesktopHost, type HostReport } from '../../src/desktop/desktop-host.ts';
import { connectHostStandIn } from '../support/host-stand-in.ts';

const WINDOW_COMMAND = { browserPath: 'C:/browser.exe', windowArguments: ['--app=http://localhost:1/launch'] };

describe('与桌面程序的通信', () => {
  it('打开窗口的指令带有完整的启动参数，等对方答复后返回结果', async () => {
    const { host, standIn } = connectHostStandIn();
    assert.equal(await host.showWindow(WINDOW_COMMAND), true);
    assert.deepEqual(standIn.instructions, [{ type: 'show-window', browserPath: 'C:/browser.exe', arguments: WINDOW_COMMAND.windowArguments }]);
  });

  it('留意别人打开的窗口时，同样等到窗口出现才返回', async () => {
    const { host, standIn } = connectHostStandIn();
    standIn.showsWindowsPromptly = false;
    const result = host.watchWindow();
    await standIn.waitFor('watch-window');
    standIn.report({ type: 'window-shown', isShown: false });
    assert.equal(await result, false);
  });

  it('忽略开头的字节顺序标记、空行与没有写完的内容', async () => {
    const input = new PassThrough();
    const reports: HostReport[] = [];
    new DesktopHost(input, new PassThrough()).subscribe((report) => reports.push(report));
    input.write('\uFEFF{"type":"compose"}\r\n\r\n{"type":"open","messageId":7}\n{"type":"sync');
    input.end();
    await once(input, 'close');
    assert.deepEqual(reports, [{ type: 'compose' }, { type: 'open', messageId: 7 }]);
  });

  it('对方在答复之前消失时视为没有打开，之后不再写入', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const host = new DesktopHost(input, output);
    const result = host.showWindow(WINDOW_COMMAND);
    input.end();
    assert.equal(await result, false);
    assert.equal(host.isConnected, false);
    output.read();
    host.send({ type: 'watch-window' });
    assert.equal(output.read(), null);
  });

  it('主动断开之前发出的内容都会送达', async () => {
    const { host, standIn } = connectHostStandIn();
    host.send({ type: 'set-login-item', isEnabled: true });
    await host.disconnect();
    assert.deepEqual(await standIn.waitFor('set-login-item'), { type: 'set-login-item', isEnabled: true });
    await host.whenDisconnected;
    assert.equal(host.isConnected, false);
  });
});
