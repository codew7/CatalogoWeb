/* ==========================================================================
   catalogo-datos.js · lectura y filtrado de artículos para las salidas
   descargables / imprimibles del catálogo:
     · catalogo-imprimible.html (PDF en hojas A4)
     · lista-dolares.html       (tabla en US$ descargable como .xls)
   --------------------------------------------------------------------------
   Lee la hoja "Lista" (mismo endpoint que catalogo.html), espera las reglas
   del Panel Catálogos HomePoint (cms/catalogo-cms.js en modo "datos") y deja
   sólo los artículos con stock que el panel no oculta ni marca «sin stock»,
   agrupados por categoría (A-Z) y ordenados por nombre.

   Los helpers marcados «de catalogoRAW.js» repiten la lógica del catálogo
   web: si cambian allá (columnas, stock, montos), revisar acá.
   Carga: después de config.js y cms/catalogo-cms.js, antes del JS de la página.
   ========================================================================== */
(function () {
    'use strict';

    // Columnas de la hoja (índice del array de cada fila). Ver catalogoRAW.js.
    var COL = {
        categoria: 0,   // A
        imagenes: 1,    // B (varias URLs separadas por coma)
        codigo: 2,      // C
        nombre: 3,      // D
        dolares: 5,     // F (valor en US$)
        lista: 6,       // G (precio de lista)
        oferta: 9,      // J
        stock: 10,      // K
        mayorista: 13,  // N
        descripcion: 14,// O
        medidas: 15     // P
    };

    var ESPERA_CMS_MS = 4000; // tope para esperar las reglas del panel

    function txt(v) { return String(v == null ? '' : v).trim(); }

    function sinHTML(s) { return txt(String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')); }

    function dosDigitos(n) { return (n < 10 ? '0' : '') + n; }

    // de catalogoRAW.js · montos como vienen de la hoja ("11,210", "$ 11.210", "8.900,50", "12.5")
    function parsearMonto(valor) {
        var limpio = String(valor == null ? '' : valor).replace(/[^0-9.,-]+/g, '');
        if (/^-?\d{1,3}([.,]\d{3})+$/.test(limpio)) return parseFloat(limpio.replace(/[.,]/g, '')) || 0;
        if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(limpio)) return parseFloat(limpio.replace(/\./g, '').replace(',', '.')) || 0;
        return parseFloat(limpio.replace(/,/g, '')) || 0;
    }

    function cms() { return window.HPCMS || null; }

    function cmsGet(ruta, porDefecto) {
        try { return cms() ? cms().get(ruta, porDefecto) : porDefecto; } catch (e) { return porDefecto; }
    }

    function formatearTel(numero) {
        try { if (cms()) return cms().formatearTel(numero); } catch (e) { /* nada */ }
        return '+' + String(numero).replace(/\D+/g, '');
    }

    // de catalogoRAW.js · getStockDe() sin la regla del panel (va aparte)
    function stockDe(fila) {
        var n = parseInt(txt(fila[COL.stock]), 10);
        return isNaN(n) ? 0 : n;
    }

    // 'ocultar' | 'sinStock' | null
    function reglaPanel(fila) {
        try { return cms() && typeof cms().reglaArticulo === 'function' ? cms().reglaArticulo(fila) : null; } catch (e) { return null; }
    }

    function ofertasPausadas() {
        try { return !!(cms() && cms().ofertasPausadas()); } catch (e) { return false; }
    }

    // Con stock (1 unidad alcanza) y sin regla del panel que lo oculte o lo deje sin stock
    function disponible(fila) {
        return stockDe(fila) > 0 && !reglaPanel(fila);
    }

    function leerHoja() {
        var c = window.GOOGLE_SHEETS_CONFIG || (typeof GOOGLE_SHEETS_CONFIG !== 'undefined' ? GOOGLE_SHEETS_CONFIG : null);
        if (!c) return Promise.reject(new Error('Falta config.js'));
        var url = 'https://sheets.googleapis.com/v4/spreadsheets/' + c.SPREADSHEET_ID +
            '/values/' + encodeURIComponent(c.RANGO) + '?key=' + c.API_KEY;
        return fetch(url, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('La hoja respondió ' + r.status);
            return r.json();
        }).then(function (data) {
            return (data.values || []).filter(function (f) { return txt(f[COL.nombre]) !== ''; });
        });
    }

    // Resuelve true si llegó la configuración del panel, false si se cumplió el tope.
    function esperarCMS() {
        return new Promise(function (resolver) {
            var inicio = Date.now();
            (function mirar() {
                var h = cms();
                if (h && typeof h.cargado === 'function' && h.cargado()) return resolver(true);
                if (Date.now() - inicio > ESPERA_CMS_MS) return resolver(false);
                setTimeout(mirar, 100);
            })();
        });
    }

    function comparar(a, b) { return a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true }); }

    // filas disponibles → { categorias: [{ nombre, id, articulos }], total }
    // mapear(fila) arma el artículo de cada página; tiene que devolver { codigo, nombre, ... }.
    function agrupar(filas, mapear) {
        var porCategoria = new Map();
        var total = 0;
        filas.forEach(function (f) {
            if (!disponible(f)) return;
            var cat = txt(f[COL.categoria]) || 'Otros';
            if (!porCategoria.has(cat)) porCategoria.set(cat, []);
            porCategoria.get(cat).push(mapear(f));
            total++;
        });
        var categorias = Array.from(porCategoria.keys()).sort(comparar).map(function (nombre, i) {
            var arts = porCategoria.get(nombre).sort(function (a, b) {
                return comparar(a.nombre, b.nombre) || comparar(a.codigo, b.codigo);
            });
            return { nombre: nombre, id: 'cat-' + (i + 1), articulos: arts };
        });
        return { categorias: categorias, total: total };
    }

    // Lee la hoja y espera el panel a la vez → { filas, conPanel }
    function cargar() {
        return Promise.all([leerHoja(), esperarCMS()]).then(function (r) {
            return { filas: r[0], conPanel: r[1] };
        });
    }

    var hoy = new Date();

    window.HPDatos = {
        COL: COL,
        txt: txt,
        sinHTML: sinHTML,
        parsearMonto: parsearMonto,
        cmsGet: cmsGet,
        formatearTel: formatearTel,
        ofertasPausadas: ofertasPausadas,
        disponible: disponible,
        agrupar: agrupar,
        cargar: cargar,
        hoy: hoy,
        fecha: dosDigitos(hoy.getDate()) + '/' + dosDigitos(hoy.getMonth() + 1) + '/' + hoy.getFullYear(),
        fechaArchivo: hoy.getFullYear() + '-' + dosDigitos(hoy.getMonth() + 1) + '-' + dosDigitos(hoy.getDate())
    };
})();
