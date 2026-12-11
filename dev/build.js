// Gera index.html a partir de dev/page.html + solver.js (motor isolado atrás de BW.solveAll)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');
const solver = fs.readFileSync(path.join(root, 'solver.js'), 'utf8');
fs.writeFileSync(path.join(root, 'index.html'), page.replace('/*SOLVER*/', () => solver));
console.log('index.html gerado');
