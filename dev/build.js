// node dev/build.js [accounts.json] [out.html] ["data note"]
// Default: the public build (fictional names) -> index.html
const fs = require('fs'), path = require('path');
const acc = process.argv[2] || path.join(__dirname, 'accounts.public.json');
const outFile = process.argv[3] || path.join(__dirname, '..', 'index.html');
const note = process.argv[4] || 'Data: 81 accounts follow the patterns of real keyed routes (taps, recorded start and service times, neighbourhoods) under invented names; 19 are samples.';
const page = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
// optional 4th argument: encrypted real-data file (never commit the unencrypted one)
const sec = process.argv[5] ? fs.readFileSync(process.argv[5], 'utf8') : (fs.existsSync(path.join(__dirname, 'secure.json')) ? fs.readFileSync(path.join(__dirname, 'secure.json'), 'utf8') : '');
const out = page.replace('/*SECURE*/', () => sec ? '<script type="application/json" id="secure-data">' + sec + '</script>' : '').replace("/*NOTE*/''", () => JSON.stringify(note))
  .replace('/*ACCOUNTS*/', () => fs.readFileSync(acc, 'utf8').replace(/</g, '\\u003c'))
  .replace('/*SOLVER*/', () => fs.readFileSync(path.join(__dirname, '..', 'solver.js'), 'utf8'));
fs.writeFileSync(outFile, out);
console.log('built', outFile, (out.length / 1024 | 0) + 'KB');
