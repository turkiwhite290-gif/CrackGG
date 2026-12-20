// Użycie: npm run setup -- TWOJE_HASLO_ADMINA
const fs = require('fs'), crypto = require('crypto'), bcrypt = require('bcryptjs');
const pw = process.argv[2];
if (!pw || pw.length < 8) { console.error('Podaj hasło admina (min. 8 znaków): npm run setup -- TWOJE_HASLO'); process.exit(1); }
const hash = bcrypt.hashSync(pw, 12);
fs.writeFileSync('.env', `JWT_SECRET=${crypto.randomBytes(32).toString('hex')}\nADMIN_PASSWORD_HASH=${hash}\nFIVEM_INGEST_TOKEN=${crypto.randomBytes(32).toString('hex')}\nCRACKGG_BOT_TOKEN=${crypto.randomBytes(32).toString('hex')}\nPORT=3000\n`);
console.log('Zapisano .env. Uruchom: npm run dev');
