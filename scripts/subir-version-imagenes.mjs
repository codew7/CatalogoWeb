// Sube la versión de las imágenes en todos los archivos que la usan:
// CACHE_VERSION en CatalogoWeb y VERSION_IMAGENES en el catálogo marca blanca
// (../catalog/config.js, si esa carpeta está en este equipo).
//
//   node scripts/subir-version-imagenes.mjs          # 2.2 → 2.3
//   node scripts/subir-version-imagenes.mjs 3.0      # fija una versión a elección
//
// O doble clic en "scripts/Subir version imagenes.bat".
//
// catalogo.js (ofuscado) se modifica directo: la línea queda como
// CACHE_VERSION='2.3', así que no hace falta volver a ofuscar.
// Si algún archivo no tiene la línea, no se toca ninguno.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// opcional: si la carpeta del archivo no existe en este equipo, se saltea con un aviso
const ARCHIVOS = [
    { archivo: 'catalogoRAW.js', variable: 'CACHE_VERSION' },   // de acá se lee la versión actual
    { archivo: 'catalogo.js', variable: 'CACHE_VERSION' },
    { archivo: 'catalogoInterior.js', variable: 'CACHE_VERSION' },
    { archivo: 'catalogoInteriorRAW.js', variable: 'CACHE_VERSION' },
    { archivo: 'catalogo-imprimible.js', variable: 'CACHE_VERSION' },
    { archivo: '../catalog/config.js', variable: 'VERSION_IMAGENES', opcional: true },
];

// CACHE_VERSION = "2.2"  |  CACHE_VERSION='2.2'
const patron = (variable) => new RegExp(`(\\b${variable}\\s*=\\s*)(["'])([^"'\\r\\n]*)\\2`, 'g');

function salir(mensaje) {
    console.error('ERROR: ' + mensaje);
    console.error('No se modificó ningún archivo.');
    process.exit(1);
}

// 1. Leer y validar todo antes de escribir nada
const salteados = [];
const leidos = [];
for (const { archivo, variable, opcional } of ARCHIVOS) {
    const ruta = path.resolve(raiz, archivo);
    if (!fs.existsSync(ruta)) {
        if (opcional && !fs.existsSync(path.dirname(ruta))) { salteados.push(archivo); continue; }
        salir(`no existe ${archivo}.`);
    }
    const texto = fs.readFileSync(ruta, 'utf8');
    const hallados = [...texto.matchAll(patron(variable))];
    if (hallados.length !== 1) {
        salir(`${archivo} tiene ${hallados.length} líneas ${variable} (se esperaba 1).`);
    }
    leidos.push({ archivo, variable, ruta, texto, version: hallados[0][3] });
}

const actual = leidos[0].version;
const distintas = leidos.filter((a) => a.version !== actual);
if (distintas.length) {
    console.warn('AVISO: las versiones no coincidían:');
    leidos.forEach((a) => console.warn(`  ${a.archivo}: ${a.version}`));
    console.warn('Todas quedan en la nueva versión.\n');
}

// 2. Calcular la nueva versión
let nueva = (process.argv[2] || '').trim();
if (!nueva) {
    const m = actual.match(/^(.*?)(\d+)$/);
    if (!m) salir(`no sé cómo incrementar la versión "${actual}". Pasala a mano: node scripts/subir-version-imagenes.mjs 3.0`);
    nueva = m[1] + (parseInt(m[2], 10) + 1);
}
if (!/^[\w.-]+$/.test(nueva)) salir(`"${nueva}" no es una versión válida (usá números, puntos o guiones).`);
if (nueva === actual && !distintas.length) salir(`la versión ya es ${nueva}.`);

// 3. Escribir
for (const a of leidos) {
    const cambiado = a.texto.replace(patron(a.variable), (_, inicio, comilla) => inicio + comilla + nueva + comilla);
    fs.writeFileSync(a.ruta, cambiado, 'utf8');
}

console.log(`Versión de imágenes: ${actual} → ${nueva}\n`);
leidos.forEach((a) => console.log(`  ✓ ${a.archivo}`));
salteados.forEach((a) => console.log(`  – ${a} (no está en este equipo, se salteó)`));
console.log('\nListo. Ahora hacé el commit y el push de estos archivos.');
if (leidos.some((a) => a.archivo.startsWith('../catalog/'))) {
    console.log('Ojo: catalog es otro repositorio, también lleva su propio commit y push.');
}
