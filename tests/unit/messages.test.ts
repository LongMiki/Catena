import { describe, expect, it } from 'vitest';
import { friendlyStorageMessage } from '../../src/engines/messages';

describe('friendlyStorageMessage', () => {
  it('turns quota failures into an export-first instruction', () => {
    expect(friendlyStorageMessage('QuotaExceededError: The quota has been exceeded.'))
      .toContain('本地存储空间不足');
    expect(friendlyStorageMessage('QuotaExceededError: The quota has been exceeded.'))
      .toContain('导出备份');
  });

  it('explains private-mode / unavailable IndexedDB', () => {
    expect(friendlyStorageMessage('无法读取 IndexedDB 本地项目')).toContain('无痕模式');
    expect(friendlyStorageMessage('InvalidStateError')).toContain('浏览器本地存储不可用');
  });

  it('asks the author to close other tabs when the database is locked', () => {
    expect(friendlyStorageMessage('VersionError: The requested version is lower')).toContain('其他 Catena 标签页');
  });

  it('keeps unknown errors but still suggests a next step, without double punctuation', () => {
    const message = friendlyStorageMessage('写入失败。');
    expect(message.startsWith('写入失败。')).toBe(true);
    expect(message).toContain('请重试');
    expect(message).not.toContain('。。');
  });

  it('falls back safely when nothing was recorded', () => {
    expect(friendlyStorageMessage(null)).toContain('本地存储不可用');
  });
});
