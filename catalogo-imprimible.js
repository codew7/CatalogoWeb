/* ==========================================================================
   catalogo-imprimible.js · Catálogo HomePoint en hojas A4 para imprimir / PDF
   --------------------------------------------------------------------------
   1. Lee la hoja "Lista" (mismo endpoint que catalogo.html) y espera la
      configuración del Panel Catálogos HomePoint (cms/catalogo-cms.js).
   2. Deja sólo los artículos con stock (col K > 0) que el panel no oculta ni
      marca «sin stock», agrupados por categoría (A-Z) y por nombre.
   3. Arma portada, índice y hojas de productos. Las filas se reparten
      midiendo su alto real dentro de cada hoja, así el índice sabe en qué
      página empieza cada categoría.
   4. Carga las fotos y habilita el botón Imprimir / Guardar PDF.

   La lectura de la hoja, el filtro de stock y las reglas del panel están en
   catalogo-datos.js (compartido con lista-dolares.html). Los helpers
   marcados «de catalogoRAW.js» repiten la lógica del catálogo web.
   ========================================================================== */
(function () {
    'use strict';

    var D = window.HPDatos;
    var COL = D.COL;
    var txt = D.txt, sinHTML = D.sinHTML, parsearMonto = D.parsearMonto,
        cmsGet = D.cmsGet, formatearTel = D.formatearTel;

    var CACHE_VERSION = '2.2';          // igual que catalogoRAW.js
    var IMG_RESPALDO = 'no-disponible.png';
    var ESPERA_IMG_MS = 20000;          // tope por foto antes de usar el respaldo

    var CONTACTO = {
        waMunro: '5491121891006',
        waCaseros: '5491124038349',
        dirMunro: 'Vélez Sarsfield 4127, Munro, Buenos Aires',
        dirCaseros: 'Av. San Martín 2724, Caseros, Buenos Aires',
        instagram: 'distribuidora.homepoint',
        web: 'www.home-point.com.ar'
    };

    var $doc = document.getElementById('documento');
    var $estado = document.getElementById('estado');
    var $progreso = document.getElementById('progreso');
    var $btn = document.getElementById('btnImprimir');

    var FECHA = D.fecha;
    var MES = D.hoy.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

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

    function progreso(fraccion) {
        $progreso.style.width = Math.round(Math.max(0, Math.min(1, fraccion)) * 100) + '%';
        $progreso.parentNode.classList.toggle('completo', fraccion >= 1);
    }

    function mensaje(titulo, detalle) {
        $doc.innerHTML = '';
        var m = el('div', 'mensaje');
        m.appendChild(el('strong', null, titulo));
        m.appendChild(el('span', null, detalle));
        $doc.appendChild(m);
    }

    function formatearPrecio(n) {
        return Math.round(n).toLocaleString('es-AR');
    }

    // de catalogoRAW.js · la web sólo acepta URLs que terminan en extensión de imagen
    function esImagenValida(url) {
        return !!url && /\.(jpeg|jpg|gif|png)$/i.test(url);
    }

    function conVersion(url) {
        if (!url || url === IMG_RESPALDO) return url;
        return url + (url.indexOf('?') !== -1 ? '&' : '?') + 'v=' + CACHE_VERSION;
    }

    /* ------------------------------------------------------------ datos */

    function armarCategorias(filas) {
        var conOfertas = !D.ofertasPausadas();
        return D.agrupar(filas, function (f) {
            var urls = txt(f[COL.imagenes]).split(',').map(txt).filter(Boolean);
            var oferta = conOfertas ? parsearMonto(f[COL.oferta]) : 0;
            return {
                codigo: txt(f[COL.codigo]),
                nombre: txt(f[COL.nombre]),
                descripcion: txt(f[COL.descripcion]),
                medidas: txt(f[COL.medidas]),
                mayorista: parsearMonto(f[COL.mayorista]),
                oferta: oferta > 0 ? oferta : 0,
                imagenes: esImagenValida(urls[0]) ? urls : []
            };
        });
    }

    /* ------------------------------------------------------------ bloques */

    function crearHoja(opciones) {
        var hoja = el('section', 'hoja' + (opciones.clase ? ' ' + opciones.clase : ''));
        if (opciones.cabecera !== false) {
            var cab = el('header', 'hoja-cabecera');
            var logo = el('img');
            logo.src = 'logo.png';
            logo.alt = 'HomePoint';
            cab.appendChild(logo);
            hoja._titulo = el('div', 'hoja-cabecera-titulo');
            cab.appendChild(hoja._titulo);
            hoja.appendChild(cab);
        }
        hoja._cuerpo = el('div', 'hoja-cuerpo');
        hoja.appendChild(hoja._cuerpo);
        if (opciones.pie !== false) {
            var pie = el('footer', 'hoja-pie');
            var izq = el('span');
            izq.appendChild(el('b', null, 'HomePoint'));
            izq.appendChild(document.createTextNode(' · Distribuidora Mayorista · ' + CONTACTO.web));
            pie.appendChild(izq);
            pie.appendChild(el('span', null, 'Precios vigentes al ' + FECHA));
            hoja._num = el('span', 'num');
            pie.appendChild(hoja._num);
            hoja.appendChild(pie);
        }
        return hoja;
    }

    function titularHoja(hoja, seccion, detalle) {
        if (!hoja._titulo) return;
        hoja._titulo.textContent = '';
        hoja._titulo.appendChild(document.createTextNode(seccion + (detalle ? ' · ' : '')));
        if (detalle) hoja._titulo.appendChild(el('b', null, detalle));
    }

    function desborda(hoja) {
        var c = hoja._cuerpo;
        return c.scrollHeight > c.clientHeight + 1;
    }

    function crearCabeceraCategoria(cat, sigue) {
        var b = el('div', 'cat' + (sigue ? ' cat--sigue' : ''));
        if (!sigue) b.id = cat.id;
        b.appendChild(el('h2', null, sigue ? cat.nombre + ' (continuación)' : cat.nombre));
        var n = cat.articulos.length;
        b.appendChild(el('span', null, n + (n === 1 ? ' artículo' : ' artículos')));
        return b;
    }

    var textoOferta = {
        etiqueta: function () { return sinHTML(cmsGet('textos.ofertaEtiqueta', 'Oferta')) || 'Oferta'; },
        condicion: function () { return sinHTML(cmsGet('textos.ofertaCondicion', 'Efectivo · retiro en local')) || 'Efectivo · retiro en local'; }
    };

    var fotos = []; // { img, urls, caja }

    function crearArticulo(art) {
        var fila = el('article', 'art');

        var caja = el('div', 'art-foto');
        var img = el('img');
        img.alt = art.nombre;
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        caja.appendChild(img);
        fila.appendChild(caja);
        fotos.push({ img: img, urls: art.imagenes, caja: caja });

        var datos = el('div', 'art-datos');
        if (art.codigo) datos.appendChild(el('span', 'art-codigo', art.codigo));
        datos.appendChild(el('h3', 'art-nombre', art.nombre));
        if (art.descripcion) datos.appendChild(el('p', 'art-desc', art.descripcion));
        if (art.medidas) {
            var med = el('p', 'art-medidas');
            med.appendChild(el('b', null, 'Medidas (cm): '));
            med.appendChild(document.createTextNode(art.medidas));
            datos.appendChild(med);
        }
        fila.appendChild(datos);

        var precio = el('div', 'art-precio');
        precio.appendChild(el('span', 'art-precio-etq', 'Mayorista'));
        var valor = el('span', 'art-precio-valor');
        if (art.mayorista > 0) {
            valor.appendChild(el('small', null, '$'));
            valor.appendChild(document.createTextNode(formatearPrecio(art.mayorista)));
        } else {
            valor.classList.add('consultar');
            valor.textContent = 'Consultar';
        }
        precio.appendChild(valor);
        if (art.oferta) {
            var of = el('div', 'art-oferta');
            of.appendChild(el('b', null, textoOferta.etiqueta()));
            of.appendChild(el('strong', null, '$ ' + formatearPrecio(art.oferta)));
            of.appendChild(el('span', null, textoOferta.condicion()));
            precio.appendChild(of);
        }
        fila.appendChild(precio);
        return fila;
    }

    /* ------------------------------------------------------------ hojas */

    function armarPortada(resumen) {
        var hoja = crearHoja({ clase: 'hoja--portada', cabecera: false, pie: false });
        var p = el('div', 'portada');
        p.appendChild(el('div', 'portada-franja'));

        var cuerpo = el('div', 'portada-cuerpo');
        var logo = el('img', 'portada-logo');
        logo.src = 'logo.png';
        logo.alt = 'HomePoint';
        cuerpo.appendChild(logo);
        cuerpo.appendChild(el('p', 'portada-eyebrow', 'Distribuidora Mayorista'));
        cuerpo.appendChild(el('h1', 'portada-titulo', 'Catálogo de productos'));
        cuerpo.appendChild(el('p', 'portada-sub', 'Lista de precios mayoristas · ' + MES));

        var vig = el('div', 'portada-vigencia');
        vig.appendChild(document.createTextNode('Precios vigentes al '));
        vig.appendChild(el('b', null, FECHA));
        cuerpo.appendChild(vig);

        var datos = el('div', 'portada-datos');
        [[resumen.total, resumen.total === 1 ? 'artículo disponible' : 'artículos disponibles'],
         [resumen.categorias.length, resumen.categorias.length === 1 ? 'categoría' : 'categorías']].forEach(function (d) {
            var b = el('div', 'portada-dato');
            b.appendChild(el('strong', null, d[0].toLocaleString('es-AR')));
            b.appendChild(el('span', null, d[1]));
            datos.appendChild(b);
        });
        cuerpo.appendChild(datos);
        p.appendChild(cuerpo);

        var waMunro = String(cmsGet('contacto.whatsapp.munro', CONTACTO.waMunro)).replace(/\D+/g, '') || CONTACTO.waMunro;
        var waCaseros = String(cmsGet('contacto.whatsapp.caseros', CONTACTO.waCaseros)).replace(/\D+/g, '') || CONTACTO.waCaseros;
        var dirMunro = sinHTML(cmsGet('textos.direccionMunro', CONTACTO.dirMunro)) || CONTACTO.dirMunro;
        var dirCaseros = sinHTML(cmsGet('textos.direccionCaseros', CONTACTO.dirCaseros)) || CONTACTO.dirCaseros;
        var insta = String(cmsGet('contacto.instagram', CONTACTO.instagram)).replace(/\/+$/, '').split('/').pop().replace(/^@/, '') || CONTACTO.instagram;

        var contacto = el('div', 'portada-contacto');
        [
            ['Sucursal Munro', dirMunro, 'WhatsApp ' + formatearTel(waMunro)],
            ['Sucursal Caseros', dirCaseros, 'WhatsApp ' + formatearTel(waCaseros)],
            ['Pedidos online', CONTACTO.web, 'Instagram @' + insta]
        ].forEach(function (c) {
            var col = el('div');
            col.appendChild(el('h3', null, c[0]));
            var l1 = el('p'); l1.appendChild(el('b', null, c[1])); col.appendChild(l1);
            col.appendChild(el('p', null, c[2]));
            contacto.appendChild(col);
        });
        contacto.appendChild(el('p', 'portada-legal',
            'Precios mayoristas en pesos argentinos. Sujetos a modificación sin previo aviso. ' +
            'El stock se confirma al momento de tomar el pedido. Imágenes ilustrativas.' +
            (resumen.hayOfertas ? ' Las ofertas valen pagando en efectivo y retirando en el local.' : '')));
        p.appendChild(contacto);

        hoja._cuerpo.appendChild(p);
        return hoja;
    }

    // Reparte categorías y artículos en hojas, midiendo cada bloque ya en su hoja.
    function armarProductos(categorias) {
        var hojas = [];
        var hoja = null;

        function nueva() {
            hoja = crearHoja({});
            hoja._cats = [];
            $doc.appendChild(hoja);
            hojas.push(hoja);
            return hoja;
        }

        // Agrega bloques juntos; si no entran, pasan a una hoja nueva.
        // Si tampoco entran en una hoja vacía (fila gigante), quedan igual.
        function agregar(bloques, alPasar) {
            bloques.forEach(function (b) { hoja._cuerpo.appendChild(b); });
            if (!desborda(hoja) || hoja._cuerpo.children.length === bloques.length) return;
            bloques.forEach(function (b) { b.remove(); });
            nueva();
            var previos = alPasar ? alPasar() : [];
            previos.concat(bloques).forEach(function (b) { hoja._cuerpo.appendChild(b); });
        }

        nueva();
        categorias.forEach(function (cat) {
            cat.articulos.forEach(function (art, i) {
                var fila = crearArticulo(art);
                if (i === 0) {
                    // El título nunca queda solo al pie: viaja con su primer artículo
                    agregar([crearCabeceraCategoria(cat, false), fila]);
                    cat.hoja = hoja;
                } else {
                    agregar([fila], function () { return [crearCabeceraCategoria(cat, true)]; });
                }
                if (hoja._cats.indexOf(cat.nombre) === -1) hoja._cats.push(cat.nombre);
            });
        });

        hojas.forEach(function (h) { titularHoja(h, 'Catálogo mayorista', h._cats.join(' · ')); });
        return hojas;
    }

    function armarIndice(resumen, antesDe) {
        var hojas = [];
        var hoja = null;

        function nueva(primera) {
            hoja = crearHoja({ clase: 'hoja--indice' });
            titularHoja(hoja, 'Índice', primera ? '' : 'continuación');
            $doc.insertBefore(hoja, antesDe);
            hojas.push(hoja);
        }

        nueva(true);
        hoja._cuerpo.appendChild(el('h2', 'indice-titulo', 'Contenido'));
        hoja._cuerpo.appendChild(el('p', 'indice-sub',
            resumen.categorias.length + ' categorías · ' + resumen.total.toLocaleString('es-AR') +
            ' artículos con stock al ' + FECHA));

        resumen.categorias.forEach(function (cat) {
            var a = el('a', 'indice-fila');
            a.href = '#' + cat.id;
            a.appendChild(el('span', 'nombre', cat.nombre));
            a.appendChild(el('span', 'cant', '(' + cat.articulos.length + ')'));
            a.appendChild(el('span', 'puntos'));
            cat._pag = el('span', 'pag', '00');
            a.appendChild(cat._pag);
            hoja._cuerpo.appendChild(a);
            if (desborda(hoja) && hoja._cuerpo.children.length > 1) {
                a.remove();
                nueva(false);
                hoja._cuerpo.appendChild(a);
            }
        });
        return hojas;
    }

    function numerar(resumen) {
        var todas = Array.prototype.slice.call($doc.querySelectorAll('.hoja'));
        var total = todas.length;
        todas.forEach(function (h, i) {
            if (h._num) h._num.textContent = 'Pág. ' + (i + 1) + ' de ' + total;
        });
        resumen.categorias.forEach(function (cat) {
            if (cat._pag) cat._pag.textContent = String(todas.indexOf(cat.hoja) + 1);
        });
        return total;
    }

    /* ------------------------------------------------------------ fotos */

    function cargarFotos(alTerminar) {
        var hechas = 0, sinFoto = 0, total = fotos.length;
        if (!total) { alTerminar(0); return; }

        function lista(f, ok) {
            if (f.listo) return;
            f.listo = true;
            clearTimeout(f.timer);
            if (!ok) sinFoto++;
            hechas++;
            progreso(hechas / total);
            estado('Cargando fotos ' + hechas + ' de ' + total + '…');
            if (hechas === total) alTerminar(sinFoto);
        }

        function respaldo(f) {
            f.caja.classList.add('sin-foto');
            f.img.onerror = function () { lista(f, false); };
            f.img.onload = function () { lista(f, false); };
            f.img.src = IMG_RESPALDO;
        }

        fotos.forEach(function (f) {
            if (!f.urls.length) { respaldo(f); return; }
            var paso = 0; // igual que la web: 1.ª URL, si falla la 4.ª, después el respaldo
            f.img.onload = function () { lista(f, true); };
            f.img.onerror = function () {
                if (paso === 0 && f.urls[3]) { paso = 1; f.img.src = conVersion(f.urls[3]); }
                else respaldo(f);
            };
            f.timer = setTimeout(function () { if (!f.listo) respaldo(f); }, ESPERA_IMG_MS);
            f.img.src = conVersion(f.urls[0]);
        });
    }

    /* ------------------------------------------------------------ arranque */

    function iniciar() {
        progreso(.05);
        D.cargar().then(function (r) {
            var conPanel = r.conPanel;
            var resumen = armarCategorias(r.filas);
            resumen.hayOfertas = resumen.categorias.some(function (c) { return c.articulos.some(function (a) { return a.oferta; }); });

            if (!resumen.total) {
                mensaje('No hay artículos con stock', 'La hoja no tiene artículos disponibles en este momento.');
                estado('Sin artículos para mostrar', 'aviso');
                progreso(1);
                return;
            }

            estado('Armando las hojas…');
            var fuentes = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
            return fuentes.then(function () {
                $doc.innerHTML = '';
                $doc.appendChild(armarPortada(resumen));
                var productos = armarProductos(resumen.categorias);
                armarIndice(resumen, productos[0]);
                var paginas = numerar(resumen);
                document.title = 'Catalogo HomePoint ' + D.fechaArchivo;
                progreso(.1);

                var hora = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
                cargarFotos(function (sinFoto) {
                    progreso(1);
                    $btn.disabled = false;
                    var partes = [
                        resumen.total.toLocaleString('es-AR') + ' artículos',
                        resumen.categorias.length + ' categorías',
                        paginas + ' páginas',
                        'lista leída a las ' + hora
                    ];
                    if (sinFoto) partes.push(sinFoto + ' sin foto');
                    if (!conPanel) {
                        estado('Listo · ' + partes.join(' · ') + ' · Ojo: no se pudieron leer las reglas del panel', 'aviso');
                    } else {
                        estado('Listo · ' + partes.join(' · '));
                    }
                });
            });
        }).catch(function (e) {
            if (window.console) console.error('[catálogo imprimible]', e);
            mensaje('No se pudo leer la lista de precios', 'Revisá la conexión y volvé a cargar la página.');
            estado('Error al leer la lista de precios', 'error');
            progreso(1);
        });
    }

    $btn.addEventListener('click', function () { window.print(); });

    iniciar();
})();
