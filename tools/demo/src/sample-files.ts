import { randomBytes } from 'node:crypto';

/** 只含一页英文文字的最小 PDF，足以检验附件预览 */
export function createPdf(title: string, lines: string[]): Buffer {
  const escapeText = (text: string): string => text.replace(/[\\()]/g, '\\$&');
  const content = [
    'BT /F1 22 Tf 64 760 Td',
    `(${escapeText(title)}) Tj`,
    '/F1 12 Tf 0 -36 Td 18 TL',
    ...lines.map((line) => `(${escapeText(line)}) Tj T*`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const tableOffset = body.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${tableOffset}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** 只用来展示图标与大小的占位附件 */
export function createPlaceholderFile(kilobytes: number): Buffer {
  return randomBytes(kilobytes * 1024);
}

export function createCalendarInvite(options: { title: string; startsAt: Date; durationMinutes: number; location: string }): string {
  const format = (date: Date): string => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Volant//Demo//CN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${options.startsAt.getTime()}@yunshan.example`,
    `DTSTAMP:${format(new Date())}`,
    `DTSTART:${format(options.startsAt)}`,
    `DTEND:${format(new Date(options.startsAt.getTime() + options.durationMinutes * 60_000))}`,
    `SUMMARY:${options.title}`,
    `LOCATION:${options.location}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
