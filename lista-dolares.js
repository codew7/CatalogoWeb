/* ==========================================================================
   lista-dolares.js · Lista de precios en US$ (código, artículo, valor col F)
   --------------------------------------------------------------------------
   Mismos datos y filtros que el catálogo imprimible (catalogo-datos.js):
   sólo artículos con stock que el Panel no oculta, por categoría (A-Z) y
   nombre. Muestra la tabla en pantalla y la descarga como .xls (Excel
   97-2003, BIFF8) con SheetJS, que se carga recién cuando hace falta.
   ========================================================================== */
(function () {
    'use strict';

    var D = window.HPDatos;
    var COL = D.COL;
    var SHEETJS_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    var FORMATO_USD = '"US$" #,##0.00';

    var $estado = document.getElementById('estado');
    var $progreso = document.getElementById('progreso');
    var $cuerpo = document.getElementById('cuerpo');
    var $buscar = document.getElementById('buscar');
    var $sinRes = document.getElementById('sinResultados');
    var $btnXls = document.getElementById('btnDescargar');
    var $btnImp = document.getElementById('btnImprimir');

    var datos = null; // { categorias, total }

    /* ------------------------------------------------------------ util */

    function el(tag, clase, texto) {
        var n = document.createElement(tag);
        if (clase) n.className = clase;
        if (texto != null) n.textContent = texto;
        return n;
    }

    function estado(mensaje, tipo) {
        $estado.textContent = mensaje;
        $estado.className = 'barra-estado' + (tipo ? ' es-' + tipo : '');
    }

    function progreso(f) {
        $progreso.style.width = Math.round(f * 100) + '%';
        $progreso.parentNode.classList.toggle('completo', f >= 1);
    }

    function formatearUSD(n) {
        return 'US$ ' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function normalizar(s) {
        var t = String(s || '').toLowerCase();
        try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* nada */ }
        return t.replace(/\s+/g, ' ').trim();
    }

    function mensaje(titulo, detalle) {
        var marco = document.querySelector('.tabla-marco');
        marco.innerHTML = '';
        var m = el('div', 'mensaje');
        m.appendChild(el('strong', null, titulo));
        m.appendChild(el('span', null, detalle));
        marco.appendChild(m);
    }

    /* ------------------------------------------------------------ tabla */

    function armarDatos(filas) {
        return D.agrupar(filas, function (f) {
            return {
                codigo: D.txt(f[COL.codigo]),
                nombre: D.txt(f[COL.nombre]),
                usd: D.parsearMonto(f[COL.dolares])
            };
        });
    }

    function dibujarTabla() {
        var frag = document.createDocumentFragment();
        datos.categorias.forEach(function (cat) {
            var g = el('tr', 'grupo');
            var td = el('td', null, cat.nombre);
            td.colSpan = 3;
            td.appendChild(el('span', null, cat.articulos.length + (cat.articulos.length === 1 ? ' artículo' : ' artículos')));
            g.appendChild(td);
            g._filas = [];
            frag.appendChild(g);

            cat.articulos.forEach(function (a) {
                var tr = el('tr', 'fila');
                tr.appendChild(el('td', 'codigo', a.codigo));
                tr.appendChild(el('td', 'nombre', a.nombre));
                tr.appendChild(el('td', 'precio' + (a.usd > 0 ? '' : ' consultar'), a.usd > 0 ? formatearUSD(a.usd) : 'Consultar'));
                tr._busqueda = normalizar(a.codigo + ' ' + a.nombre);
                g._filas.push(tr);
                frag.appendChild(tr);
            });
        });
        $cuerpo.innerHTML = '';
        $cuerpo.appendChild(frag);
    }

    function filtrar() {
        var q = normalizar($buscar.value);
        var palabras = q ? q.split(' ') : [];
        var visibles = 0;
        Array.prototype.forEach.call($cuerpo.querySelectorAll('tr.grupo'), function (g) {
            var enGrupo = 0;
            g._filas.forEach(function (tr) {
                var ok = palabras.every(function (p) { return tr._busqueda.indexOf(p) !== -1; });
                tr.hidden = !ok;
                if (ok) enGrupo++;
            });
            g.hidden = enGrupo === 0;
            visibles += enGrupo;
        });
        $sinRes.hidden = visibles > 0;
    }

    /* ------------------------------------------------------------ Excel */

    var sheetjs = null;
    function cargarSheetJS() {
        if (window.XLSX) return Promise.resolve(window.XLSX);
        if (sheetjs) return sheetjs;
        sheetjs = new Promise(function (ok, falla) {
            var s = document.createElement('script');
            s.src = SHEETJS_URL;
            s.async = true;
            s.onload = function () { window.XLSX ? ok(window.XLSX) : falla(new Error('SheetJS no cargó')); };
            s.onerror = function () { sheetjs = null; falla(new Error('No se pudo descargar SheetJS')); };
            document.head.appendChild(s);
        });
        return sheetjs;
    }

    // Hoja: título, vigencia, encabezados y una fila por artículo.
    // La categoría va en su propia columna para poder filtrar y ordenar en Excel.
    function armarLibro(XLSX) {
        var filas = [
            ['HomePoint · Distribuidora Mayorista — Lista de precios en dólares'],
            ['Vigente al ' + D.fecha + ' · Artículos con stock disponible · Precios en US$ sujetos a modificación sin previo aviso'],
            [],
            ['Categoría', 'Código', 'Artículo', 'Precio US$']
        ];
        var FILA_DATOS = filas.length; // índice (base 0) de la primera fila de artículos
        datos.categorias.forEach(function (cat) {
            cat.articulos.forEach(function (a) {
                filas.push([cat.nombre, a.codigo, a.nombre, a.usd > 0 ? a.usd : 'Consultar']);
            });
        });

        var ws = XLSX.utils.aoa_to_sheet(filas);

        for (var r = FILA_DATOS; r < filas.length; r++) {
            // Código siempre como texto: conserva ceros a la izquierda
            var celCod = ws[XLSX.utils.encode_cell({ r: r, c: 1 })];
            if (celCod) { celCod.t = 's'; celCod.v = String(celCod.v); }
            var celUsd = ws[XLSX.utils.encode_cell({ r: r, c: 3 })];
            if (celUsd && celUsd.t === 'n') celUsd.z = FORMATO_USD;
        }

        var anchoNombre = filas.slice(FILA_DATOS).reduce(function (m, f) { return Math.max(m, String(f[2]).length); }, 30);
        ws['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: Math.min(anchoNombre + 2, 70) }, { wch: 14 }];
        ws['!merges'] = [
            { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
            { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } }
        ];
        ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: FILA_DATOS - 1, c: 0 }, e: { r: filas.length - 1, c: 3 } }) };

        var wb = XLSX.utils.book_new();
        wb.Props = { Title: 'Lista de precios en dólares', Author: 'HomePoint', CreatedDate: new Date() };
        XLSX.utils.book_append_sheet(wb, ws, 'Lista US$');
        return wb;
    }

    function nombreArchivo() {
        return 'Lista-precios-USD-HomePoint-' + D.fechaArchivo + '.xls';
    }

    function descargar() {
        var texto = $btnXls.lastChild.textContent;
        $btnXls.disabled = true;
        $btnXls.lastChild.textContent = ' Preparando…';
        cargarSheetJS().then(function (XLSX) {
            XLSX.writeFile(armarLibro(XLSX), nombreArchivo(), { bookType: 'biff8' });
        }).catch(function (e) {
            if (window.console) console.error('[lista US$]', e);
            estado('No se pudo generar el Excel. Revisá la conexión e intentá de nuevo.', 'error');
        }).then(function () {
            $btnXls.disabled = false;
            $btnXls.lastChild.textContent = texto;
        });
    }

    /* ------------------------------------------------------------ arranque */

    document.getElementById('fecha').textContent = D.fecha;
    document.title = 'Lista precios USD HomePoint ' + D.fechaArchivo;
    progreso(.1);

    D.cargar().then(function (r) {
        datos = armarDatos(r.filas);
        progreso(1);
        if (!datos.total) {
            mensaje('No hay artículos con stock', 'La hoja no tiene artículos disponibles en este momento.');
            estado('Sin artículos para mostrar', 'aviso');
            return;
        }
        dibujarTabla();
        $buscar.disabled = false;
        $btnImp.disabled = false;
        $btnXls.disabled = false;

        var hora = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
        var sinPrecio = 0;
        datos.categorias.forEach(function (c) { c.articulos.forEach(function (a) { if (!(a.usd > 0)) sinPrecio++; }); });
        var partes = [datos.total.toLocaleString('es-AR') + ' artículos', datos.categorias.length + ' categorías', 'lista leída a las ' + hora];
        if (sinPrecio) partes.push(sinPrecio + ' sin precio en US$');
        if (r.conPanel) estado('Listo · ' + partes.join(' · '));
        else estado('Listo · ' + partes.join(' · ') + ' · Ojo: no se pudieron leer las reglas del panel', 'aviso');

        cargarSheetJS().catch(function () { /* se reintenta al tocar Descargar */ });
    }).catch(function (e) {
        if (window.console) console.error('[lista US$]', e);
        progreso(1);
        mensaje('No se pudo leer la lista de precios', 'Revisá la conexión y volvé a cargar la página.');
        estado('Error al leer la lista de precios', 'error');
    });

    var tBuscar = null;
    $buscar.addEventListener('input', function () { clearTimeout(tBuscar); tBuscar = setTimeout(filtrar, 120); });
    $btnXls.addEventListener('click', descargar);
    $btnImp.addEventListener('click', function () { window.print(); });
})();
