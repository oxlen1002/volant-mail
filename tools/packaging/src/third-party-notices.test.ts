import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PROJECT_DIR } from './packaging-paths.ts';
import { composeThirdPartyNotices } from './third-party-notices.ts';

const MODULES_DIR = path.join(PROJECT_DIR, 'node_modules');

function readTitles(notices: string): string[] {
  return notices.split(/\n\n={78}\n/).slice(1).map((section) => section.split('\n')[0] ?? '');
}

describe('第三方许可声明', () => {
  it('每个用到的包只列一次，附带许可全文，不列项目自己的代码', async () => {
    const notices = await composeThirdPartyNotices(
      [
        path.join(MODULES_DIR, 'fastify', 'fastify.js'),
        path.join(MODULES_DIR, 'fastify', 'lib', 'server.js'),
        path.join(MODULES_DIR, '@vue', 'shared', 'dist', 'shared.esm-bundler.js'),
        path.join(PROJECT_DIR, 'apps', 'server', 'src', 'main.ts'),
        '\0rolldown/runtime.js',
      ],
      { isOffline: true },
    );
    const titles = readTitles(notices);
    assert.equal(titles.length, 3);
    assert.match(titles[0] ?? '', /^Node\.js v\d/);
    assert.match(titles[1] ?? '', /^@vue\/shared [\d.]+ · MIT$/);
    assert.match(titles[2] ?? '', /^fastify [\d.]+ · MIT$/);
    assert.match(notices, /Permission is hereby granted, free of charge/);
  });

  it('依赖里再嵌套的包按最里层的那个计算；没有许可文件时给出主页', async () => {
    const workDir = await mkdtemp(path.join(tmpdir(), 'volant-notices-'));
    try {
      const packageDir = path.join(workDir, 'node_modules', 'outer', 'node_modules', '@scope', 'inner');
      await mkdir(path.join(packageDir, 'lib'), { recursive: true });
      await writeFile(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@scope/inner', version: '2.0.0', license: 'ISC', homepage: 'https://inner.example' }));
      const notices = await composeThirdPartyNotices([path.join(packageDir, 'lib', 'index.js')], { isOffline: true });
      assert.deepEqual(readTitles(notices).slice(1), ['@scope/inner 2.0.0 · ISC']);
      assert.match(notices, /https:\/\/inner\.example$/);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});
