import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getProvider } from '@volant/shared/providers';
import { createEmptyServerFields, profileToServerFields, toServerFields, toServerPair } from './server-endpoint.ts';

describe('服务器设置表单', () => {
  it('服务商预设与表单互相转换后保持一致', () => {
    const [profile] = getProvider('qq').serverProfiles;
    assert.ok(profile);
    const fields = profileToServerFields(profile);
    const servers = toServerPair(fields);
    assert.deepEqual(servers, { imap: profile.imap, smtp: profile.smtp[0] });
    assert.ok(servers);
    assert.deepEqual(toServerFields(servers), fields);
  });

  it('去掉主机名两端的空白', () => {
    const fields = createEmptyServerFields();
    fields.imap.host = ' imap.example.com ';
    fields.smtp.host = 'smtp.example.com';
    assert.equal(toServerPair(fields)?.imap.host, 'imap.example.com');
  });

  it('缺少主机名或端口不合法时视为没有填完整', () => {
    const fields = createEmptyServerFields();
    assert.equal(toServerPair(fields), null);
    fields.imap.host = 'imap.example.com';
    fields.smtp.host = 'smtp.example.com';
    for (const port of ['', '0', '65536', '99.5', 'abc']) {
      fields.smtp.port = port;
      assert.equal(toServerPair(fields), null, `端口 ${port || '（空）'}`);
    }
  });
});
