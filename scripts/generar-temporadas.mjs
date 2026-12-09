// Genera cms/temporadas.json: los dibujos y la puesta en escena de las
// decoraciones de temporada (Navidad, Día de la Madre, Reyes…).
//
//   node scripts/generar-temporadas.mjs
//
// Quién lo lee:
//   · cms/catalogo-cms.js, sólo si hay una temporada activa (si no, ni se baja).
//   · El panel (homepoint/panel-catalogos-homepoint), para las miniaturas.
//
// Lenguaje visual: papel recortado. Formas planas con un doblez (la mitad
// derecha un tono más oscura) y colores medios, para que se lean igual sobre el
// catálogo claro y el oscuro. Nada de blanco puro sin borde.
//
// Cada tema tiene:
//   piezas   nombre → SVG completo (se usan como <img>, nunca como HTML)
//   caen     { mov: caer | subir | flotar, lista, n, tam: [min, max] }
//   cuelgan  { tipo: 'hilos', lista, hilo } · '@anio' = los 4 dígitos del año que empieza
//            { tipo: 'tira', pieza, alto }  · mosaico que se repite a lo ancho
//   escena   [{ pieza, mov: cruzar | esquina | asomar | estallar | descolgar, ancho, … }]
//   muestra  las 3 piezas de la miniatura del panel (la del medio va adelante)
//
// Para sumar un tema: agregarlo acá, correr el script y sumar la entrada en
// TEMPORADAS (panel, js/schema.js) con el mismo nombre.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/* ------------------------------------------------------------- ayudas */
const r = (n) => Math.round(n * 10) / 10;
const svg = (cuerpo, caja = '0 0 64 64') => {
    const [, , w, h] = caja.split(' ');
    return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${caja}' width='${w}' height='${h}'>${cuerpo}</svg>`;
};
const p = (d, fill, extra = '') => `<path d='${d}' fill='${fill}'${extra ? ' ' + extra : ''}/>`;
const linea = (d, color, ancho, extra = '') => `<path d='${d}' fill='none' stroke='${color}' stroke-width='${ancho}' stroke-linejoin='round'${/linecap/.test(extra) ? '' : " stroke-linecap='round'"}${extra ? ' ' + extra : ''}/>`;
const c = (x, y, radio, fill, extra = '') => `<circle cx='${x}' cy='${y}' r='${radio}' fill='${fill}'${extra ? ' ' + extra : ''}/>`;
const el = (x, y, rx, ry, fill, extra = '') => `<ellipse cx='${x}' cy='${y}' rx='${rx}' ry='${ry}' fill='${fill}'${extra ? ' ' + extra : ''}/>`;
const rect = (x, y, w, h, fill, rx = 0) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' fill='${fill}'${rx ? ` rx='${rx}'` : ''}/>`;
const g = (t, cuerpo) => `<g transform='${t}'>${cuerpo}</g>`;
const polar = (cx, cy, radio, grados) => { const a = (grados - 90) * Math.PI / 180; return [r(cx + radio * Math.cos(a)), r(cy + radio * Math.sin(a))]; };
const puntos = (lista) => 'M' + lista.map((q) => q.join(' ')).join('L') + 'z';

// Estrella facetada, como un pliegue de origami
function estrella(claro, oscuro, n = 5, R = 27, q = 0.42, cx = 32, cy = 33) {
    const fuera = [], dobleces = [];
    for (let i = 0; i < n; i++) {
        const a = polar(cx, cy, R, i * 360 / n), b = polar(cx, cy, R * q, (i + .5) * 360 / n);
        fuera.push(a, b);
        dobleces.push(puntos([[cx, cy], a, b]));
    }
    return p(puntos(fuera), claro) + p(dobleces.join(''), oscuro);
}
const CORAZON = 'M32 57C12 43 5 33 5 22C5 12 12 6 20 6C26 6 30 9 32 14C34 9 38 6 44 6C52 6 59 12 59 22C59 33 52 43 32 57z';
const corazon = (claro, oscuro) => p(CORAZON, claro) + p('M32 14C34 9 38 6 44 6C52 6 59 12 59 22C59 33 52 43 32 57z', oscuro);

function flor(petaloA, petaloB, centro, n = 8, R = 17, rx = 7, ry = 12) {
    let s = '';
    for (let i = 0; i < n; i++) s += el(32, 32 - R, rx, ry, i % 2 ? petaloB : petaloA, `transform='rotate(${r(i * 360 / n)} 32 32)'`);
    return s + c(32, 32, 8, centro);
}
// Peonía: capas de pétalos redondos que se achican y giran
function peonia(tonos) {
    let s = '';
    [[16, 12, 7], [10.5, 9.5, 6], [5, 7, 5]].forEach(([R, radio, n], capa) => {
        for (let i = 0; i < n; i++) { const [x, y] = polar(32, 32, R, i * 360 / n + capa * 26); s += c(x, y, radio, tonos[capa * 2 + (i % 2)]); }
    });
    return s + c(32, 32, 4, tonos[6]);
}
const petalo = (a, b) => p('M32 8C50 20 52 42 32 58C12 42 14 20 32 8z', a) + p('M32 8C50 20 52 42 32 58C36 40 36 24 32 8z', b);
const regalo = (a, b, tapa, mono, mono2) =>
    p('M10 29h44v29H10z', a) + p('M32 29h22v29H32z', b) + p('M7 19h50v11H7z', tapa) + p('M27 19h10v39H27z', mono) + p('M32 19h5v39h-5z', mono2) +
    linea('M32 18C22 19 15 14 18 9S30 7 32 18C34 7 43 4 46 9S42 19 32 18', mono, 4.5);
const globo = (a, b) => linea('M32 46C27 51 36 55 31 63', '#8b8577', 1.6) + p('M32 2C45 2 52 12 52 22C52 34 41 43 35 45L37 49H27L29 45C23 43 12 34 12 22C12 12 19 2 32 2z', a) +
    p('M32 2C45 2 52 12 52 22C52 34 41 43 35 45L37 49H32C40 34 41 16 32 2z', b) + linea('M20 21C20 15 23 11 27 10', '#fff', 3, "opacity='.55'");
const confeti = (a) => p('M18 20L46 14L48 42L22 48z', a) + p('M46 14L48 42L35 45L32 17z', '#000', "opacity='.14'");
const serpentina = (a, b) => linea('M14 6C40 8 40 18 22 20S10 32 34 32S54 44 32 46S22 58 48 60', a, 6) + linea('M22 20C40 18 40 8 14 6M34 32C58 32 54 46 32 46', b, 6);

// Banderines: un mosaico que encaja consigo mismo al repetirse
function banderines(colores, { forma = 'pico', soga = '#8a7a5c', ancho = 40, adorno = null } = {}) {
    const W = colores.length * ancho, comba = 12;
    const y = (x) => 2 + 4 * comba * (x / W) * (1 - x / W);
    let s = '';
    colores.forEach(([a, b], i) => {
        const x1 = i * ancho + 4, x2 = (i + 1) * ancho - 4, m = (x1 + x2) / 2, y1 = r(y(x1)), y2 = r(y(x2)), ym = r(y(m));
        if (forma === 'pico') s += p(`M${x1} ${y1}L${x2} ${y2}L${m} ${r(ym + 30)}z`, a) + p(`M${m} ${ym}L${x2} ${y2}L${m} ${r(ym + 30)}z`, b);
        else s += p(`M${x1} ${y1}L${x2} ${y2}V${r(y2 + 27)}L${m} ${r(ym + 19)}L${x1} ${r(y1 + 27)}z`, a) + p(`M${m} ${ym}L${x2} ${y2}V${r(y2 + 27)}L${m} ${r(ym + 19)}z`, b);
        if (adorno) s += adorno(i, m, r(ym + 10));
    });
    return svg(s + linea(`M0 2Q${W / 2} ${2 + comba * 2} ${W} 2`, soga, 2), `0 0 ${W} 48`);
}
function copo(color) {
    let s = '';
    for (let i = 0; i < 6; i++) s += g(`rotate(${i * 60} 32 32)`, linea('M32 32V5M32 13L25 7M32 13L39 7M32 22L26 17M32 22L38 17', color, 3.4));
    return s + c(32, 32, 4, color);
}
function fuego(a, b) {
    let s = '';
    for (let i = 0; i < 16; i++) {
        const largo = i % 2 === 0, col = largo ? a : b, g1 = i * 22.5;
        const [x1, y1] = polar(40, 40, largo ? 13 : 9, g1), [x2, y2] = polar(40, 40, largo ? 30 : 20, g1), [x3, y3] = polar(40, 40, largo ? 36.5 : 25.5, g1);
        s += linea(`M${x1} ${y1}L${x2} ${y2}`, col, largo ? 2.6 : 2) + c(x3, y3, largo ? 2.3 : 1.7, col);
    }
    return svg(s, '0 0 80 80');
}
// Sol con rayos rectos y llameantes alternados
function sol(a, b, n, cara = '') {
    let s = '';
    for (let i = 0; i < n; i++) {
        const t = i * 360 / n, w = 360 / n * .42;
        if (i % 2) { s += p(puntos([polar(60, 60, 30, t - w), polar(60, 60, 57, t), polar(60, 60, 30, t + w)]), b); continue; }
        const q = [polar(60, 60, 30, t - w), polar(60, 60, 45, t - w * .2), polar(60, 60, 58, t), polar(60, 60, 45, t + w * 1.5), polar(60, 60, 30, t + w)].map((z) => z.join(' '));
        s += p(`M${q[0]}Q${q[1]} ${q[2]}Q${q[3]} ${q[4]}z`, a);
    }
    return svg(s + c(60, 60, 31, a) + p('M60 29a31 31 0 0 1 0 62z', b, "opacity='.55'") + cara, '0 0 120 120');
}

/* ------------------------------------------------- piezas compartidas */
const ORO = ['#f5c542', '#d1961c'];
const mate = linea('M36 20L52 1', '#8d99a3', 4) +
    p('M15 22C6 40 14 60 32 60S58 40 49 22z', '#9a5b2e') + p('M32 22H49C58 40 50 60 32 60z', '#7a4420') +
    el(32, 21, 18, 6, '#c3ccd2') + el(32, 20.5, 14, 4, '#5f8f2f') + linea('M14 40C24 45 40 45 50 40', '#e2b25f', 2.5);
const avion = p('M4 32L60 8L40 54L28 38z', '#4f8fd6') + p('M60 8L28 38L26 52z', '#2c62a3') + p('M4 32L60 8L28 38z', '#86b8ec');
const DIGITOS = [
    'M32 12C20 12 18 22 18 32S20 52 32 52S46 42 46 32S44 12 32 12z', 'M23 20L34 12V52', 'M19 23C19 8 45 8 45 23C45 34 22 42 19 52H46',
    'M20 12H44L31 27C50 26 50 52 32 52C25 52 20 49 18 44', 'M38 52V12L17 40H48', 'M44 12H23L21 30C30 24 46 27 46 40C46 54 26 56 18 46',
    'M42 12C28 16 19 28 19 40C19 56 45 56 45 40C45 27 25 26 20 37', 'M18 12H46C38 24 31 38 29 52',
    'M32 31C18 31 18 12 32 12S46 31 32 31C14 31 14 52 32 52S50 31 32 31z', 'M22 52C36 48 45 36 45 24C45 8 19 8 19 24C19 37 39 38 44 27'
];
const digito = (n) => svg(linea(DIGITOS[n], '#9a6a0c', 15) + linea(DIGITOS[n], '#eeb42f', 11) + g('translate(-1.6 -1.8)', linea(DIGITOS[n], '#ffe7a1', 2.6)));
const taza = (a, b, extra = '') => linea('M46 30C60 28 60 48 44 48', b, 5) + p('M12 24H48V46C48 54 42 58 36 58H24C18 58 12 54 12 46z', a) + p('M32 24H48V46C48 54 42 58 36 58H32z', b) + el(30, 24, 18, 5, '#5b3320') + extra;

const temas = {};

/* ============================================================ NAVIDAD */
{
    const bola = (a, b, banda) => svg(linea('M32 10V2', '#b98a1f', 2.5) + rect(27, 9, 10, 8, '#d9a520', 2) + c(32, 38, 22, a) + p('M32 16a22 22 0 0 1 0 44z', b) +
        p('M10.6 33h42.8a22 22 0 0 1 0 10H10.6a22 22 0 0 1 0-10z', banda) + linea('M13 40L19 36L25.5 40L32 36L38.5 40L45 36L51 40', b, 2.2));
    const reno = (nariz) => linea('M16 30L7 38L1 35M19 32L12 42L5 43M38 31L49 36L55 31M36 33L46 41L53 40', '#7a4a28', 3) +
        p('M12 25C14 20 24 20 33 22L43 10L50 14L42 30C38 35 18 36 13 32z', '#9c6336') + p('M42 11C46 7 54 9 58 14C58 17 52 18 47 16z', '#9c6336') + p('M13 25L7 20L15 22z', '#f1dfc4') +
        linea('M45 9C42 4 44 0 48 -2M43 4L38 1M47 9C49 5 52 4 54 0', '#7a4a28', 2) + c(57.5, 13.5, 2.2, nariz);
    const trineo = svg(
        linea('M66 30C100 20 140 24 236 20', '#d9a520', 1.6) +
        el(24, 19, 15, 14, '#b5793b') + p('M18 5L30 5L27 10H21z', '#8a5828') +
        p('M38 34C36 20 42 14 50 14S64 20 62 34z', '#d3222f') + linea('M56 23L68 28', '#b3141f', 5) + c(69, 28, 2.6, '#f4ede0') +
        c(51, 10, 6, '#f0c29a') + p('M44.5 11C45 22 58 23 58 12C54 15 48 14 44.5 11z', '#f4ede0', "stroke='#cfc6b4' stroke-width='.6'") +
        p('M44 8C44 0 46 -4 39 -2C35 -1 37 -6 43 -6C52 -6 57 0 58 7z', '#d3222f') + linea('M44 8L58 7', '#f4ede0', 3) + c(38, -1, 2.6, '#f4ede0', "stroke='#cfc6b4' stroke-width='.6'") +
        p('M5 26C7 45 16 51 28 51H58C70 51 75 42 74 29L65 33C62 39 56 39 49 37C40 35 36 27 22 27C15 27 12 28 5 26z', '#1f7a4d') + p('M9 38C13 48 20 51 28 51H58C66 51 71 47 73 40C60 46 26 46 9 38z', '#14593a') +
        linea('M24 51V58M54 51V58M8 60H66C76 60 80 54 77 48', '#d9a520', 3) +
        g('translate(96 4)', reno('#2b1a10')) + g('translate(152 0)', reno('#2b1a10')) + g('translate(208 4)', reno('#e0182d')), '0 -8 272 72');
    temas.navidad = {
        piezas: {
            bola: bola('#cf1f2e', '#97111e', '#f5c542'), bola2: bola('#23855a', '#155c3c', '#f3e2b3'), bola3: bola('#e0a92a', '#b07c10', '#cf1f2e'),
            estrella: svg(estrella(...ORO)),
            pino: svg(p('M28 54h8v7h-8z', '#8a5a34') + p('M32 4L46 22H39L51 38H43L57 55H7L21 38H13L25 22H18z', '#26905f') + p('M32 4L46 22H39L51 38H43L57 55H32z', '#176443') +
                c(27, 24, 2.4, '#f5c542') + c(38, 33, 2.4, '#e8404c') + c(23, 43, 2.6, '#e8404c') + c(41, 48, 2.6, '#f5c542') + c(31, 37, 2, '#f5c542')),
            baston: svg(linea('M24 57V21a11 11 0 0 1 22 0v6', '#cf1f2e', 12) + linea('M24 57V21a11 11 0 0 1 22 0v6', '#fff3ea', 9, "stroke-dasharray='6 8' stroke-linecap='butt'")),
            regalo: svg(regalo('#cf1f2e', '#97111e', '#e2434f', '#f5c542', '#d1961c')),
            muerdago: svg(p('M30 36C18 40 8 34 4 22C10 24 12 20 18 20C20 16 26 18 28 22C32 26 32 32 30 36z', '#26905f') + p('M34 36C46 40 56 34 60 22C54 24 52 20 46 20C44 16 38 18 36 22C32 26 32 32 34 36z', '#176443') +
                c(26, 42, 6.5, '#cf1f2e') + c(38, 42, 6.5, '#b3141f') + c(32, 51, 6.5, '#e2434f')),
            campana: svg(c(32, 54, 5.5, '#b07c10') + p('M32 7C46 7 47 24 49 36C50 42 54 44 55 50H9C10 44 14 42 15 36C17 24 18 7 32 7z', '#f5c542') + p('M32 7C46 7 47 24 49 36C50 42 54 44 55 50H32z', '#d1961c') + linea('M20 15L32 8L44 15', '#cf1f2e', 5)),
            trineo
        },
        caen: { mov: 'caer', lista: ['estrella', 'pino', 'baston', 'muerdago', 'regalo'], n: 16, tam: [20, 36] },
        cuelgan: { tipo: 'hilos', lista: ['bola', 'estrella', 'bola2', 'campana', 'bola3'], hilo: '#c79a3a' },
        escena: [{ pieza: 'trineo', mov: 'cruzar', ancho: 290, y: 17, dur: 12, espera: 1.8 }],
        muestra: ['bola2', 'pino', 'baston']
    };
}

/* ========================================================== AÑO NUEVO */
{
    const copa = p('M22 6H42C43 24 40 34 32 34S21 24 22 6z', '#c3d8e2') + p('M22.5 14H41.5C41 27 38 31 32 31S23 27 22.5 14z', '#f2bd3a') + p('M32 14H41.5C41 27 38 31 32 31z', '#d99a1c') +
        linea('M32 34V54M23 56H41', '#93adba', 3) + c(28, 20, 1.5, '#fff3c9') + c(34, 24, 1.5, '#fff3c9') + c(36, 18, 1.2, '#fff3c9');
    const piezas = {
        brindis: svg(g('rotate(14 18 36) translate(-8 6) scale(.92)', copa) + g('rotate(-14 50 36) translate(14 6) scale(.92)', copa) + linea('M34 7V0M27 8L22 3M41 8L46 3', '#e0a92a', 2.8), '-6 -2 80 68'),
        reloj: svg(c(32, 32, 28, '#d1961c') + c(32, 32, 24, '#2b3f78') + p('M32 8a24 24 0 0 1 0 48z', '#1e2d5a') + linea('M32 12V15M32 49V52M12 32H15M49 32H52', '#f5c542', 3) + linea('M32 33V17', '#f5c542', 4) + linea('M32 33L28 21', '#fff0c4', 3) + c(32, 33, 3, '#f5c542')),
        estrella: svg(estrella(...ORO, 4, 28, .3)), serpentina: svg(serpentina('#e0487a', '#a92a58')), serpentina2: svg(serpentina('#2f9fb5', '#1d7080')),
        papel1: svg(confeti('#f0b93a')), papel2: svg(confeti('#e0487a')), papel3: svg(confeti('#2f9fb5')), papel4: svg(confeti('#7a5bd0')),
        fuego1: fuego('#eeb42f', '#e0487a'), fuego2: fuego('#2f9fb5', '#eeb42f'), fuego3: fuego('#e0487a', '#7a5bd0')
    };
    for (let i = 0; i < 10; i++) piezas['d' + i] = digito(i);
    temas.anionuevo = {
        piezas,
        caen: { mov: 'caer', lista: ['papel1', 'serpentina', 'papel2', 'brindis', 'papel3', 'serpentina2', 'papel4', 'reloj', 'papel1'], n: 20, tam: [14, 34] },
        cuelgan: { tipo: 'hilos', lista: ['@anio', 'estrella', 'reloj', 'estrella', 'brindis'], hilo: '#c79a3a' },
        escena: [
            { pieza: 'fuego1', mov: 'estallar', ancho: 210, x: 14, y: 26, dur: 3.4, espera: .8, veces: 3 }, { pieza: 'fuego2', mov: 'estallar', ancho: 170, x: 82, y: 22, dur: 3.4, espera: 1.9, veces: 3 },
            { pieza: 'fuego3', mov: 'estallar', ancho: 150, x: 66, y: 46, dur: 3.4, espera: 3, veces: 3 }, { pieza: 'fuego2', mov: 'estallar', ancho: 130, x: 30, y: 56, dur: 3.4, espera: 4.2, veces: 2 }],
        muestra: ['brindis', 'fuego1', 'reloj']
    };
}

/* ============================================================== REYES */
{
    const corona = (a, b, gema) => svg(p('M8 50L5 18L19 32L32 10L45 32L59 18L56 50z', a) + p('M32 10L45 32L59 18L56 50H32z', b) + rect(8, 49, 48, 8, a, 2) + c(32, 10, 4, gema) + c(5.5, 18, 3.5, gema) + c(58.5, 18, 3.5, gema) + c(32, 41, 4.5, gema) + c(18, 43, 3, '#fff0c4') + c(46, 43, 3, '#fff0c4'));
    const rey = (tunica, sombra, piel) =>
        linea('M17 36L14 60M24 38L26 60M43 37L39 60M49 37L52 60', '#a97142', 4) +
        p('M9 33C8 20 18 22 22 15C26 9 33 9 36 16C39 22 44 20 47 25C50 30 53 26 54 18L56 9C57 4 63 3 67 6L71 10L63 13L61 25C59 36 53 40 46 40H17C12 40 9 38 9 33z', '#c58b55') + linea('M10 28L5 38', '#a97142', 2.5) +
        p('M17 20L39 20L41 29H15z', sombra) + p('M19 21C19 8 24 1 29 1S39 8 39 21z', tunica) + p('M29 1C34 1 39 8 39 21H29z', sombra) + c(29, -3, 5, piel) + p('M24 -1C25 7 33 7 34 -1C31 2 27 2 24 -1z', '#5b3b22') + p('M23 -7L22 -15L26 -11L29 -16L32 -11L36 -15L35 -7z', '#f0b93a');
    const grad = "<defs><linearGradient id='k'><stop stop-color='#f5c542' stop-opacity='0'/><stop offset='1' stop-color='#f5c542'/></linearGradient></defs>";
    temas.reyes = {
        piezas: {
            corona: corona(...ORO, '#c22947'), corona2: corona(...ORO, '#2a7fb8'),
            estrella: svg(estrella('#f5c542', '#d1961c', 8, 29, .36)),
            zapato: svg(linea('M14 20C12 10 18 12 20 4M22 18C22 8 28 10 27 3M28 18C32 10 34 12 36 6', '#5fa04a', 4) + p('M8 18H34C34 30 42 34 52 37C60 40 60 48 60 52H8z', '#8d4b2a') + p('M34 18C34 30 42 34 52 37C60 40 60 48 60 52H34z', '#6f3819') + rect(6, 51, 55, 7, '#4b2612', 2) + linea('M33 27L40 23M37 32L44 28', '#f3e2b3', 3)),
            cofre: svg(p('M8 30H56V56H8z', '#7b3f8f') + p('M32 30H56V56H32z', '#5d2a70') + p('M8 30C8 12 56 12 56 30z', '#9455a8') + p('M32 16.5C45 16.5 56 20 56 30H32z', '#7b3f8f') + rect(7, 28, 50, 5, '#f0b93a') + rect(27, 26, 10, 13, '#f0b93a', 2) + c(32, 33, 2, '#5d2a70')),
            camello: svg(rey('#7b3f8f', '#5d2a70', '#8a5a3a'), '0 -18 76 80'),
            caravana: svg(rey('#7b3f8f', '#5d2a70', '#8a5a3a') + g('translate(82 0)', rey('#1f8278', '#145c55', '#e7b68c')) + g('translate(164 0)', rey('#c22947', '#8f1a32', '#d59a6a')), '0 -18 238 80'),
            cometa: svg(grad + p('M0 30L128 22L128 44z', 'url(#k)') + p('M20 44L126 30L126 46z', 'url(#k)') + g('translate(98 0)', estrella('#f5c542', '#d1961c', 8, 30, .36)), '0 0 164 66')
        },
        caen: { mov: 'caer', lista: ['estrella', 'corona', 'zapato', 'cofre', 'corona2'], n: 14, tam: [20, 36] },
        cuelgan: { tipo: 'hilos', lista: ['estrella', 'corona', 'estrella', 'corona2'], hilo: '#c79a3a' },
        escena: [{ pieza: 'cometa', mov: 'cruzar', ancho: 150, y: 16, dur: 9, espera: .8 }, { pieza: 'caravana', mov: 'cruzar', ancho: 250, abajo: true, dur: 14.5, espera: 1 }],
        muestra: ['corona', 'camello', 'estrella']
    };
}

/* ============================================================= VERANO */
{
    const gajos = (cols) => cols.map((col, i) => p(`M32 32L${polar(32, 32, 27, i * 60).join(' ')}A27 27 0 0 1 ${polar(32, 32, 27, i * 60 + 60).join(' ')}z`, col)).join('');
    const toldo = svg(['#ef6f4c', '#fdf0d9', '#ef6f4c', '#fdf0d9'].map((col, i) => p(`M${i * 30} 0h30v20a15 13 0 0 1 -30 0z`, i % 2 ? '#e3cfa8' : '#cd5234') + p(`M${i * 30} 0h30v16a15 13 0 0 1 -30 0z`, col)).join(''), '0 0 120 36');
    temas.verano = {
        piezas: {
            sandia: svg(p('M3 20H61A29 34 0 0 1 3 20z', '#2f9a5f') + p('M7 20H57A25 29 0 0 1 7 20z', '#e9f3cf') + p('M10 20H54A22 25 0 0 1 10 20z', '#ef4f5f') + p('M32 20H54A22 25 0 0 1 32 45z', '#cf3346') + [[20, 26], [32, 31], [44, 26], [26, 37], [38, 37]].map(([x, y]) => el(x, y, 1.6, 2.6, '#3a1620')).join('')),
            helado: svg(rect(28, 44, 8, 19, '#d9aa6c', 4) + p('M14 22C14 -2 50 -2 50 22V48H14z', '#f58aa6') + p('M32 4C42 4 50 10 50 22V48H32z', '#e0648a') + p('M14 22C14 -2 50 -2 50 22V27C46 33 43 26 39 29S33 37 28 30S18 33 14 27z', '#7a4326') + linea('M21 19C21 13 24 10 27 9', '#fff', 3, "opacity='.5'")),
            anteojos: svg(linea('M5 22L13 14M59 22L51 14', '#f2a51d', 4) + p('M3 22H61V27C61 42 52 47 46 47C38 47 36 40 34 33H30C28 40 26 47 18 47C12 47 3 42 3 27z', '#f2a51d') + p('M8 27H27C26 37 23 42 18 42S8 37 8 27z', '#25596b') + p('M37 27H56C56 37 51 42 46 42S38 37 37 27z', '#25596b') + linea('M14 37L20 29M43 37L49 29', '#8fd0dc', 2.6)),
            ojota: svg(g('rotate(18 32 32)', p('M32 3C46 3 47 18 43 32C41 42 46 61 32 61S23 42 21 32C17 18 18 3 32 3z', '#23a3a8') + p('M32 3C46 3 47 18 43 32C41 42 46 61 32 61z', '#157c82') + linea('M21 33C23 22 29 18 32 14C35 18 41 22 43 33', '#f9d35b', 5))),
            palmera: svg(p('M30 24C33 36 32 50 27 62H38C40 48 38 34 34 24z', '#b5793b') + linea('M33 34L36 33M33 43L38 42M31 52L37 51', '#8a5828', 2) + p('M32 24C22 10 10 12 4 24C14 20 22 22 32 24z', '#2f9a5f') + p('M32 24C42 10 54 12 60 24C50 20 42 22 32 24z', '#1f7446') + p('M32 24C18 22 10 32 12 42C18 32 24 28 32 24z', '#3fb274') + p('M32 24C46 22 54 32 52 42C46 32 40 28 32 24z', '#2f9a5f') + p('M32 24C26 12 30 4 38 2C36 10 38 16 32 24z', '#3fb274')),
            pelota: svg(gajos(['#ef6f4c', '#fbe9c6', '#f5c542', '#fbe9c6', '#23a3a8', '#fbe9c6']) + c(32, 32, 27, 'none', "stroke='#d8bd8a' stroke-width='1.5'") + c(32, 32, 5, '#ef6f4c')),
            sol: sol('#f9c62f', '#f0932b', 20), toldo
        },
        caen: { mov: 'flotar', lista: ['sandia', 'helado', 'anteojos', 'palmera', 'ojota'], n: 13, tam: [24, 42] },
        cuelgan: { tipo: 'tira', pieza: 'toldo', alto: 26 },
        escena: [{ pieza: 'sol', mov: 'esquina', ancho: 190, giro: true, dur: 15, espera: .3 }, { pieza: 'pelota', mov: 'cruzar', ancho: 54, abajo: true, rebota: true, dur: 9, espera: 3 }],
        muestra: ['sandia', 'helado', 'anteojos']
    };
}

/* ========================================================= ENAMORADOS */
temas.enamorados = {
    piezas: {
        corazon: svg(corazon('#e5344f', '#b51c38')), corazon2: svg(corazon('#f58a9b', '#e0647c')), corazon3: svg(corazon('#a8234a', '#7f1233')),
        carta: svg(p('M4 14H60V52H4z', '#f7c9c4') + p('M4 52L28 31L36 31L60 52z', '#efaea9') + p('M4 14H60L32 38z', '#fbdcd6', "stroke='#e39a97' stroke-width='1.5'") + g('translate(22.4 25) scale(.3)', corazon('#e5344f', '#b51c38'))),
        rosa: svg(linea('M32 34C34 46 30 52 31 62', '#2f7d4f', 3.5) + p('M32 52C38 42 48 42 54 45C50 54 40 56 32 52z', '#2f7d4f') + p('M14 14C12 34 24 40 32 40S52 34 50 14C44 12 40 14 38 18C36 10 28 10 26 18C24 14 20 12 14 14z', '#e5344f') + p('M32 12C36 12 38 14 38 18C40 14 44 12 50 14C52 34 40 40 32 40z', '#b51c38') + linea('M26 20C30 26 38 25 38 18M22 24C26 34 40 33 44 22', '#7d0f27', 2)),
        flecha: svg(linea('M16 24H150', '#b5793b', 4) + p('M2 10H20L34 24H16z', '#f58a9b') + p('M2 38H20L34 24H16z', '#e0647c') + g('translate(138 56) rotate(-90)', corazon('#b51c38', '#e5344f')), '0 -6 200 60')
    },
    caen: { mov: 'subir', lista: ['corazon', 'carta', 'corazon2', 'rosa', 'corazon3', 'corazon2'], n: 16, tam: [16, 36] },
    cuelgan: { tipo: 'hilos', lista: ['corazon', 'corazon2', 'corazon3', 'corazon2'], hilo: '#e0647c' },
    escena: [{ pieza: 'flecha', mov: 'cruzar', ancho: 190, y: 24, dur: 6, espera: 2 }],
    muestra: ['corazon2', 'carta', 'rosa']
};

/* =========================================================== CARNAVAL */
temas.carnaval = {
    piezas: {
        antifaz: svg(p('M44 28C48 14 46 6 54 0C62 10 58 22 50 32z', '#19a7a0') + p('M38 28C40 12 34 8 38 0C48 6 50 16 47 30z', '#f0932b') + p('M34 30C32 14 26 12 26 4C36 6 42 14 42 30z', '#e0367f') + p('M2 28C14 20 26 24 32 29C38 24 50 20 62 28C62 46 50 54 42 48C38 45 36 43 32 43S26 45 22 48C14 54 2 46 2 28z', '#6c3fb5') + p('M32 29C38 24 50 20 62 28C62 46 50 54 42 48C38 45 36 43 32 43z', '#4f2a8e') + p('M9 34C16 28 25 30 27 37C21 44 11 42 9 34z', '#f5c542') + p('M55 34C48 28 39 30 37 37C43 44 53 42 55 34z', '#f5c542') + p('M14 35C18 33 22 34 23 37C20 39 16 39 14 35zM50 35C46 33 42 34 41 37C44 39 48 39 50 35z', '#2b1550')),
        galera: svg(p('M14 10C24 14 40 14 50 10L46 46H18z', '#e0367f') + p('M32 13C40 13 46 12 50 10L46 46H32z', '#b01f5d') + el(32, 49, 29, 8, '#19a7a0') + p('M17.2 38H46.8L46 46C38 50 26 50 18 46z', '#f5c542') + c(25, 24, 3, '#f5c542') + c(35, 21, 3, '#19a7a0') + c(40, 31, 3, '#f5c542') + c(27, 33, 2.5, '#fff0c4')),
        bombo: svg(linea('M8 10L26 26M56 10L38 26', '#b5793b', 4) + c(7, 9, 5, '#f7ead0', "stroke='#cdb68a' stroke-width='1.5'") + c(57, 9, 5, '#f7ead0', "stroke='#cdb68a' stroke-width='1.5'") + p('M8 28H56V50C56 62 8 62 8 50z', '#19a7a0') + p('M32 28H56V50C56 56 44 59 32 59z', '#0f7a75') + linea('M10 34L20 52L32 36L44 52L54 34', '#f5c542', 3) + el(32, 28, 24, 7, '#f7ead0', "stroke='#e0367f' stroke-width='3'")),
        serpentina: svg(serpentina('#f0932b', '#c46c10')), serpentina2: svg(serpentina('#19a7a0', '#0f7a75')), papel1: svg(confeti('#e0367f')), papel2: svg(confeti('#f5c542')), papel3: svg(confeti('#6c3fb5')),
        tira: banderines([['#e0367f', '#b01f5d'], ['#f5c542', '#d1961c'], ['#19a7a0', '#0f7a75'], ['#6c3fb5', '#4f2a8e'], ['#f0932b', '#c46c10']], { forma: 'cola', adorno: (i, x, y) => c(x, y, 4, '#fff4d8') })
    },
    caen: { mov: 'caer', lista: ['papel1', 'serpentina', 'papel2', 'antifaz', 'papel3', 'serpentina2', 'galera', 'bombo'], n: 18, tam: [16, 38] },
    cuelgan: { tipo: 'tira', pieza: 'tira', alto: 46 },
    escena: [{ pieza: 'antifaz', mov: 'asomar', ancho: 150, x: 8, dur: 8, espera: 2 }],
    muestra: ['galera', 'antifaz', 'serpentina']
};

/* ============================================================ ESCOLAR */
temas.escolar = {
    piezas: {
        lapiz: svg(g('rotate(40 32 32)', p('M24 12H40V48H24z', '#f5c542') + p('M34 12H40V48H34z', '#d1961c') + p('M24 12H29V48H24z', '#ffdc72') + p('M24 48L32 63L40 48z', '#ecc79a') + p('M29.3 58L32 63L34.7 58z', '#2c3440') + rect(24, 6, 16, 7, '#a9b4bd') + p('M24 6C24 -1 40 -1 40 6z', '#ef7d8e'))),
        regla: svg(g('rotate(-30 32 32)', rect(2, 22, 60, 20, '#37a88f', 2) + rect(2, 34, 60, 8, '#258370', 2) + linea('M9 23V31M16 23V28M23 23V31M30 23V28M37 23V31M44 23V28M51 23V31M57 23V28', '#e8fff8', 2))),
        cuaderno: svg(rect(12, 5, 42, 54, '#3b6fc4', 4) + p('M33 5H50a4 4 0 0 1 4 4V55a4 4 0 0 1 -4 4H33z', '#2b549b') + rect(22, 15, 24, 13, '#f8f1df', 2) + linea('M26 20H42M26 24H37', '#8ba3c9', 2) + linea('M8 13H17M8 23H17M8 33H17M8 43H17M8 52H17', '#8b96a0', 3)),
        manzana: svg(linea('M32 17C32 10 34 7 38 4', '#7a4a28', 3.5) + p('M36 13C38 5 48 4 53 7C50 15 42 17 36 13z', '#4c9a4a') + p('M32 18C24 12 8 15 8 33C8 48 18 60 25 60C29 60 30 58 32 58S35 60 39 60C46 60 56 48 56 33C56 15 40 12 32 18z', '#e0404a') + p('M32 18C40 12 56 15 56 33C56 48 46 60 39 60C35 60 34 58 32 58z', '#b52833') + linea('M16 33C16 27 19 24 23 23', '#fff', 3, "opacity='.5'")),
        avion: svg(avion),
        vuelo: svg(linea('M2 58C30 66 54 58 62 38C70 18 48 8 42 24C36 42 76 52 112 34', '#7f93ad', 2.6, "stroke-dasharray='1 8'") + g('translate(106 -2)', avion), '0 0 172 68'),
        tira: banderines([['#3b6fc4', '#2b549b'], ['#f5c542', '#d1961c'], ['#37a88f', '#258370'], ['#e0404a', '#b52833']])
    },
    caen: { mov: 'caer', lista: ['lapiz', 'cuaderno', 'manzana', 'regla', 'avion'], n: 14, tam: [22, 38] },
    cuelgan: { tipo: 'tira', pieza: 'tira', alto: 42 },
    escena: [{ pieza: 'vuelo', mov: 'cruzar', ancho: 230, y: 24, dur: 10, espera: 1.5 }],
    muestra: ['lapiz', 'cuaderno', 'manzana']
};

/* ============================================================= PASCUA */
{
    const HUEVO = 'M32 4C46 4 54 24 54 38C54 52 44 61 32 61S10 52 10 38C10 24 18 4 32 4z';
    const huevo = (a, dibujo) => svg(`<clipPath id='a'><path d='${HUEVO}'/></clipPath>` + p(HUEVO, a) + `<g clip-path='url(#a)'>${dibujo}</g>` + p('M32 4C46 4 54 24 54 38C54 52 44 61 32 61C43 48 43 18 32 4z', '#000', "opacity='.13'"));
    const pintas = (lista, col) => lista.map(([x, y, q], i) => c(x, y, q || 4.5, col[i % col.length])).join('');
    const conejo = p('M22 34C10 24 10 2 18 0C27 0 29 18 29 30z', '#a8744a') + p('M42 34C54 24 54 2 46 0C37 0 35 18 35 30z', '#8d5c36') + p('M21 28C16 20 15 8 18.5 6C23 8 25 18 25.5 28z', '#eaa99b') + p('M43 28C48 20 49 8 45.5 6C41 8 39 18 38.5 28z', '#d98f80') +
        p('M32 24C48 24 54 34 54 44C54 56 44 62 32 62S10 56 10 44C10 34 16 24 32 24z', '#b98354') + p('M32 24C48 24 54 34 54 44C54 56 44 62 32 62z', '#a06d42') +
        c(22.5, 41, 3, '#2b1a10') + c(41.5, 41, 3, '#2b1a10') + c(23.5, 40, 1, '#fff') + c(42.5, 40, 1, '#fff') + el(32, 52, 10, 7, '#f0d9bd') + p('M29 47H35L32 50.5z', '#d4606a') + linea('M32 51V54M32 54C30 56 28 56 27 55M32 54C34 56 36 56 37 55', '#7a4a28', 1.6);
    temas.pascua = {
        piezas: {
            huevo1: huevo('#f08a5d', linea('M4 26L14 18L24 26L34 18L44 26L54 18L64 26', '#fff0d2', 4) + linea('M4 36H60', '#b83b5e', 6) + linea('M4 50L14 44L24 50L34 44L44 50L54 44L64 50', '#f9d56e', 4)),
            huevo2: huevo('#5bb5a2', pintas([[20, 20], [40, 18], [30, 31], [16, 38], [46, 36], [32, 48], [20, 54], [44, 54]], ['#fdf1dc', '#f9d56e'])),
            huevo3: huevo('#8f6cc2', linea('M0 22C12 14 20 30 32 22S52 14 64 22M0 50C12 42 20 58 32 50S52 42 64 50', '#f6b8c8', 5) + linea('M0 36C12 28 20 44 32 36S52 28 64 36', '#f9d56e', 5)),
            chocolate: huevo('#7a4526', linea('M4 34C16 26 22 42 32 34S50 26 62 34', '#f7e3c3', 4) + c(32, 20, 6, '#ef7d8e') + c(32, 20, 2.5, '#f9d56e') + pintas([[22, 48, 2.5], [34, 50, 2.5], [45, 46, 2.5]], ['#f7e3c3'])),
            zanahoria: svg(g('rotate(35 32 32)', linea('M32 20C24 12 22 8 22 2M32 20V1M32 20C40 12 42 8 42 2', '#4c9a4a', 5) + p('M20 24C22 16 42 16 44 24C44 40 36 56 32 63C28 56 20 40 20 24z', '#f08a3c') + p('M32 18C38 18 43 20 44 24C44 40 36 56 32 63z', '#d06d20') + linea('M21 30H28M40 38H35M25 45H30', '#b85a14', 2))),
            flor: svg(flor('#f6b8c8', '#ee9bb1', '#f5c542', 6, 16, 9, 12)),
            conejo: svg(conejo)
        },
        caen: { mov: 'caer', lista: ['huevo1', 'flor', 'huevo2', 'zanahoria', 'huevo3', 'chocolate'], n: 15, tam: [20, 36] },
        cuelgan: { tipo: 'hilos', lista: ['huevo1', 'huevo2', 'flor', 'huevo3', 'chocolate'], hilo: '#c9a27a' },
        escena: [{ pieza: 'conejo', mov: 'asomar', ancho: 150, x: 8, dur: 7, espera: 1.5 }],
        muestra: ['huevo2', 'conejo', 'huevo1']
    };
}

/* ======================================================= FIESTAS PATRIAS */
temas.patria = {
    piezas: {
        escarapela: svg(p('M22 34L14 62L25 55L32 62L32 36z', '#74b4df') + p('M42 34L50 62L39 55L32 62L32 36z', '#4e93c4') + c(32, 25, 23, '#74b4df') + c(32, 25, 15.5, '#fdfbf4') + c(32, 25, 8, '#74b4df') + p('M32 2a23 23 0 0 1 0 46z', '#12425f', "opacity='.14'")),
        ceibo: svg(linea('M34 4C36 18 34 26 30 34', '#4c7a3a', 3.5) + p('M30 30C10 24 4 42 10 56C22 58 34 48 34 36z', '#d8232f') + p('M30 30C44 24 58 34 58 48C48 56 36 48 32 38z', '#b0141f') + p('M28 32C24 44 28 56 36 62C42 52 40 40 34 32z', '#ee4a4f') + linea('M33 40C35 47 36 52 39 57', '#f5c542', 2.4)),
        empanada: svg(p('M4 40C6 18 20 10 32 10S58 18 60 40C60 48 4 48 4 40z', '#e3a552') + p('M32 10C44 10 58 18 60 40C60 46 46 46 32 46z', '#c98736') + linea('M5 41C9 37 12 47 17 42S24 49 29 43S37 49 42 43S49 47 53 41S58 43 59 39', '#a96721', 3.5) + c(24, 24, 2, '#b8762c') + c(36, 20, 2, '#a9671f') + c(42, 30, 2, '#a9671f')),
        pastelito: svg(estrella('#e9b55c', '#cd8f38', 8, 29, .7) + c(32, 33, 9, '#8f2b3a') + c(32, 33, 5, '#b8404f') + c(20, 20, 1.5, '#fff6df') + c(45, 24, 1.5, '#fff6df') + c(24, 48, 1.5, '#fff6df') + c(44, 45, 1.5, '#fff6df')),
        mate: svg(mate),
        sol: sol('#f2b632', '#d9921c', 32, linea('M46 55C49 52 54 52 56 55M64 55C66 52 71 52 74 55', '#a96a10', 2.2) + c(51, 59, 2, '#a96a10') + c(69, 59, 2, '#a96a10') + linea('M60 56V66H57M52 73C57 77 63 77 68 73', '#a96a10', 2.2)),
        tira: banderines([['#74b4df', '#5a9fcf'], ['#eef4f7', '#cfdde6'], ['#74b4df', '#5a9fcf'], ['#f2b632', '#d9921c'], ['#74b4df', '#5a9fcf'], ['#eef4f7', '#cfdde6']], { soga: '#5a8fb3' })
    },
    caen: { mov: 'caer', lista: ['escarapela', 'empanada', 'ceibo', 'mate', 'pastelito'], n: 14, tam: [22, 38] },
    cuelgan: { tipo: 'tira', pieza: 'tira', alto: 42 },
    escena: [{ pieza: 'sol', mov: 'esquina', ancho: 190, dur: 15, espera: .3 }],
    muestra: ['ceibo', 'escarapela', 'empanada']
};

/* ============================================================== PADRE */
{
    const corbata = (a, b, dibujo) => svg("<clipPath id='a'><path d='M27 14L20 48L32 63L44 48L37 14z'/></clipPath>" + p('M27 14L20 48L32 63L44 48L37 14z', a) + `<g clip-path='url(#a)'>${dibujo}</g>` + p('M32 14H37L44 48L32 63z', '#000', "opacity='.16'") + p('M22 1H42L38 14H26z', b));
    temas.padre = {
        piezas: {
            corbata1: corbata('#2f6a98', '#1b4262', linea('M14 30L50 14M14 42L50 26M14 54L50 38M14 66L50 50', '#e8a33d', 4)),
            corbata2: corbata('#a63d2f', '#7f2b20', [[28, 22], [35, 28], [27, 35], [36, 41], [28, 48], [34, 54]].map(([x, y]) => c(x, y, 2.2, '#f6dfb4')).join('')),
            corbata3: corbata('#3d7a63', '#2a5a48', linea('M24 14V60M32 14V63M40 14V60M16 24H48M16 34H48M16 44H48M16 54H48', '#9fceb3', 1.8)),
            bigote: svg(p('M32 26C26 18 14 20 12 30C11 35 6 36 2 32C2 46 24 50 32 37C40 50 62 46 62 32C58 36 53 35 52 30C50 20 38 18 32 26z', '#7a4a2a') + p('M32 26C38 18 50 20 52 30C53 35 58 36 62 32C62 46 40 50 32 37z', '#5b341b')),
            llave: svg(g('rotate(45 32 32)', p('M27 22H37V48H27z', '#8fa0ad') + p('M32 22H37V48H32z', '#6d7f8c') + p('M22 2V12L27 16H37L42 12V2C50 6 50 20 42 25H22C14 20 14 6 22 2z', '#9fb0bc') + p('M42 2C50 6 50 20 42 25H32V16H37L42 12z', '#7b8d9a') + c(32, 52, 10, '#8fa0ad') + c(32, 52, 4.5, '#4b5a65'))),
            taza: svg(taza('#e8a33d', '#c57f1e', linea('M22 14C18 10 26 8 22 3M33 14C29 10 37 8 33 3', '#a99f90', 2.6) + g('translate(19 33) scale(.36)', corazon('#a63d2f', '#7f2b20')))),
            mate: svg(mate),
            auto: svg(p('M8 44C6 30 16 28 30 27L44 11C46 9 50 8 54 8H92C98 8 102 10 106 14L119 27C136 28 148 31 150 44V50H8z', '#c8452f') + p('M8 40H150V50H8z', '#98301e') + p('M41 27L52 15H70V27zM75 27V15H93C96 15 98 16 100 18L109 27z', '#a9d3e0') + p('M41 27L52 15H58L47 27zM75 27V22L82 15H88L76 27z', '#e4f4f8') + linea('M72.5 14V46M78 33H84', '#98301e', 2) + rect(4, 43, 14, 6, '#c9d1d6', 3) + rect(140, 43, 14, 6, '#c9d1d6', 3) + c(146, 36, 4, '#f9dc84') +
                [40, 118].map((x) => c(x, 50, 13, '#3a3e47') + c(x, 50, 7, '#c9d1d6') + c(x, 50, 2.5, '#6d7780')).join('') + linea('M50 7H98', '#8a5828', 3) + rect(56, -4, 20, 10, '#b5793b', 2) + rect(79, -1, 15, 7, '#2f6a98', 2), '0 -6 158 70')
        },
        caen: { mov: 'caer', lista: ['bigote', 'corbata1', 'mate', 'llave', 'taza', 'corbata2'], n: 14, tam: [22, 38] },
        cuelgan: { tipo: 'hilos', lista: ['corbata1', 'corbata2', 'corbata3'], hilo: '#a08b6c' },
        escena: [{ pieza: 'auto', mov: 'cruzar', ancho: 190, abajo: true, dur: 11, espera: 1.5 }],
        muestra: ['corbata1', 'bigote', 'taza']
    };
}

/* =========================================================== INVIERNO */
{
    const altos = [14, 30, 18, 42, 26, 14, 38, 20, 30, 16];
    let borde = 'M0 0H160V9', sombra = '';
    altos.forEach((h, i) => { const x = 160 - i * 16; borde += `Q${x - 5} 9 ${x - 8} ${h}Q${x - 11} 9 ${x - 16} 9`; sombra += p(`M${x - 8} ${h}Q${x - 5} 9 ${x} 9V4H${x - 8}z`, '#8fc3e6'); });
    temas.invierno = {
        piezas: {
            copo: svg(copo('#6fb1df')), copo2: svg(copo('#3f86bd')),
            gorro: svg(c(32, 9, 8, '#f2d7b0') + p('M8 46C6 22 20 14 32 14S58 22 56 46z', '#c8452f') + p('M32 14C44 14 58 22 56 46H32z', '#9c2f1d') + linea('M11 34L19 28L27 34L35 28L43 34L53 28', '#f2d7b0', 3.5) + rect(5, 44, 54, 13, '#f2d7b0', 6) + linea('M14 47V54M23 47V54M32 47V54M41 47V54M50 47V54', '#d6b27e', 2.2)),
            guante: svg(p('M18 46V22C18 4 44 4 44 22V28C48 20 58 22 56 31C54 38 48 42 44 46z', '#2c7f8c') + p('M34 9C40 10 44 14 44 22V28C48 20 58 22 56 31C54 38 48 42 44 46H34z', '#1e5f6a') + rect(15, 45, 32, 13, '#f0b25a', 5) + g('translate(20 18) scale(.34)', copo('#d9f0f4'))),
            taza: svg(taza('#c8452f', '#9c2f1d', linea('M22 13C18 9 26 7 22 2M33 13C29 9 37 7 33 2', '#a99f90', 2.6) + rect(20, 18, 9, 8, '#fff4e3', 2.5) + rect(31, 19, 9, 8, '#f3dcc0', 2.5))),
            muneco: svg(linea('M14 66L-2 54M66 66L82 54M3 58L-2 49M77 58L83 49', '#7a4a28', 3) + c(40, 72, 29, '#d3e6f3') + p('M40 43a29 29 0 0 1 0 58z', '#b3cfe2') + c(40, 34, 18, '#dfeef8') + p('M40 16a18 18 0 0 1 0 36z', '#c2d9ea') + p('M24 12H56V17H24zM29 -8H51V13H29z', '#3f5070') + p('M29 6H51V12H29z', '#c8452f') + c(34, 31, 2.5, '#26303f') + c(47, 31, 2.5, '#26303f') + p('M40 35L58 39L40 41z', '#f0832c') + linea('M34 44C38 47 44 47 48 43', '#26303f', 2) + p('M22 47C32 54 48 54 58 47L60 54C48 61 32 61 20 54z', '#c8452f') + p('M50 54L60 52L66 72L55 74z', '#9c2f1d') + c(40, 67, 2.5, '#26303f') + c(40, 78, 2.5, '#26303f'), '-6 -10 94 100'),
            carambanos: svg(p(borde + 'z', '#b9dcf2') + sombra + p('M0 0H160V5H0z', '#dcf0fb'), '0 0 160 44')
        },
        caen: { mov: 'caer', lista: ['copo', 'copo2', 'gorro', 'copo', 'guante', 'copo2', 'taza', 'copo'], n: 18, tam: [14, 36] },
        cuelgan: { tipo: 'tira', pieza: 'carambanos', alto: 34 },
        escena: [{ pieza: 'muneco', mov: 'asomar', ancho: 150, x: 8, dur: 9, espera: 1.5 }],
        muestra: ['copo', 'gorro', 'taza']
    };
}

/* ============================================================== AMIGO */
{
    const burbuja = (a, b, dentro) => svg(p('M12 6H52C58 6 62 10 62 16V36C62 42 58 46 52 46H28L14 60L16 46H12C6 46 2 42 2 36V16C2 10 6 6 12 6z', a) + p('M32 6H52C58 6 62 10 62 16V36C62 42 58 46 52 46H32z', b) + dentro);
    const termo = linea('M44 24C60 24 60 50 46 52', '#22695f', 6) + p('M10 18H46V74H10z', '#2f9c95') + p('M28 18H46V74H28z', '#1f7a74') + p('M14 6H42V18H14z', '#c3ccd2') + p('M28 6H42V18H28z', '#9eabb3') + p('M12 18L2 24L12 28z', '#9eabb3') + rect(10, 38, 36, 14, '#f5b93a') + g('translate(20.4 37.6) scale(.24)', p(CORAZON, '#e8567c'));
    temas.amigo = {
        piezas: {
            risa: burbuja('#f5b93a', '#dd9a1b', c(23, 20, 3.2, '#4a2c0a') + c(41, 20, 3.2, '#4a2c0a') + p('M19 27H45C44 37 37 41 32 41S20 37 19 27z', '#4a2c0a') + p('M25 37C28 33 36 33 39 37C35 41.5 29 41.5 25 37z', '#ea5a5a')),
            cora: burbuja('#e8567c', '#c53a61', g('translate(18.5 12.5) scale(.42)', p(CORAZON, '#fff1e6'))),
            puntos: burbuja('#2f9c95', '#1f7a74', c(18, 26, 4, '#eafff9') + c(32, 26, 4, '#eafff9') + c(46, 26, 4, '#eafff9')),
            mate: svg(mate),
            pizza: svg(p('M4 14C22 4 42 4 60 14L34 62H30z', '#f3c356') + p('M32 6.5C42 6.5 51 9 60 14L34 62H32z', '#dda436') + p('M4 14C22 4 42 4 60 14L57 21C41 12 23 12 7 21z', '#b5713a') + c(22, 25, 5, '#cf3a33') + c(40, 26, 5, '#b32a25') + c(31, 41, 5, '#cf3a33') + c(32, 22, 2, '#4c7a3a') + c(28, 33, 1.8, '#4c7a3a') + c(38, 37, 1.8, '#4c7a3a')),
            pulsera: svg(c(32, 32, 22, 'none', "stroke='#2f9c95' stroke-width='9'") + c(32, 32, 22, 'none', "stroke='#f5b93a' stroke-width='9' stroke-dasharray='8 15'") + c(32, 32, 22, 'none', "stroke='#e8567c' stroke-width='3' stroke-dasharray='6 17'")),
            ronda: svg(g('translate(0 14) rotate(-6 32 32)', mate) + g('translate(64 0)', termo), '0 0 124 76'),
            tira: banderines([['#f5b93a', '#dd9a1b'], ['#e8567c', '#c53a61'], ['#2f9c95', '#1f7a74'], ['#f3ddb0', '#dcc08a']], { forma: 'cola' })
        },
        caen: { mov: 'subir', lista: ['risa', 'mate', 'cora', 'pizza', 'puntos', 'pulsera'], n: 14, tam: [22, 38] },
        cuelgan: { tipo: 'tira', pieza: 'tira', alto: 42 },
        escena: [{ pieza: 'ronda', mov: 'asomar', ancho: 170, x: 8, dur: 8, espera: 1.5 }],
        muestra: ['risa', 'mate', 'cora']
    };
}

/* =============================================================== NIÑO */
{
    const barrilete = p('M32 2L54 24L32 52z', '#2f7fd0') + p('M32 2L10 24L32 52z', '#f5c542') + p('M10 24H32V52z', '#e8503f') + p('M32 24H54L32 52z', '#2aa876') + linea('M32 2V52M10 24H54', '#7a5a34', 1.6);
    const cubo = (a, b, d, letra = '') => p('M6 20L32 8L58 20L32 32z', a) + p('M6 20L32 32V60L6 48z', b) + p('M58 20L32 32V60L58 48z', d) + letra;
    const oso = c(13, 15, 10, '#b5793b') + c(51, 15, 10, '#965f29') + c(13, 15, 5, '#e6b98a') + c(51, 15, 5, '#d3a271') + c(32, 35, 26, '#c58b4c') + p('M32 9a26 26 0 0 1 0 52z', '#ab7337') + el(32, 44, 12, 10, '#f0d3a8') + c(22, 31, 3.2, '#2b1a10') + c(42, 31, 3.2, '#2b1a10') + el(32, 39, 4.5, 3, '#2b1a10') + linea('M32 42V46M32 46C29 49 27 48 26 47M32 46C35 49 37 48 38 47', '#2b1a10', 2);
    const rueda = (x, y, R, a) => c(x, y, R, a) + c(x, y, r(R * .45), '#fff0c9');
    temas.nino = {
        piezas: {
            barrilete: svg(barrilete + linea('M32 52C26 56 38 58 32 63', '#e8503f', 2.4)),
            trompo: svg(p('M28 2H36V14H28z', '#b5793b') + p('M8 24C8 12 56 12 56 24C56 36 42 46 34 56L32 63L30 56C22 46 8 36 8 24z', '#e8503f') + p('M32 15C46 15 56 18 56 24C56 36 42 46 34 56L32 63z', '#bb3527') + p('M8.5 27C18 34 46 34 55.5 27C54 33 50 37 46 42C38 45 26 45 18 42C13 37 10 33 8.5 27z', '#f5c542')),
            cohete: svg(g('rotate(38 32 32)', p('M26 50C22 56 30 58 32 64C34 58 42 56 38 50z', '#f0932b') + p('M22 34L10 48L22 48zM42 34L54 48L42 48z', '#e8503f') + p('M32 0C46 12 46 34 41 50H23C18 34 18 12 32 0z', '#cfdbe3') + p('M32 0C46 12 46 34 41 50H32z', '#aabcc9') + p('M32 0C38 5 41 10 42.5 15H21.5C23 10 26 5 32 0z', '#e8503f') + c(32, 26, 6.5, '#2f7fd0') + c(32, 26, 3.5, '#a8d6f5'))),
            oso: svg(oso),
            cubo: svg(cubo('#f9d975', '#2f7fd0', '#1f5fa3', linea('M14 45L18 31L24 49M15.5 40L21.5 43', '#fff4d8', 3) + c(45, 40, 6, '#f5c542'))),
            globo: svg(globo('#e8503f', '#bb3527')), globo2: svg(globo('#2aa876', '#1b7d56')),
            tren: svg(linea('M50 46H92M124 46H140', '#7a6248', 3) +
                g('translate(8 4) scale(.4)', cubo('#f9d975', '#e8503f', '#bb3527')) + g('translate(32 4) scale(.38)', c(32, 35, 26, '#f5c542') + p('M32 9a26 26 0 0 1 0 52z', '#d1961c')) + g('translate(91 -1) scale(.5)', oso) +
                g('translate(2 0)', p('M4 26H56V48H4z', '#2aa876') + p('M4 40H56V48H4z', '#1b7d56') + rueda(16, 50, 8, '#e8503f') + rueda(44, 50, 8, '#e8503f')) +
                g('translate(74 0)', p('M4 26H56V48H4z', '#f0932b') + p('M4 40H56V48H4z', '#c46c10') + rueda(16, 50, 8, '#2f7fd0') + rueda(44, 50, 8, '#2f7fd0')) +
                g('translate(140 0)', p('M4 4H32V48H4z', '#e8503f') + p('M0 -1H36V6H0z', '#bb3527') + rect(10, 11, 16, 14, '#bfe6f5', 2) + p('M32 20H66C74 20 76 26 76 34V48H32z', '#2f7fd0') + p('M32 36H76V48H32z', '#1f5fa3') + p('M52 20L49 4H67L64 20z', '#f5c542') + c(76, 34, 4, '#f9d975') + p('M72 44L88 54H72z', '#bb3527') + rueda(18, 47, 11, '#f5c542') + rueda(43, 50, 8, '#f5c542') + rueda(62, 50, 8, '#f5c542')) +
                c(196, -6, 6, '#c3ced5') + c(184, -15, 8, '#cfd9df') + c(167, -20, 6, '#dbe3e8'), '0 -28 230 88'),
            vuelo: svg(linea('M53 70C40 84 70 92 56 108C46 120 62 128 54 138', '#8a7a5c', 1.8) + [[49, 86, '#e8503f'], [60, 103, '#f5c542'], [53, 120, '#2f7fd0']].map(([x, y, col]) => p(`M${x} ${y}L${x - 9} ${y - 5}V${y + 5}zM${x} ${y}L${x + 9} ${y - 5}V${y + 5}z`, col)).join('') + g('translate(8 -2) scale(1.4)', barrilete), '0 0 104 140'),
            tira: banderines([['#e8503f', '#bb3527'], ['#f5c542', '#d1961c'], ['#2f7fd0', '#1f5fa3'], ['#2aa876', '#1b7d56'], ['#f0932b', '#c46c10']])
        },
        caen: { mov: 'flotar', lista: ['barrilete', 'oso', 'trompo', 'globo', 'cohete', 'cubo', 'globo2'], n: 15, tam: [24, 42] },
        cuelgan: { tipo: 'tira', pieza: 'tira', alto: 42 },
        escena: [{ pieza: 'tren', mov: 'cruzar', ancho: 270, abajo: true, dur: 13, espera: 1 }, { pieza: 'vuelo', mov: 'esquina', ancho: 120, vaiven: true, dur: 15, espera: .6 }],
        muestra: ['barrilete', 'oso', 'cohete']
    };
}

/* ========================================================== PRIMAVERA */
{
    const tulipan = (a, b) => svg(linea('M32 34V62', '#4c9a4a', 4) + p('M32 60C22 56 16 46 16 38C26 42 32 50 32 60z', '#5fb05a') + p('M32 60C42 56 48 46 48 38C38 42 32 50 32 60z', '#3f8540') + p('M16 8C20 8 23 12 24 16L32 4L40 16C41 12 44 8 48 8C52 24 46 37 32 37S12 24 16 8z', a) + p('M32 4L40 16C41 12 44 8 48 8C52 24 46 37 32 37z', b));
    const ala = (a, b, m) => p('M31 30C24 8 4 4 4 18C4 30 18 34 31 33z', a) + p('M31 33C18 33 10 42 14 50C20 60 30 46 31 35z', b) + c(13, 18, 4, m) + c(19, 47, 3, m);
    const mariposa = (a, b, m) => svg(ala(a, b, m) + g('translate(64 0) scale(-1 1)', ala(a, b, m)) + linea('M32 24V46', '#5b4232', 4) + linea('M32 24C30 16 27 14 25 13M32 24C34 16 37 14 39 13', '#5b4232', 1.8));
    const hojas = [[12, 5, 150], [30, 6, 20], [52, 10, 190], [72, 11, 10], [104, 5, 170], [126, 2, 30], [148, 1, 160], [168, 4, 10]].map(([x, y, a], i) => g(`translate(${x} ${y}) rotate(${a})`, p('M0 0C4 -8 14 -8 18 0C14 8 4 8 0 0z', i % 2 ? '#5fb05a' : '#3f8540'))).join('');
    const flores = [[40, 10, '#ef86ab', '#e0658f'], [88, 12, '#f5c542', '#dfa72a'], [136, 5, '#8f7bd6', '#735dbd']].map(([x, y, a, b]) => g(`translate(${x - 13} ${y - 5}) scale(.4)`, flor(a, b, '#fff1c9', 6, 16, 9, 13))).join('');
    temas.primavera = {
        piezas: {
            margarita: svg(flor('#f5cdd9', '#ecb6c6', '#f2a92c', 10, 17, 5.5, 12)), violeta: svg(flor('#8f7bd6', '#735dbd', '#f5c542', 6, 15, 9, 13)),
            tulipan: tulipan('#f2664f', '#d0452f'), tulipan2: tulipan('#f5b93a', '#dd9a1b'), petalo: svg(petalo('#f5a3bb', '#e67f9d')),
            mariposa: mariposa('#f0832c', '#f5b93a', '#8a3d0c'), mariposa2: mariposa('#3f9fd0', '#7cc7e3', '#17506f'),
            enredadera: svg(linea('M0 6C30 -2 60 22 90 8S150 -2 180 6', '#4c9a4a', 3) + hojas + flores, '0 -8 180 38')
        },
        caen: { mov: 'caer', lista: ['petalo', 'margarita', 'petalo', 'tulipan', 'petalo', 'violeta', 'tulipan2'], n: 18, tam: [14, 36] },
        cuelgan: { tipo: 'tira', pieza: 'enredadera', alto: 38 },
        escena: [{ pieza: 'mariposa', mov: 'cruzar', ancho: 56, y: 28, aletea: true, dur: 13, espera: .8 }, { pieza: 'mariposa2', mov: 'cruzar', ancho: 44, y: 52, aletea: true, dur: 13.5, espera: 2 }],
        muestra: ['margarita', 'mariposa', 'tulipan']
    };
}

/* ============================================================== MADRE */
{
    const ROSA = ['#f2a08f', '#ea8b7c', '#e8705f', '#dd5f50', '#c94a42', '#b83c37', '#8f2a2a'], CREMA = ['#f7cfa6', '#f1bd8c', '#eca772', '#e3965f', '#d67f47', '#c76f38', '#9d5224'], VINO = ['#c76a86', '#b95877', '#a84466', '#98375a', '#832a4c', '#74213f', '#f0b25a'];
    const conHojas = (cuerpo) => p('M14 44C2 42 0 54 2 62C14 62 20 56 22 48z', '#5c8a5a') + p('M50 44C62 42 64 54 62 62C50 62 44 56 42 48z', '#46704a') + cuerpo;
    const colgada = (tonos) => svg(linea('M32 0V24', '#5c8a5a', 3) + p('M32 14C22 8 16 12 14 18C22 22 28 20 32 14z', '#6f9d68') + p('M32 14C42 8 48 12 50 18C42 22 36 20 32 14z', '#5c8a5a') + g('translate(6 18) scale(.8)', peonia(tonos)), '0 0 64 70');
    const ramo = svg(
        p('M22 50C8 40 4 24 12 14C26 22 34 36 32 52z', '#6f9d68') + p('M98 50C112 40 116 24 108 14C94 22 86 36 88 52z', '#5c8a5a') + p('M52 30C46 14 54 4 60 0C66 4 74 14 68 30z', '#6f9d68') +
        g('translate(4 22) scale(.86)', peonia(CREMA)) + g('translate(62 22) scale(.86)', peonia(VINO)) + g('translate(28 8)', peonia(ROSA)) + g('translate(34 44) scale(.8)', peonia(CREMA)) + g('translate(12 50) scale(.62)', peonia(VINO)) + g('translate(70 50) scale(.62)', peonia(ROSA)) +
        p('M14 70L60 96L106 70L72 134H48z', '#d9b48a') + p('M60 96L106 70L72 134H60z', '#c0976a') + linea('M42 108C54 114 66 114 78 108', '#a84466', 6) + p('M60 111L44 102V121zM60 111L76 102V121z', '#c76a86'), '0 -2 120 136');
    temas.madre = {
        piezas: {
            peonia: svg(conHojas(peonia(ROSA))), peonia2: svg(conHojas(peonia(CREMA))), peonia3: svg(conHojas(peonia(VINO))),
            petalo: svg(petalo('#f2a08f', '#e8705f')), petalo2: svg(petalo('#f7cfa6', '#eca772')), petalo3: svg(petalo('#c76a86', '#a84466')),
            sobre: svg(g('rotate(-8 32 32)', p('M5 14H59V52H5z', '#f2cfa9') + p('M5 52L28 32H36L59 52z', '#e3b98c') + p('M5 14H59L32 37z', '#f9e2c8', "stroke='#d8a878' stroke-width='1.5'") + g('translate(22 24) scale(.31)', peonia(ROSA)))),
            colgada1: colgada(ROSA), colgada2: colgada(CREMA), colgada3: colgada(VINO), ramo
        },
        caen: { mov: 'caer', lista: ['petalo', 'peonia', 'petalo2', 'sobre', 'petalo3', 'peonia2', 'petalo', 'peonia3'], n: 18, tam: [14, 38] },
        cuelgan: { tipo: 'hilos', lista: ['colgada1', 'colgada2', 'colgada3'], hilo: '#7f9a74' },
        escena: [{ pieza: 'ramo', mov: 'asomar', ancho: 160, x: 8, dur: 11, espera: 1.2 }],
        muestra: ['petalo2', 'peonia', 'sobre']
    };
}

/* ========================================================== HALLOWEEN */
{
    const murcielago = p('M32 24L27 16V24C20 12 10 12 1 16C7 20 8 28 7 34C12 30 17 31 20 37C24 33 28 35 32 43C36 35 40 33 44 37C47 31 52 30 57 34C56 28 57 20 63 16C54 12 44 12 37 24V16z', '#6d4aa1') + p('M32 24L37 16V24C44 12 54 12 63 16C57 20 56 28 57 34C52 30 47 31 44 37C40 33 36 35 32 43z', '#4f3180') + c(29, 27, 1.8, '#f5c542') + c(35, 27, 1.8, '#f5c542');
    const arana = linea('M24 30L8 20L4 30M23 35L6 34L2 46M24 40L10 48L9 60M40 30L56 20L60 30M41 35L58 34L62 46M40 40L54 48L55 60', '#5f4585', 2.8) + c(32, 37, 13, '#6d4aa1') + p('M32 24a13 13 0 0 1 0 26z', '#4f3180') + c(32, 24, 7, '#7d5ab3') + c(29, 23, 2.2, '#f5c542') + c(35, 23, 2.2, '#f5c542') + p('M32 31L36 37L32 43L28 37z', '#f0832c');
    const fantasma = p('M10 62V30C10 12 20 2 32 2S54 12 54 30V62L46.7 55L39.3 62L32 55L24.7 62L17.3 55z', '#d9d0ee', "stroke='#a99acb' stroke-width='1.5'") + p('M32 2C44 2 54 12 54 30V62L46.7 55L39.3 62L32 55z', '#bfb1dc') + el(24, 26, 4, 5.5, '#3a2459') + el(40, 26, 4, 5.5, '#3a2459') + el(32, 38, 4.5, 5.5, '#3a2459') + c(17, 34, 3, '#f0a3b5') + c(47, 34, 3, '#f0a3b5');
    const rincon = [18, 34, 50].map((R) => linea(`M${R} ${r(R * .06)}Q${r(R * .74)} ${r(R * .2)} ${r(R * .84)} ${r(R * .38)}Q${r(R * .6)} ${r(R * .46)} ${r(R * .5)} ${r(R * .68)}Q${r(R * .24)} ${r(R * .64)} 0 ${r(R * .82)}`, '#9a92ad', 1.3)).join('') + linea('M0 0L70 4M0 0L54 24M0 0L32 43M0 0V44', '#9a92ad', 1.4);
    temas.halloween = {
        piezas: {
            calabaza: svg(linea('M32 16C32 8 36 6 40 4', '#4c7a3a', 5) + el(17, 38, 14, 20, '#e8741f') + el(47, 38, 14, 20, '#c95a0f') + el(32, 38, 15, 23, '#f58a2e') + p('M16 32L24 24L28 34zM48 32L40 24L36 34zM32 34L35 40H29z', '#4a1d05') + p('M12 43C20 47 44 47 52 43C50 54 42 57 38 56L36 51L32 56L28 51L25 56C20 56 14 52 12 43z', '#4a1d05')),
            murcielago: svg(murcielago), fantasma: svg(fantasma),
            caramelo: svg(p('M18 32L2 20V44zM46 32L62 20V44z', '#d9480f') + c(32, 32, 16, '#f5c542') + p('M32 16a16 16 0 0 1 0 32C42 42 42 22 32 16z', '#d1961c') + linea('M22 22C28 28 28 38 22 43', '#6d4aa1', 4)),
            arana: svg(arana), baja: svg(linea('M32 -170V22', '#8d86a0', 1.5) + arana, '0 -170 64 234'),
            bandada: svg(g('translate(0 22)', murcielago) + g('translate(62 0) scale(.8)', murcielago) + g('translate(104 38) scale(.62)', murcielago), '0 0 146 80'),
            telarana: svg(rincon + g('translate(150 0) scale(-1 1)', rincon) + linea('M0 1H150', '#9a92ad', 1.6), '0 0 150 46')
        },
        caen: { mov: 'caer', lista: ['calabaza', 'caramelo', 'murcielago', 'fantasma', 'caramelo', 'arana'], n: 14, tam: [20, 38] },
        cuelgan: { tipo: 'tira', pieza: 'telarana', alto: 40 },
        escena: [{ pieza: 'bandada', mov: 'cruzar', ancho: 180, y: 18, dur: 8, espera: 1 }, { pieza: 'baja', mov: 'descolgar', ancho: 52, x: 86, dur: 11, espera: 2 }, { pieza: 'fantasma', mov: 'asomar', ancho: 130, x: 8, dur: 6, espera: 6 }],
        muestra: ['murcielago', 'calabaza', 'fantasma']
    };
}

/* ============================================================ OFERTAS */
{
    const porc = (col, e = 1) => g(`translate(32 38) scale(${e})`, linea('M9 -10L-9 10', col, 4.5) + c(-7.5, -7, 4.5, 'none', `stroke='${col}' stroke-width='3.5'`) + c(7.5, 7, 4.5, 'none', `stroke='${col}' stroke-width='3.5'`));
    const etiqueta = (a, b, col) => svg(p('M32 2L52 18V58C52 60 51 62 48 62H16C13 62 12 60 12 58V18z', a) + p('M32 2L52 18V58C52 60 51 62 48 62H32z', b) + c(32, 14, 4, '#fff6dd') + porc(col));
    temas.ofertas = {
        piezas: {
            etiqueta1: etiqueta('#f5c21a', '#dba307', '#1d1d1f'), etiqueta2: etiqueta('#e23a2e', '#b92419', '#fff3d6'), etiqueta3: etiqueta('#474a54', '#33353d', '#f5c21a'),
            rayo: svg(p('M36 2L10 36H28L22 62L54 24H35z', '#f5c21a') + p('M36 2L35 24H54L22 62L34 30z', '#dba307')),
            bolsa: svg(linea('M21 24V15C21 2 43 2 43 15V24', '#5a5d68', 4) + p('M9 20H55L59 62H5z', '#e23a2e') + p('M32 20H55L59 62H32z', '#b92419') + g('translate(0 4)', porc('#fff3d6', 1.15))),
            moneda: svg(c(32, 32, 27, '#dba307') + c(32, 32, 22, '#f5c21a') + linea('M40 23C36 18 24 19 24 26S40 31 40 38S28 46 23 41M32 15V49', '#a87803', 4))
        },
        caen: { mov: 'caer', lista: ['etiqueta1', 'rayo', 'etiqueta2', 'moneda', 'etiqueta3', 'bolsa'], n: 15, tam: [18, 36] },
        cuelgan: { tipo: 'hilos', lista: ['etiqueta1', 'etiqueta3', 'etiqueta2', 'etiqueta3'], hilo: '#8b8577' },
        escena: [{ pieza: 'bolsa', mov: 'asomar', ancho: 140, x: 8, dur: 8, espera: 1.5 }],
        muestra: ['etiqueta1', 'bolsa', 'rayo']
    };
}

/* ======================================================== ANIVERSARIO */
{
    const vela = (x, col) => rect(x - 2.5, 12, 5, 17, col, 1) + p(`M${x} 1C${x + 5} 7 ${x + 3} 11 ${x} 11S${x - 5} 7 ${x} 1z`, '#f5b93a') + p(`M${x} 5C${x + 2.5} 8 ${x + 1.5} 11 ${x} 11S${x - 2.5} 8 ${x} 5z`, '#e8602c');
    temas.aniversario = {
        piezas: {
            torta: svg(vela(20, '#2f9c95') + vela(32, '#e8567c') + vela(44, '#7a5bd0') + p('M10 28H54V42H10z', '#f6cdb0') + p('M32 28H54V42H32z', '#e8b390') + p('M4 42H60V60H4z', '#e8567c') + p('M32 42H60V60H32z', '#c53a61') + p('M10 28H54V33C50 39 47 33 43 35S37 40 32 35S25 38 21 35S13 38 10 33z', '#7a4326') + linea('M4 48C9 54 13 54 18 48S27 54 32 48S41 54 46 48S55 54 60 48', '#fff0d8', 3)),
            globo1: svg(globo('#e8567c', '#c53a61')), globo2: svg(globo('#f5b93a', '#dd9a1b')), globo3: svg(globo('#2f9c95', '#1f7a74')), globo4: svg(globo('#7a5bd0', '#5b3fab')),
            gorrito: svg(p('M32 10L54 54C44 62 20 62 10 54z', '#7a5bd0') + p('M32 10L54 54C49 58 41 60 32 60z', '#5b3fab') + linea('M25 25C30 29 36 29 40 26M20 36C28 41 38 41 45 36M15 46C26 52 40 52 50 46', '#f5b93a', 3.5) + c(32, 9, 7, '#e8567c')),
            papel1: svg(confeti('#e8567c')), papel2: svg(confeti('#f5b93a')), papel3: svg(confeti('#2f9c95')),
            tira: banderines([['#e8567c', '#c53a61'], ['#f5b93a', '#dd9a1b'], ['#2f9c95', '#1f7a74'], ['#7a5bd0', '#5b3fab']])
        },
        caen: { mov: 'subir', lista: ['globo1', 'globo2', 'papel1', 'globo3', 'gorrito', 'globo4', 'papel3', 'papel2'], n: 16, tam: [18, 46] },
        cuelgan: { tipo: 'tira', pieza: 'tira', alto: 42 },
        escena: [{ pieza: 'torta', mov: 'asomar', ancho: 160, x: 8, dur: 10, espera: 1.5 }],
        muestra: ['globo1', 'torta', 'gorrito']
    };
}

/* ------------------------------------------------- control y escritura */
for (const [id, t] of Object.entries(temas)) {
    const usadas = [...t.caen.lista, ...(t.cuelgan.lista || [t.cuelgan.pieza]), ...t.escena.map((e) => e.pieza), ...t.muestra].filter((n) => n !== '@anio');
    usadas.forEach((n) => { if (!t.piezas[n]) throw new Error(`${id}: falta la pieza «${n}»`); });
    Object.entries(t.piezas).forEach(([n, s]) => { if (/NaN|undefined/.test(s)) throw new Error(`${id}/${n}: SVG con valores inválidos`); });
    // La decoración «sólo al entrar» dura 16 s: nada puede quedar a mitad de camino
    t.escena.forEach((e) => { if (e.espera + e.dur * (e.veces || 1) > 16) throw new Error(`${id}/${e.pieza}: la escena supera los 16 s`); });
}
const destino = fileURLToPath(new URL('../cms/temporadas.json', import.meta.url));
// Un renglón por tema: el diff de git dice qué temporada cambió.
const salida = '{\n"version":1,\n"temas":{\n' + Object.entries(temas).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n}\n';
writeFileSync(destino, salida);
console.log(`${Object.keys(temas).length} temas · ${Math.round(salida.length / 1024)} KB → ${destino}`);
