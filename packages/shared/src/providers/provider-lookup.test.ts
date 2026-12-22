import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROVIDER_CATALOG } from './provider-catalog.ts';
import { extractDomain, findProviderByDomain, findProviderByMxHosts } from './provider-lookup.ts';
import { PROVIDER_IDS } from './provider-types.ts';

describe('服务商目录', () => {
  it('覆盖全部 14 家服务商，且分类数量与设计一致', () => {
    assert.deepEqual(PROVIDER_CATALOG.map((provider) => provider.id), [...PROVIDER_IDS]);
    assert.equal(PROVIDER_CATALOG.filter((provider) => provider.category === 'personal').length, 9);
    assert.equal(PROVIDER_CATALOG.filter((provider) => provider.category === 'business').length, 5);
  });

  it('所有线路都强制加密，且线路标识在服务商内唯一', () => {
    for (const provider of PROVIDER_CATALOG) {
      const profileIds = provider.serverProfiles.map((profile) => profile.id);
      assert.equal(new Set(profileIds).size, profileIds.length, provider.id);
      for (const profile of provider.serverProfiles) {
        for (const endpoint of [profile.imap, ...profile.smtp]) {
          assert.notEqual(endpoint.security, 'none', `${provider.id}/${profile.id}`);
        }
      }
    }
  });
});

describe('按邮箱域名识别', () => {
  const cases: Array<[string, string, string]> = [
    ['user@gmail.com', 'gmail', 'default'],
    ['user@foxmail.com', 'qq', 'default'],
    ['user@YEAH.net', 'netease-163', 'yeah'],
    ['user@vip.163.com', 'netease-163', 'vip'],
    ['user@126.com', 'netease-126', 'default'],
    ['user@me.com', 'icloud', 'default'],
    ['user@hotmail.com', 'outlook', 'personal'],
    ['user@contoso.onmicrosoft.com', 'outlook', 'microsoft-365'],
    ['user@zohomail.cn', 'zoho', 'china'],
    ['user@aliyun.com', 'aliyun-qiye', 'personal'],
  ];
  for (const [email, providerId, profileId] of cases) {
    it(`${email} → ${providerId}/${profileId}`, () => {
      const match = findProviderByDomain(extractDomain(email));
      assert.equal(match?.provider.id, providerId);
      assert.equal(match?.serverProfile.id, profileId);
    });
  }

  it('不会把相似域名误判为官方域名', () => {
    assert.equal(findProviderByDomain('evilqq.com'), null);
    assert.equal(findProviderByDomain('qq.com.attacker.net'), null);
  });
});

describe('按 MX 记录识别企业域名', () => {
  const cases: Array<[string[], string, string]> = [
    [['mxbiz1.qq.com', 'mxbiz2.qq.com'], 'tencent-exmail', 'mainland'],
    [['mxn.mxhichina.com'], 'aliyun-qiye', 'mainland'],
    [['mx1.sg.aliyun.com'], 'aliyun-qiye', 'singapore'],
    [['mx1.feishu.cn.'], 'feishu', 'feishu'],
    [['mx1.larksuite.com'], 'feishu', 'lark'],
    [['mx.zoho.com'], 'zoho', 'global-organization'],
    [['mx.zoho.com.cn'], 'zoho', 'china-organization'],
    [['contoso-com.mail.protection.outlook.com'], 'outlook', 'microsoft-365'],
    [['alt1.aspmx.l.google.com'], 'gmail', 'default'],
    [['in1-smtp.messagingengine.com'], 'fastmail', 'default'],
  ];
  for (const [mxHosts, providerId, profileId] of cases) {
    it(`${mxHosts[0]} → ${providerId}/${profileId}`, () => {
      const match = findProviderByMxHosts(mxHosts);
      assert.equal(match?.provider.id, providerId);
      assert.equal(match?.serverProfile.id, profileId);
    });
  }

  it('未知 MX 返回 null，交给通用探测', () => {
    assert.equal(findProviderByMxHosts(['mail.example.org']), null);
  });
});
