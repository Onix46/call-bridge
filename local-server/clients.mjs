import {randomUUID} from 'node:crypto';
import {readFile, rename, rm, writeFile} from 'node:fs/promises';
import ExcelJS from 'exceljs';
import yauzl from 'yauzl';
import {normalize} from './routing.mjs';

export const maxExcelBytes = 8 * 1024 * 1024;
const maxExpandedBytes = 64 * 1024 * 1024;

// Validate the archive before ExcelJS loads all worksheet XML into memory.
function checkArchive(buffer) {
 return new Promise((resolve, reject) => {
  yauzl.fromBuffer(buffer, {lazyEntries:true}, (error, zip) => {
   if (error) return reject(error);
   const fail = error => {zip.close(); reject(error);};
   if (zip.entryCount > 512) return fail(Error('Слишком много частей в файле Excel'));
   let total = 0;
   zip.on('error', fail);
   zip.once('end', resolve);
   zip.on('entry', entry => {
    total += entry.uncompressedSize;
    if (total > maxExpandedBytes) return fail(Error('Слишком большой объём данных в файле Excel'));
    zip.openReadStream(entry, (error, stream) => {
     if (error) return fail(error);
     stream.once('error', fail);
     stream.once('end', () => zip.readEntry());
     stream.resume();
    });
   });
   zip.readEntry();
  });
 });
}

async function parseClients(buffer) {
 const book = new ExcelJS.Workbook();
 await book.xlsx.load(buffer);
 const sheet = book.worksheets[0];
 if (!sheet) throw Error('В файле Excel нет листов');
 const hasCrmId = ['id в crm', 'crm id'].includes(sheet.getCell('F1').text.trim().toLowerCase());
 const clients = new Map();
 sheet.eachRow((row, i) => {
  if (i === 1) return;
  const number = normalize(row.getCell(1).text);
  if (!number) return;
  const item = {name:row.getCell(2).text, company:row.getCell(3).text, note:row.getCell(4).text, manager:row.getCell(5).text};
  const crmId = hasCrmId ? row.getCell(6).text.trim() : '';
  if (crmId) item.crmId = crmId;
  if (!clients.has(number)) clients.set(number, []);
  clients.get(number).push(item);
 });
 return clients;
}

export function clientDirectory(path = 'clients.xlsx') {
 let customers = new Map();
 let loaded = false;
 let error = false;
 const apply = (next, present) => {
  customers = next;
  loaded = present;
  error = false;
  return customers.size;
 };
 return {
  lookup: number => customers.get(normalize(number)) ?? [],
  status: () => ({loaded, count:customers.size, error}),
  async reload() {
   try {
    const data = await readFile(path);
    return apply(await parseClients(data), true);
   } catch (e) {
    if (e.code === 'ENOENT') return apply(new Map(), false);
    error = true;
    throw Error('Не удалось прочитать clients.xlsx. Проверьте файл и повторите загрузку.');
   }
  },
  async importFile(buffer) {
   if (!buffer.length || buffer.length > maxExcelBytes) throw Error('Выберите файл .xlsx размером до 8 МБ');
   let next;
   try {
    await checkArchive(buffer);
    next = await parseClients(buffer);
   } catch {
    throw Error('Не удалось прочитать .xlsx. Проверьте формат и размер файла.');
   }
   if (!next.size) throw Error('На первом листе после строки заголовков нет номеров в столбце A');
   const temporary = path + '.' + randomUUID() + '.tmp';
   try {
    await writeFile(temporary, buffer, {flag:'wx', mode:0o600});
    await rename(temporary, path);
   } catch {
    await rm(temporary, {force:true}).catch(() => {});
    throw Error('Не удалось сохранить Excel. Закройте clients.xlsx и повторите попытку.');
   }
   return apply(next, true);
  }
 };
}
