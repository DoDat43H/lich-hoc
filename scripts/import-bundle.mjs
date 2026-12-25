import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const file = process.argv[2];
if (!file) throw new Error('Thiếu tệp gói triển khai.');
const format = JSON.parse(await readFile(file,'utf8'));
const pathPattern = /^(?:package(?:-lock)?\.json|(?:public|lib|scripts|test)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)$/;
if (format.version !== 1 || !Array.isArray(format.files) || format.files.length > 100) throw new Error('Gói không đúng định dạng.');
const entries = new Map();
let size = 0;
for (const item of format.files) {
  if (!pathPattern.test(item?.path || '') || item.path.split('/').some(part => part.startsWith('.')) || entries.has(item.path) || typeof item.base64 !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(item.base64)) {
    throw new Error('Gói chứa đường dẫn hoặc dữ liệu không hợp lệ.');
  }
  const buffer = Buffer.from(item.base64,'base64');
  size += buffer.length;
  if (size > 4 * 1024 * 1024 || createHash('sha256').update(buffer).digest('hex') !== item.sha256) throw new Error('Gói quá lớn hoặc tệp không khớp mã kiểm tra.');
  entries.set(item.path,buffer);
}
for (const path of ['package.json','package-lock.json','public/index.html','scripts/publish-pages.mjs']) {
  if (!entries.has(path)) throw new Error('Gói thiếu tệp cần thiết.');
}
for (const [path,buffer] of entries) {
  const output = resolve(process.cwd(),path);
  await mkdir(dirname(output),{ recursive:true });
  await writeFile(output,buffer);
}
console.log(`Đã giải gói ${entries.size} tệp dự án.`);
