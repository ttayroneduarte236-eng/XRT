require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const db = require('../db');

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I

function novaChave() {
  const grupo = () => Array.from({ length: 4 }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');
  return [grupo(), grupo(), grupo(), grupo()].join('-');
}

function normalizar(txt) {
  const raw = String(txt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return raw.length === 16 ? raw.match(/.{4}/g).join('-') : null;
}

const DIAS_PADRAO = 7; // validade padrão; use 0 para chave vitalícia

function lerDias(arg) {
  if (arg === undefined) return DIAS_PADRAO;
  const n = parseInt(arg, 10);
  return n > 0 ? n : null; // 0 (ou inválido) = vitalícia
}

const [, , cmd, ...args] = process.argv;
const inserir = db.prepare('INSERT OR IGNORE INTO chaves (chave, dias) VALUES (?, ?)');

if (cmd === 'gerar') {
  const qtd = parseInt(args[0], 10) || 10;
  const dias = lerDias(args[1]);
  const criadas = [];
  while (criadas.length < qtd) {
    const k = novaChave();
    if (inserir.run(k, dias).changes === 1) criadas.push(k);
  }
  console.log(criadas.join('\n'));
  console.log(`\n${criadas.length} chaves criadas (${dias ? dias + ' dias' : 'vitalícias'}).`);

} else if (cmd === 'importar') {
  const arquivo = args[0] || 'chaves.csv';
  const dias = lerDias(args[1]);
  const linhas = fs.readFileSync(arquivo, 'utf8').split(/\r?\n/).slice(1);
  let novas = 0, ignoradas = 0;
  for (const linha of linhas) {
    const k = normalizar(linha.split(',')[0]);
    if (!k) continue;
    inserir.run(k, dias).changes === 1 ? novas++ : ignoradas++;
  }
  console.log(`${novas} novas, ${ignoradas} já existiam.`);

} else if (cmd === 'listar') {
  console.table(db.prepare('SELECT chave, status, dias, discord_id, validade FROM chaves ORDER BY criada_em').all());
  console.log(db.prepare('SELECT status, COUNT(*) AS total FROM chaves GROUP BY status').all());

} else if (cmd === 'prazo') {
  // Muda o prazo das chaves AINDA NÃO resgatadas
  const dias = lerDias(args[0]);
  const r = db.prepare("UPDATE chaves SET dias = ? WHERE status = 'livre'").run(dias);
  console.log(`${r.changes} chaves livres agora valem ${dias ? dias + ' dias' : 'para sempre'} após o resgate.`);

} else if (cmd === 'revogar') {
  const k = normalizar(args[0]);
  if (!k) { console.error('Informe uma chave válida.'); process.exit(1); }
  const r = db.prepare("UPDATE chaves SET status = 'revogada' WHERE chave = ?").run(k);
  console.log(r.changes ? 'Chave revogada.' : 'Chave não encontrada.');

} else {
  console.log('Uso:\n  npm run gerar -- <quantidade> [dias]   (padrão 7; 0 = vitalícia)\n  npm run importar -- <arquivo.csv> [dias]\n  npm run prazo -- <dias>   (muda as chaves ainda livres)\n  npm run listar\n  npm run revogar -- <chave>');
}
