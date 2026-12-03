import {writeFileSync} from 'node:fs';

const config = {phones: [], workstations: [], routes: []};
writeFileSync('local-config.json', JSON.stringify(config, null, 2), {flag: 'wx', mode: 0o600});
console.log('Создан local-config.json. Не отправляйте файл третьим лицам.');
