// Pone una versión nueva (?v=AAAAMMDDHHMMSS) en los .js y .css propios que cargan
// las páginas, para que los dispositivos no usen la copia guardada en caché.
// Antes regenera catalogo.js y catalogoInterior.js desde sus *RAW.js.
//
//   node scripts/subir-version-archivos.mjs
//
// O doble clic en "scripts/Subir version archivos.bat".
// Sólo toca archivos locales del sitio: los de otros servidores (https://…) quedan igual.
// Si algo falla, no se modifica ningún HTML.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGINAS = ['catalogo.html', 'catalogoInterior.html', 'catalogoLocal.html', 'pedidos.html'];

// <script src="x.js"> y <link href="x.css">, con o sin ?v= previo
const patron = /(<(?:script|link)\b[^>]*?\s(?:src|href)=")(?!https?:|\/\/)([^"?#]+\.(?:js|css))(?:\?v=[^"]*)?(")/g;

function salir(mensaje) {
    console.error('ERROR: ' + mensaje);
    console.error('No se modificó ningún HTML.');
    process.exit(1);
}

// 1. Regenerar los ofuscados
for (const cual of ['catalogo', 'interior']) {
    try {
        execFileSync(process.execPath, [path.join(raiz, 'scripts', 'ofuscar.mjs'), cual], { stdio: 'inherit' });
    } catch {
        salir(`no se pudo ofuscar "${cual}".`);
    }
}

// 2. Preparar todo antes de escribir nada
const d = new Date();
const dos = (n) => String(n).padStart(2, '0');
const version = `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;

const cambios = PAGINAS.map((pagina) => {
    const ruta = path.join(raiz, pagina);
    if (!fs.existsSync(ruta)) salir(`no existe ${pagina}.`);
    const archivos = [];
    const texto = fs.readFileSync(ruta, 'utf8').replace(patron, (_, inicio, archivo, fin) => {
        if (!fs.existsSync(path.join(raiz, archivo))) salir(`${pagina} carga ${archivo}, que no existe.`);
        archivos.push(archivo);
        return `${inicio}${archivo}?v=${version}${fin}`;
    });
    if (!archivos.length) salir(`${pagina} no carga ningún .js o .css propio.`);
    return { pagina, ruta, texto, archivos };
});

// 3. Escribir
cambios.forEach((c) => fs.writeFileSync(c.ruta, c.texto, 'utf8'));

console.log(`\nVersión de archivos: ${version}\n`);
cambios.forEach((c) => console.log(`  ✓ ${c.pagina}: ${c.archivos.join(', ')}`));
console.log('\nListo. Ahora hacé el commit y el push.');
