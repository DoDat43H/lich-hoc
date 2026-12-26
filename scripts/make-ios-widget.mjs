import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLASS_IDS } from '../public/calendar.mjs';
import { GRADE10_CLASS_IDS } from '../public/grade10.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const name = 'Lịch học hôm nay';
const config = { name, baseURL:'https://dodat43h.github.io/lich-hoc/', k43:CLASS_IDS, grade10:GRADE10_CLASS_IDS };
const body = await readFile(join(root,'widgets/ios/widget-body.js'),'utf8');
const script = `// Variables used by Scriptable.\n// icon-color: green; icon-glyph: calendar-alt;\n\nconst OPTIONS = ${JSON.stringify(config)};\n${body}`;
const dir = join(root,'public/widget');
await mkdir(dir,{ recursive:true });
await writeFile(join(dir,'lich-hoc-hom-nay.js'),script);
await writeFile(join(dir,'lich-hoc-hom-nay.scriptable'),JSON.stringify({ always_run_in_app:false, icon:{ color:'green', glyph:'calendar-alt' },name,script },null,2)+'\n');
