/** 触发浏览器下载；服务端会以附件形式返回并带上正确的文件名 */
export function downloadFile(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.click();
}
