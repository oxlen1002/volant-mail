import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiServiceId } from '@volant/shared/ai';
import { recommendModel, selectTextModels } from '../../src/ai/ai-service-profiles.ts';

function recommend(serviceId: AiServiceId, models: string[]): string | null {
  return recommendModel(serviceId, selectTextModels(models));
}

describe('模型推荐', () => {
  it('去掉不能处理文字的模型，并把新版本排在前面', () => {
    assert.deepEqual(
      selectTextModels(['glm-4.7-flash', 'embedding-3', 'glm-5.10', 'cogview-image-1', 'glm-5.3', 'whisper-1', 'glm-5.3']),
      ['glm-5.10', 'glm-5.3', 'glm-4.7-flash'],
    );
  });

  it('优先推荐又快又便宜的最新型号', () => {
    assert.equal(recommend('deepseek', ['deepseek-v4-pro', 'deepseek-flash']), 'deepseek-flash');
    assert.equal(recommend('qwen', ['qwen4-max', 'qwen-plus', 'qwen3.6-flash', 'text-embedding-v4']), 'qwen-plus');
    assert.equal(recommend('zhipu', ['glm-5.4', 'glm-4.7-flash', 'glm-5.3-flash']), 'glm-5.3-flash');
    assert.equal(recommend('doubao', ['doubao-seed-2-0-turbo-260815', 'doubao-seed-2-2-turbo-261215', 'doubao-embedding-large']), 'doubao-seed-2-2-turbo-261215');
    assert.equal(recommend('openai', ['gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-terra', 'gpt-image-2']), 'gpt-6.1-terra');
    assert.equal(recommend('gemini', ['models/gemini-2.5-flash', 'models/gemini-helium']), 'models/gemini-helium');
    assert.equal(recommend('claude', ['claude-fable-5-2', 'claude-opus-5-6', 'claude-haiku-5-5']), 'claude-opus-5-6');
  });

  it('没有认识的型号时取列表里的第一个，列表为空时返回空', () => {
    assert.equal(recommend('ollama', ['qwen3:8b']), 'qwen3:8b');
    assert.equal(recommend('custom', []), null);
  });
});
