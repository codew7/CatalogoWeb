// Regenera el catálogo ofuscado a partir de su fuente legible (*RAW.js).
// Los cambios se hacen siempre en el RAW; el otro archivo no se edita a mano.
//
//   node scripts/ofuscar.mjs            # catalogoRAW.js → catalogo.js
//   node scripts/ofuscar.mjs interior   # catalogoInteriorRAW.js → catalogoInterior.js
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
const CATALOGOS = { catalogo: 'catalogo', interior: 'catalogoInterior' };
const cual = process.argv[2] || 'catalogo';
if (!Object.hasOwn(CATALOGOS, cual)) {
    console.error(`ERROR: "${cual}" no es válido. Opciones: ${Object.keys(CATALOGOS).join(', ')}.`);
    process.exit(1);
}
const nombre = CATALOGOS[cual];
const entrada = path.join(raiz, `${nombre}RAW.js`);
const salida = path.join(raiz, `${nombre}.js`);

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
    '--seed', '1', // mismo RAW => mismo resultado: sin cambios falsos en git
];

execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['--yes', 'javascript-obfuscator@4.1.1', entrada, '--output', salida, ...opciones],
    { stdio: 'inherit', shell: process.platform === 'win32' });

const kb = (f) => (fs.statSync(f).size / 1024).toFixed(1) + ' KB';
console.log(`${nombre}.js regenerado · ${kb(entrada)} → ${kb(salida)}`);
