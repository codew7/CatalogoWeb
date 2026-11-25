// Regenera catalogo.js (ofuscado) a partir de catalogoRAW.js (fuente legible).
//
//   node scripts/ofuscar.mjs
//
// Opciones conservadoras, iguales al estilo del catalogo.js anterior: compacta,
// renombra sólo identificadores locales (los globales como enviarPedido,
// agregarAlCarrito o cmsValor quedan con su nombre porque los usan el HTML y
// cms/catalogo-cms.js) y no agrega string arrays, código muerto ni
// autodefensa, que vuelven el archivo más pesado y lento.
//
// Usa javascript-obfuscator vía npx (se descarga la primera vez).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entrada = path.join(raiz, 'catalogoRAW.js');
const salida = path.join(raiz, 'catalogo.js');

const opciones = [
    '--compact', 'true',
    '--rename-globals', 'false',
    '--identifier-names-generator', 'hexadecimal',
    '--string-array', 'false',
    '--control-flow-flattening', 'false',
    '--dead-code-injection', 'false',
    '--self-defending', 'false',
    '--debug-protection', 'false',
    '--disable-console-output', 'false',
    '--numbers-to-expressions', 'false',
    '--simplify', 'true',
    '--split-strings', 'false',
    '--transform-object-keys', 'false',
    '--unicode-escape-sequence', 'false',
    '--target', 'browser',
];

execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['--yes', 'javascript-obfuscator@4.1.1', entrada, '--output', salida, ...opciones],
    { stdio: 'inherit', shell: process.platform === 'win32' });

const kb = (f) => (fs.statSync(f).size / 1024).toFixed(1) + ' KB';
console.log(`catalogo.js regenerado · ${kb(entrada)} → ${kb(salida)}`);
