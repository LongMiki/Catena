/**
 * Turns browser/storage exceptions into "what happened + what to do next".
 * The raw message stays available for `title`/debugging; the UI shows this.
 */
export function friendlyStorageMessage(raw: string | null | undefined): string {
  const text = (raw ?? '').trim().replace(/[。.!！]+$/, '');
  if (!text) return '本地存储不可用。请重试，或导出备份后换浏览器恢复。';
  if (/quota|QuotaExceeded|storage full|空间不足/i.test(text)) {
    return '本地存储空间不足。请先导出备份，再清理浏览器存储或换一个浏览器继续。';
  }
  if (/InvalidState|invalid state|indexedDB|IndexedDB|IDB/i.test(text)) {
    return '浏览器本地存储不可用。请确认未处于无痕模式，重试一次；仍失败可导出备份后换浏览器恢复。';
  }
  if (/VersionError|blocked|locked|占用/i.test(text)) {
    return '本地数据库被其他标签页占用。请关闭其他 Catena 标签页后重试。';
  }
  if (/读取|无法打开/.test(text)) {
    return '无法读取本地项目。请重试，或从项目文件里选择备份 ZIP 恢复。';
  }
  return `${text}。请重试，或导出备份后换浏览器恢复。`;
}
