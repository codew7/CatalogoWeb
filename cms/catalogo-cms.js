/* ==========================================================================
   catalogo-cms.js · runtime de Panel Catálogos HomePoint (homepoint/panel-catalogos-homepoint)
   --------------------------------------------------------------------------
   Lee la configuración publicada en Firebase RTDB
       catalogoCMS/publicado/{mayorista|interior}
   y la aplica sobre la página: barra de anuncios, pop-ups, banners, textos,
   contacto, condiciones comerciales, pausa de pedidos, color de acento,
   decoración de temporada, insignias en productos, pausa de ofertas
   (columna J; la vitrina y los precios los dibuja catalogo.js) y reglas de
   artículos (ocultar o mostrar sin stock, por catálogo).

   Regla de oro: si no hay configuración, o algo falla (sin red, JSON
   inválido, error de código), la página se comporta exactamente igual que
   antes. Todo lo que este archivo hace es opcional y está envuelto en
   try/catch. Nunca toca el registro de pedidos ni de clientes.

   Carga: <script src="cms/catalogo-cms.js" defer> ANTES de catalogo.js.
   Al ejecutarse sólo arma window.HPCMS con la copia en caché; la conexión
   a Firebase se abre en DOMContentLoaded, cuando catalogo.js ya hizo
   firebase.initializeApp().

   Modo vista previa (?cmsPreview=1): no lee la base. Recibe el borrador por
   postMessage desde el panel y bloquea el envío de pedidos.

   Modo solo datos (<html data-cms-modo="datos">): lo usa catalogo-imprimible.html.
   Lee la configuración y expone HPCMS (reglas de artículos, pausa de ofertas,
   contacto, textos), pero no monta nada en la página: ni pop-ups, ni anuncios,
   ni decoración, ni banners. Sólo aplica el color de acento.

   Los dibujos de las temporadas (Navidad, Día de la Madre…) están aparte, en
   cms/temporadas.json, y sólo se bajan cuando hay una activa.
   ========================================================================== */
(function () {
    'use strict';

    var html = document.documentElement;
    var CATALOGO = html.getAttribute('data-cms-catalogo') || 'mayorista';
    var PREVIEW = /[?&]cmsPreview=1(&|$)/.test(location.search);
    var SOLO_DATOS = html.getAttribute('data-cms-modo') === 'datos';
    var CLAVE_CACHE = 'hpcms:' + CATALOGO;
    var RUTA_DB = 'catalogoCMS/publicado/' + CATALOGO;
    // Carpeta de este script (para bajar temporadas.json desde el mismo lugar)
    var BASE_CMS = ((document.currentScript && document.currentScript.src) || 'cms/').replace(/[^/]*$/, '');
    var ORIGENES_PANEL = [
        /^https:\/\/(www\.)?homepoint-admin\.dev\.ar$/,
        /^https:\/\/(www\.)?home-point-admin\.dev\.ar$/,
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/
    ];

    var cfg = null;              // configuración vigente (objeto plano)
    var offsetServidor = 0;      // ms: diferencia reloj local vs. servidor
    var listo = false;           // DOM listo para aplicar
    var originales = new WeakMap(); // nodo -> { html, href, ... } antes del primer override
    var oyentes = [];
    var cargadoDeRed = false;    // ya llegó (o falló) la primera lectura de Firebase

    /* ---------------------------------------------------------------- util */

    function ahora() { return Date.now() + offsetServidor; }

    function leerRuta(obj, ruta) {
        if (!obj || !ruta) return undefined;
        var partes = String(ruta).split('.');
        var v = obj;
        for (var i = 0; i < partes.length; i++) {
            if (v == null || typeof v !== 'object') return undefined;
            v = v[partes[i]];
        }
        return v;
    }

    // Devuelve el valor remoto si existe y es del mismo tipo que el default.
    function get(ruta, porDefecto) {
        try {
            var v = leerRuta(cfg, ruta);
            if (v === undefined || v === null || v === '') return porDefecto;
            if (typeof porDefecto === 'number') {
                var n = Number(v);
                return isFinite(n) ? n : porDefecto;
            }
            if (typeof porDefecto === 'boolean') {
                return typeof v === 'boolean' ? v : porDefecto;
            }
            if (typeof porDefecto === 'string') return String(v);
            return v;
        } catch (e) { return porDefecto; }
    }

    function vigente(o) {
        if (!o) return false;
        if (o.activo === false) return false;
        var t = ahora();
        var desde = Number(o.desde) || 0;
        var hasta = Number(o.hasta) || 0;
        if (desde && t < desde) return false;
        if (hasta && t > hasta) return false;
        return true;
    }

    // Ofertas pausadas desde el panel: ofertas.pausadas, opcionalmente dentro de
    // una ventana desde/hasta (al llegar "hasta" se reanudan solas).
    function ofertasPausadas() {
        var o = cfg && cfg.ofertas;
        if (!o || o.pausadas !== true) return false;
        return vigente({ desde: o.desde, hasta: o.hasta });
    }

    function lista(v) {
        if (Array.isArray(v)) return v.filter(Boolean);
        if (v && typeof v === 'object') {
            // RTDB convierte arrays dispersos en objetos
            return Object.keys(v).map(function (k) { return v[k]; }).filter(Boolean);
        }
        return [];
    }

    function soloDigitos(s) { return String(s || '').replace(/\D+/g, ''); }

    function urlWhatsApp(numero) {
        return 'https://api.whatsapp.com/send/?phone=' + soloDigitos(numero);
    }

    // 5491121891006 -> +54 9 11 2189-1006
    function formatearTel(numero) {
        var d = soloDigitos(numero);
        var m = d.match(/^54(9)?(11|\d{3,4})(\d{3,4})(\d{4})$/);
        if (!m) return d ? '+' + d : '';
        return '+54 ' + (m[1] ? '9 ' : '') + m[2] + ' ' + m[3] + '-' + m[4];
    }

    function formatearMoneda(n) {
        n = Number(n) || 0;
        return '$' + Math.round(n).toLocaleString('es-AR');
    }

    function formatear(valor, formato) {
        switch (formato) {
            case 'moneda': return formatearMoneda(valor);
            case 'porcentaje': return (Number(valor) || 0).toLocaleString('es-AR') + '%';
            case 'numero': return (Number(valor) || 0).toLocaleString('es-AR');
            case 'telefono': return formatearTel(valor);
            default: return String(valor);
        }
    }

    function urlSegura(u) {
        u = String(u || '').trim();
        if (/^https:\/\//i.test(u)) return u;
        if (/^(mailto:|tel:)/i.test(u)) return u;
        if (/^#[\w-]*$/.test(u)) return u;
        return '';
    }

    function imagenSegura(u) {
        u = String(u || '').trim();
        if (/^https:\/\//i.test(u)) return u;
        // Rutas relativas del propio sitio (image2.jpg, imagenes/x.webp)
        if (/^[\w\-./]+\.(jpe?g|png|webp|gif|avif|svg)(\?[\w=&.-]*)?$/i.test(u) && u.indexOf('..') === -1) return u;
        return '';
    }

    function claseIcono(s) {
        s = String(s || '').trim();
        return /^(fa[srbld]?|fa-(solid|regular|brands))( fa-[a-z0-9-]+)+$/.test(s) ? s : '';
    }

    // Texto enriquecido mínimo: b, strong, i, em, u, br, span, a (https/wa.me/mailto)
    var ETIQUETAS_OK = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, BR: 1, SPAN: 1, A: 1, SMALL: 1 };
    function sanear(htmlTexto) {
        var tpl = document.createElement('template');
        tpl.innerHTML = String(htmlTexto == null ? '' : htmlTexto);
        (function limpiar(nodo) {
            Array.prototype.slice.call(nodo.childNodes).forEach(function (n) {
                if (n.nodeType === 3) return;
                if (n.nodeType !== 1 || !ETIQUETAS_OK[n.tagName]) {
                    if (n.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE)$/.test(n.tagName)) {
                        // desenvolver: conserva el texto, descarta la etiqueta
                        limpiar(n);
                        while (n.firstChild) nodo.insertBefore(n.firstChild, n);
                    }
                    nodo.removeChild(n);
                    return;
                }
                Array.prototype.slice.call(n.attributes).forEach(function (a) {
                    var nombre = a.name.toLowerCase();
                    if (n.tagName === 'A' && nombre === 'href') {
                        var u = urlSegura(a.value);
                        if (u) { n.setAttribute('href', u); n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener'); }
                        else n.removeAttribute('href');
                    } else if (nombre !== 'class' || !/^(hpcms-[\w-]+|welcome-titulo-acento)$/.test(a.value)) {
                        n.removeAttribute(a.name);
                    }
                });
                limpiar(n);
            });
        })(tpl.content);
        var div = document.createElement('div');
        div.appendChild(tpl.content);
        return div.innerHTML;
    }

    function guardarOriginal(nodo, prop) {
        var o = originales.get(nodo);
        if (!o) { o = {}; originales.set(nodo, o); }
        if (!(prop in o)) {
            o[prop] = prop === 'html' ? nodo.innerHTML
                : prop === 'display' ? nodo.style.display
                : nodo.getAttribute(prop);
        }
        return o[prop];
    }

    // Marca que el nodo quedó modificado por el CMS: sólo esos se restauran,
    // así no se pisan cambios de otros módulos (p. ej. un valor dentro de una FAQ).
    function sobrescrito(nodo, prop) {
        var o = originales.get(nodo);
        if (o) o['$' + prop] = true;
    }

    function restaurar(nodo, prop) {
        var o = originales.get(nodo);
        if (!o || !(prop in o) || !o['$' + prop]) return;
        o['$' + prop] = false;
        if (prop === 'html') nodo.innerHTML = o.html;
        else if (prop === 'display') nodo.style.display = o.display;
        else if (o[prop] == null) nodo.removeAttribute(prop);
        else nodo.setAttribute(prop, o[prop]);
    }

    function esMovil() { return window.matchMedia('(max-width: 768px)').matches; }
    function sinMovimiento() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }

    function ls(clave, valor) {
        try {
            if (valor === undefined) return localStorage.getItem(clave);
            if (valor === null) localStorage.removeItem(clave);
            else localStorage.setItem(clave, valor);
        } catch (e) { return null; }
    }
    function ss(clave, valor) {
        try {
            if (valor === undefined) return sessionStorage.getItem(clave);
            sessionStorage.setItem(clave, valor);
        } catch (e) { return null; }
    }

    function el(tag, clase, contenido) {
        var n = document.createElement(tag);
        if (clase) n.className = clase;
        if (contenido != null) n.innerHTML = contenido;
        return n;
    }

    function texto(s) {
        var d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        return d.innerHTML;
    }

    /* ------------------------------------------------- caché / arranque */

    if (!PREVIEW) {
        try {
            var cache = ls(CLAVE_CACHE);
            if (cache) cfg = JSON.parse(cache);
        } catch (e) { cfg = null; }
    }

    /* ======================================================= MÓDULOS */

    // 1 · Valores dinámicos dentro de textos fijos: <span data-cms-valor="condiciones.minimo.monto" data-formato="moneda">$50.000</span>
    function aplicarValores() {
        document.querySelectorAll('[data-cms-valor]').forEach(function (n) {
            guardarOriginal(n, 'html');
            var v = leerRuta(cfg, n.getAttribute('data-cms-valor'));
            if (v === undefined || v === null || v === '') { restaurar(n, 'html'); return; }
            n.textContent = formatear(v, n.getAttribute('data-formato'));
            sobrescrito(n, 'html');
        });
    }

    // 2 · Textos: <x data-cms="brandTag"> ← cfg.textos.brandTag (texto enriquecido saneado)
    function aplicarTextos() {
        var t = (cfg && cfg.textos) || {};
        document.querySelectorAll('[data-cms]').forEach(function (n) {
            var clave = n.getAttribute('data-cms');
            guardarOriginal(n, 'html');
            var v = t[clave];
            if (typeof v !== 'string' || !v.trim()) { restaurar(n, 'html'); return; }
            var limpio = sanear(v);
            if (n.innerHTML !== limpio) n.innerHTML = limpio;
            sobrescrito(n, 'html');
        });
        document.querySelectorAll('[data-cms-icono]').forEach(function (n) {
            guardarOriginal(n, 'class');
            var c = claseIcono(t[n.getAttribute('data-cms-icono')]);
            if (!c) { restaurar(n, 'class'); return; }
            n.setAttribute('class', c);
            sobrescrito(n, 'class');
        });
        // Bloques que se pueden ocultar: <x data-cms-ocultable="infoBand2">
        var ocultos = (cfg && cfg.ocultar) || {};
        document.querySelectorAll('[data-cms-ocultable]').forEach(function (n) {
            guardarOriginal(n, 'display');
            if (ocultos[n.getAttribute('data-cms-ocultable')] === true) { n.style.display = 'none'; sobrescrito(n, 'display'); }
            else restaurar(n, 'display');
        });
    }

    // 3 · Contacto: WhatsApp, email, redes
    function aplicarContacto() {
        var c = (cfg && cfg.contacto) || {};
        var wa = c.whatsapp || {};
        document.querySelectorAll('[data-cms-wa]').forEach(function (n) {
            var num = soloDigitos(wa[n.getAttribute('data-cms-wa')]);
            guardarOriginal(n, 'href');
            if (!num) { restaurar(n, 'href'); return; }
            n.setAttribute('href', urlWhatsApp(num));
            sobrescrito(n, 'href');
        });
        document.querySelectorAll('[data-cms-wa-texto]').forEach(function (n) {
            var clave = n.getAttribute('data-cms-wa-texto');
            var num = soloDigitos(wa[clave]);
            guardarOriginal(n, 'html');
            if (!num) { restaurar(n, 'html'); return; }
            var sufijo = n.getAttribute('data-sufijo') || '';
            n.textContent = formatearTel(num) + sufijo;
            sobrescrito(n, 'html');
        });
        document.querySelectorAll('[data-cms-link]').forEach(function (n) {
            var clave = n.getAttribute('data-cms-link');
            var v = String(c[clave] || '').trim();
            guardarOriginal(n, 'href');
            if (!v) { restaurar(n, 'href'); return; }
            var href = clave === 'email' ? 'mailto:' + v : urlSegura(v);
            if (href) { n.setAttribute('href', href); sobrescrito(n, 'href'); }
        });
        document.querySelectorAll('[data-cms-link-texto]').forEach(function (n) {
            var v = String(c[n.getAttribute('data-cms-link-texto')] || '').trim();
            guardarOriginal(n, 'html');
            if (!v) { restaurar(n, 'html'); return; }
            n.textContent = v;
            sobrescrito(n, 'html');
        });
    }

    // 4 · Color de acento (y variantes para modo oscuro)
    function hexARgb(hex) {
        var m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
        if (!m) return null;
        var n = parseInt(m[1], 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function mezclar(rgb, con, t) {
        return rgb.map(function (c, i) { return Math.round(c + (con[i] - c) * t); });
    }
    function rgbAHex(rgb) {
        return '#' + rgb.map(function (c) { return ('0' + c.toString(16)).slice(-2); }).join('');
    }
    function aplicarApariencia() {
        var estilo = document.getElementById('hpcms-tema');
        var rgb = hexARgb(leerRuta(cfg, 'apariencia.acento'));
        if (!rgb) {
            if (estilo) estilo.remove();
            var m = document.querySelector('meta[name="theme-color"]');
            if (m) restaurar(m, 'content');
            return;
        }
        if (!estilo) {
            estilo = document.createElement('style');
            estilo.id = 'hpcms-tema';
            document.head.appendChild(estilo);
        }
        var negro = [0, 0, 0], blanco = [255, 255, 255], fondoOscuro = [23, 24, 27];
        var claro = mezclar(rgb, blanco, 0.28);
        estilo.textContent =
            ':root{--verde-600:' + rgbAHex(rgb) +
            ';--verde-700:' + rgbAHex(mezclar(rgb, negro, 0.14)) +
            ';--verde-800:' + rgbAHex(mezclar(rgb, negro, 0.28)) +
            ';--verde-100:' + rgbAHex(mezclar(rgb, blanco, 0.80)) +
            ';--verde-050:' + rgbAHex(mezclar(rgb, blanco, 0.92)) +
            ';--acento-rgb:' + rgb.join(',') +
            ';--hpcms-acento:' + rgbAHex(rgb) + ';}' +
            ':root[data-theme="dark"]{--verde-600:' + rgbAHex(rgb) +
            ';--verde-800:' + rgbAHex(claro) +
            ';--verde-700:' + rgbAHex(mezclar(rgb, blanco, 0.4)) +
            ';--verde-100:' + rgbAHex(mezclar(rgb, fondoOscuro, 0.78)) +
            ';--verde-050:' + rgbAHex(mezclar(rgb, fondoOscuro, 0.88)) +
            ';--acento-rgb:' + claro.join(',') + ';}';
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) { guardarOriginal(meta, 'content'); meta.setAttribute('content', rgbAHex(rgb)); sobrescrito(meta, 'content'); }
    }

    // 5 · Barra de anuncios
    var anuncioTimer = null;
    function aplicarAnuncios() {
        var a = (cfg && cfg.anuncios) || {};
        var items = lista(a.items).filter(vigente);
        var barra = document.getElementById('hpcms-anuncios');
        var cerradaFirma = ss('hpcms:anuncio-cerrado:' + CATALOGO);
        var firma = items.map(function (i) { return i.id + ':' + (i.rev || 0); }).join('|');
        if (!items.length || (a.cerrable && cerradaFirma === firma)) {
            if (barra) barra.remove();
            clearInterval(anuncioTimer);
            return;
        }
        if (!barra) {
            barra = el('div', 'hpcms-anuncios');
            barra.id = 'hpcms-anuncios';
            barra.setAttribute('role', 'region');
            barra.setAttribute('aria-label', 'Anuncios');
            var header = document.querySelector('.site-header');
            if (header && header.parentNode) header.parentNode.insertBefore(barra, header);
            else document.body.insertBefore(barra, document.body.firstChild);
        }
        var estilo = /^(acento|oscuro|alerta|festivo|suave)$/.test(a.estilo) ? a.estilo : 'oscuro';
        barra.className = 'hpcms-anuncios hpcms-anuncios--' + estilo + (a.modo === 'marquee' ? ' hpcms-anuncios--marquee' : '');

        function piezaHTML(i) {
            var ic = claseIcono(i.icono);
            var s = (ic ? '<i class="' + ic + '" aria-hidden="true"></i>' : '') +
                '<span class="hpcms-anuncio-texto">' + sanear(i.texto) + '</span>';
            if (i.cuentaRegresiva) s += ' <span class="hpcms-cuenta" data-hasta="' + Number(i.cuentaRegresiva) + '"></span>';
            var u = urlSegura(i.enlace);
            if (u) s += ' <a class="hpcms-anuncio-cta" href="' + u + '"' + (u.charAt(0) === '#' ? '' : ' target="_blank" rel="noopener"') + '>' + texto(i.enlaceTexto || 'Ver más') + ' <i class="fas fa-arrow-right" aria-hidden="true"></i></a>';
            return s;
        }

        var cuerpo;
        if (a.modo === 'marquee') {
            var tira = items.map(piezaHTML).join('<span class="hpcms-sep" aria-hidden="true">•</span>');
            cuerpo = '<div class="hpcms-marquee"><div class="hpcms-marquee-pista"><span>' + tira +
                '</span><span aria-hidden="true">' + tira + '</span></div></div>';
        } else {
            cuerpo = '<div class="hpcms-anuncio-rotador">' + items.map(function (i, idx) {
                return '<div class="hpcms-anuncio' + (idx === 0 ? ' is-activo' : '') + '">' + piezaHTML(i) + '</div>';
            }).join('') + '</div>';
        }
        if (a.cerrable) cuerpo += '<button type="button" class="hpcms-anuncios-cerrar" aria-label="Cerrar anuncio"><i class="fas fa-times" aria-hidden="true"></i></button>';
        // La firma incluye el contenido: cualquier cambio de texto redibuja la barra
        var firmaContenido = cuerpo + (a.intervalo || '') + (a.velocidad || '');
        if (barra.getAttribute('data-firma') !== firmaContenido) {
            barra.innerHTML = cuerpo;
            barra.setAttribute('data-firma', firmaContenido);
            var cerrar = barra.querySelector('.hpcms-anuncios-cerrar');
            if (cerrar) cerrar.addEventListener('click', function () {
                ss('hpcms:anuncio-cerrado:' + CATALOGO, firma);
                barra.classList.add('is-saliendo');
                setTimeout(function () { barra.remove(); }, 220);
            });
            clearInterval(anuncioTimer);
            var piezas = barra.querySelectorAll('.hpcms-anuncio');
            if (piezas.length > 1) {
                var idx = 0;
                var seg = Math.max(3, Number(a.intervalo) || 5);
                anuncioTimer = setInterval(function () {
                    if (document.hidden) return;
                    piezas[idx].classList.remove('is-activo');
                    idx = (idx + 1) % piezas.length;
                    piezas[idx].classList.add('is-activo');
                }, seg * 1000);
            }
            if (a.modo === 'marquee') {
                var pista = barra.querySelector('.hpcms-marquee-pista');
                var vel = Math.max(20, Math.min(200, Number(a.velocidad) || 60)); // px/s
                requestAnimationFrame(function () {
                    var ancho = pista.scrollWidth / 2;
                    pista.style.animationDuration = Math.max(8, ancho / vel) + 's';
                });
            }
        }
        actualizarCuentas();
    }

    function actualizarCuentas() {
        document.querySelectorAll('.hpcms-cuenta[data-hasta]').forEach(function (n) {
            var resta = Number(n.getAttribute('data-hasta')) - ahora();
            if (resta <= 0) { n.textContent = '¡Ya empezó!'; return; }
            var s = Math.floor(resta / 1000);
            var d = Math.floor(s / 86400); s -= d * 86400;
            var h = Math.floor(s / 3600); s -= h * 3600;
            var m = Math.floor(s / 60); s -= m * 60;
            var dos = function (x) { return (x < 10 ? '0' : '') + x; };
            n.textContent = (d ? d + 'd ' : '') + dos(h) + ':' + dos(m) + ':' + dos(s);
        });
    }

    // 6 · Banners (carrusel principal y del pie)
    var bannerTimers = {};
    function aplicarBanners() {
        aplicarCarrusel('principal', 'carousel-images');
        aplicarCarrusel('pie', 'carousel-pie-images');
    }
    function aplicarCarrusel(clave, idPista) {
        var conf = leerRuta(cfg, 'banners.' + clave) || {};
        var pista = document.getElementById(idPista);
        if (!pista) return;
        var contenedor = pista.parentNode;
        var original = originales.get(contenedor);
        if (!original) {
            original = { pista: pista };
            originales.set(contenedor, original);
        }
        var items = conf.usar ? lista(conf.items).filter(vigente).filter(function (b) { return imagenSegura(b.desktop) || imagenSegura(b.mobile); }) : [];
        var firma = JSON.stringify(items) + (conf.intervalo || '');
        var actual = document.getElementById(idPista);

        if (!items.length) {
            // Volver al carrusel original del HTML (con su propio intervalo, que sigue vivo)
            if (actual !== original.pista) { contenedor.replaceChild(original.pista, actual); }
            contenedor.classList.remove('hpcms-carrusel');
            clearInterval(bannerTimers[clave]);
            return;
        }
        if (actual.getAttribute('data-hpcms-firma') === firma) return;

        var nueva = el('div', actual.className);
        nueva.id = idPista;
        nueva.setAttribute('data-hpcms-firma', firma);
        nueva.style.transform = 'translateX(0%)';
        items.forEach(function (b, i) {
            var desk = imagenSegura(b.desktop) || imagenSegura(b.mobile);
            var mob = imagenSegura(b.mobile) || desk;
            var img = '<picture><source srcset="' + texto(mob) + '" media="(max-width: 600px)">' +
                '<img src="' + texto(desk) + '" alt="' + texto(b.alt || 'Promoción') + '"' + (i ? ' loading="lazy"' : '') + ' decoding="async"></picture>';
            var u = urlSegura(b.enlace);
            var slide = el('div', 'carousel-slide');
            slide.innerHTML = u ? '<a href="' + u + '"' + (u.charAt(0) === '#' ? '' : ' target="_blank" rel="noopener"') + ' class="hpcms-banner-link">' + img + '</a>' : img;
            nueva.appendChild(slide);
        });
        contenedor.replaceChild(nueva, actual);
        contenedor.classList.add('hpcms-carrusel');

        clearInterval(bannerTimers[clave]);
        var puntos = contenedor.querySelector('.hpcms-puntos');
        if (puntos) puntos.remove();
        if (items.length > 1) {
            var idx = 0;
            puntos = el('div', 'hpcms-puntos');
            items.forEach(function (_, i) {
                var p = el('button', 'hpcms-punto' + (i ? '' : ' is-activo'));
                p.type = 'button';
                p.setAttribute('aria-label', 'Ver banner ' + (i + 1));
                p.addEventListener('click', function () { ir(i); reiniciar(); });
                puntos.appendChild(p);
            });
            contenedor.appendChild(puntos);
            var ir = function (i) {
                idx = i;
                nueva.style.transform = 'translateX(' + (-idx * 100) + '%)';
                puntos.querySelectorAll('.hpcms-punto').forEach(function (p, j) { p.classList.toggle('is-activo', j === idx); });
            };
            var seg = Math.max(3, Number(conf.intervalo) || 5);
            var reiniciar = function () {
                clearInterval(bannerTimers[clave]);
                bannerTimers[clave] = setInterval(function () { if (!document.hidden) ir((idx + 1) % items.length); }, seg * 1000);
            };
            reiniciar();
        }
    }

    // 7 · FAQ: ocultar, reescribir y sumar preguntas
    function aplicarFAQ() {
        var f = (cfg && cfg.faq) || {};
        var ocultar = f.ocultar || {};
        var cambios = f.cambios || {};
        document.querySelectorAll('[data-cms-faq]').forEach(function (item) {
            var clave = item.getAttribute('data-cms-faq');
            guardarOriginal(item, 'display');
            if (ocultar[clave] === true) { item.style.display = 'none'; sobrescrito(item, 'display'); } else restaurar(item, 'display');
            var c = cambios[clave] || {};
            var preg = item.querySelector('.faq-question > span:first-child, .faq-question-texto > span:first-child');
            var resp = item.querySelector('.faq-answer');
            if (preg) {
                guardarOriginal(preg, 'html');
                if (c.pregunta && String(c.pregunta).trim()) { preg.textContent = c.pregunta; sobrescrito(preg, 'html'); } else restaurar(preg, 'html');
            }
            if (resp && item.getAttribute('data-cms-faq-editable') !== 'no') {
                guardarOriginal(resp, 'html');
                if (c.respuesta && String(c.respuesta).trim()) {
                    var limpia = sanear(c.respuesta);
                    if (resp.getAttribute('data-hpcms-firma') !== limpia) { resp.innerHTML = limpia; resp.setAttribute('data-hpcms-firma', limpia); }
                    sobrescrito(resp, 'html');
                } else { restaurar(resp, 'html'); resp.removeAttribute('data-hpcms-firma'); }
            }
        });

        var seccion = document.querySelector('#welcomeOverlay .faq-section');
        if (!seccion) return;
        seccion.querySelectorAll('.hpcms-faq-extra').forEach(function (n) { n.remove(); });
        lista(f.extra).filter(vigente).forEach(function (q) {
            if (!q.pregunta) return;
            var item = el('div', 'faq-item hpcms-faq-extra');
            item.innerHTML = '<div class="faq-question" onclick="toggleFAQ(this)"><span>' + texto(q.pregunta) +
                '</span><div class="faq-icon"><i class="fas fa-chevron-down"></i></div></div>' +
                '<div class="faq-answer">' + sanear(q.respuesta) + '</div>';
            if (q.posicion === 'inicio') seccion.insertBefore(item, seccion.firstChild);
            else seccion.appendChild(item);
        });

        // Preguntas con lugar fijo (data-cms-faq-posicion="4" | "ultima"): se
        // reubican al final, cuando ya están las sumadas y las ocultas. Las
        // numéricas cuentan solo las visibles y van antes que la "ultima".
        seccion.querySelectorAll('[data-cms-faq-posicion]:not([data-cms-faq-posicion="ultima"])').forEach(function (item) {
            var otras = Array.prototype.filter.call(seccion.children, function (n) {
                return n !== item && n.style.display !== 'none';
            });
            var lugar = parseInt(item.getAttribute('data-cms-faq-posicion'), 10);
            if (lugar > 0) seccion.insertBefore(item, otras[lugar - 1] || null);
        });
        var ultima = seccion.querySelector('[data-cms-faq-posicion="ultima"]');
        if (ultima) seccion.appendChild(ultima);
    }

    // 8 · Estado del sitio: abierto · aviso (informativo) · pausado (bloquea pedidos)
    function estadoVigente() {
        var e = (cfg && cfg.estado) || {};
        if (!e.modo || e.modo === 'abierto') return null;
        if (!vigente({ desde: e.desde, hasta: e.hasta })) return null;
        return e;
    }
    function pedidosPausados() {
        var e = estadoVigente();
        return !!(e && e.modo === 'pausado');
    }
    function aplicarEstado() {
        var e = estadoVigente();
        var cinta = document.getElementById('hpcms-pausa');
        if (e && e.modo === 'pausado') {
            if (!cinta) {
                cinta = el('div', 'hpcms-pausa');
                cinta.id = 'hpcms-pausa';
                cinta.setAttribute('role', 'status');
                var header = document.querySelector('.site-header');
                if (header && header.parentNode) header.parentNode.insertBefore(cinta, header.nextSibling);
                else document.body.insertBefore(cinta, document.body.firstChild);
            }
            cinta.innerHTML = '<i class="fas fa-pause-circle" aria-hidden="true"></i><span><strong>' +
                texto(e.titulo || 'Pedidos en pausa') + '</strong> ' + sanear(e.mensaje || 'Por el momento no estamos tomando pedidos web. Podés seguir viendo el catálogo.') + '</span>';
        } else if (cinta) {
            cinta.remove();
        }

        if (e && e.modo === 'aviso') {
            var firma = 'hpcms:aviso:' + CATALOGO + ':' + (e.rev || 0);
            if (!ss(firma) && !document.getElementById('hpcms-aviso')) {
                mostrarDialogo({
                    id: 'hpcms-aviso',
                    formato: 'modal',
                    icono: 'fas fa-circle-info',
                    titulo: e.titulo || 'Aviso',
                    cuerpo: e.mensaje || '',
                    ctaTexto: 'Entendido',
                    ctaTipo: 'cerrar'
                }, function () { ss(firma, '1'); });
            }
        } else {
            var aviso = document.getElementById('hpcms-aviso');
            if (aviso) cerrarDialogo(aviso);
        }
    }

    function avisoBloqueo(titulo, mensaje) {
        var previo = document.getElementById('hpcms-bloqueo');
        if (previo) previo.remove();
        mostrarDialogo({
            id: 'hpcms-bloqueo',
            formato: 'modal',
            icono: 'fas fa-pause-circle',
            titulo: titulo,
            cuerpo: mensaje,
            ctaTexto: 'Entendido',
            ctaTipo: 'cerrar'
        });
    }

    // Envuelve las funciones globales del flujo de pedido para respetar la pausa
    // y la vista previa. No cambia nada del registro: si no hay pausa llama a la
    // función original tal cual.
    function protegerFlujoPedido() {
        ['enviarPedido', 'enviarPedidoFinal', 'continuarCheckout'].forEach(function (nombre) {
            var original = window[nombre];
            if (typeof original !== 'function' || original.__hpcms) return;
            var envuelta = function () {
                if (PREVIEW) {
                    avisoBloqueo('Vista previa', 'En la vista previa del panel el envío de pedidos está deshabilitado.');
                    return;
                }
                if (pedidosPausados()) {
                    var e = estadoVigente() || {};
                    avisoBloqueo(e.titulo || 'Pedidos en pausa', e.mensaje || 'Por el momento no estamos tomando pedidos web.');
                    return;
                }
                return original.apply(this, arguments);
            };
            envuelta.__hpcms = true;
            window[nombre] = envuelta;
        });
        ['agregarAlCarrito'].forEach(function (nombre) {
            var original = window[nombre];
            if (typeof original !== 'function' || original.__hpcms) return;
            var envuelta = function () {
                var r = original.apply(this, arguments);
                try { dispararPopups('carrito'); } catch (e) { /* nada */ }
                return r;
            };
            envuelta.__hpcms = true;
            window[nombre] = envuelta;
        });
        ['toggleCart'].forEach(function (nombre) {
            var original = window[nombre];
            if (typeof original !== 'function' || original.__hpcms) return;
            var envuelta = function () {
                var r = original.apply(this, arguments);
                try { /* global cartExpanded */ if (typeof cartExpanded === 'undefined' || cartExpanded) dispararPopups('abrirCarrito'); } catch (e) { /* nada */ }
                return r;
            };
            envuelta.__hpcms = true;
            window[nombre] = envuelta;
        });
    }

    // 9 · Diálogos (pop-ups): modal, hoja inferior o toast
    var dialogoAbierto = null;
    function mostrarDialogo(p, alCerrar) {
        var formato = /^(modal|sheet|toast)$/.test(p.formato) ? p.formato : 'modal';
        var raiz = el('div', 'hpcms-dlg hpcms-dlg--' + formato + (p.estilo ? ' hpcms-dlg--' + p.estilo : ''));
        raiz.id = p.id;
        raiz.setAttribute('role', formato === 'toast' ? 'status' : 'dialog');
        if (formato !== 'toast') raiz.setAttribute('aria-modal', 'true');
        raiz.setAttribute('aria-labelledby', p.id + '-titulo');

        var img = imagenSegura(p.imagen);
        var ic = claseIcono(p.icono);
        var cta = '';
        if (p.ctaTexto) {
            var href = '';
            if (p.ctaTipo === 'url') href = urlSegura(p.ctaValor);
            else if (p.ctaTipo === 'whatsapp') href = soloDigitos(p.ctaValor) ? urlWhatsApp(p.ctaValor) + (p.ctaMensaje ? '&text=' + encodeURIComponent(p.ctaMensaje) : '') : '';
            cta = href
                ? '<a class="hpcms-dlg-cta" href="' + href + '" target="_blank" rel="noopener">' + (p.ctaTipo === 'whatsapp' ? '<i class="fab fa-whatsapp" aria-hidden="true"></i> ' : '') + texto(p.ctaTexto) + '</a>'
                : '<button type="button" class="hpcms-dlg-cta" data-accion="' + (p.ctaTipo === 'categoria' || p.ctaTipo === 'ofertas' ? p.ctaTipo : 'cerrar') + '">' + texto(p.ctaTexto) + '</button>';
        }
        raiz.innerHTML =
            (formato === 'toast' ? '' : '<div class="hpcms-dlg-velo" data-accion="cerrar"></div>') +
            '<div class="hpcms-dlg-caja">' +
                '<button type="button" class="hpcms-dlg-cerrar" data-accion="cerrar" aria-label="Cerrar"><i class="fas fa-times" aria-hidden="true"></i></button>' +
                (img ? '<div class="hpcms-dlg-img"><img src="' + texto(img) + '" alt=""></div>' : '') +
                '<div class="hpcms-dlg-cuerpo">' +
                    (ic && !img ? '<span class="hpcms-dlg-icono"><i class="' + ic + '" aria-hidden="true"></i></span>' : '') +
                    (p.etiqueta ? '<span class="hpcms-dlg-etiqueta">' + texto(p.etiqueta) + '</span>' : '') +
                    (p.titulo ? '<h2 id="' + p.id + '-titulo" class="hpcms-dlg-titulo">' + texto(p.titulo) + '</h2>' : '') +
                    (p.cuerpo ? '<div class="hpcms-dlg-texto">' + sanear(p.cuerpo) + '</div>' : '') +
                    (p.cuentaRegresiva ? '<div class="hpcms-dlg-cuenta"><span class="hpcms-cuenta" data-hasta="' + Number(p.cuentaRegresiva) + '"></span></div>' : '') +
                    (p.codigo ? '<button type="button" class="hpcms-dlg-codigo" data-accion="copiar" data-codigo="' + texto(p.codigo) + '"><span>' + texto(p.codigo) + '</span><i class="far fa-copy" aria-hidden="true"></i></button>' : '') +
                    (cta ? '<div class="hpcms-dlg-acciones">' + cta + '</div>' : '') +
                '</div>' +
            '</div>';

        function cerrar() {
            cerrarDialogo(raiz);
            document.removeEventListener('keydown', alTeclado);
            if (typeof alCerrar === 'function') alCerrar();
        }
        function alTeclado(e) { if (e.key === 'Escape') cerrar(); }

        raiz.addEventListener('click', function (e) {
            var b = e.target.closest('[data-accion]');
            if (!b) { if (e.target.closest('a.hpcms-dlg-cta')) cerrar(); return; }
            var accion = b.getAttribute('data-accion');
            if (accion === 'copiar') {
                var cod = b.getAttribute('data-codigo');
                try { navigator.clipboard.writeText(cod); } catch (err) { /* nada */ }
                b.classList.add('is-copiado');
                b.querySelector('i').className = 'fas fa-check';
                return;
            }
            if (accion === 'categoria') irACategoria(p.ctaValor);
            cerrar();
            if (accion === 'ofertas') irAOfertas();
        });
        document.addEventListener('keydown', alTeclado);
        document.body.appendChild(raiz);
        dialogoAbierto = raiz;
        requestAnimationFrame(function () { requestAnimationFrame(function () { raiz.classList.add('is-abierto'); }); });
        // El foco va a la caja (no a un botón) para que el lector de pantalla lea
        // el diálogo sin dibujar un anillo de foco sobre el botón principal.
        var caja = raiz.querySelector('.hpcms-dlg-caja');
        if (caja && formato !== 'toast') {
            caja.setAttribute('tabindex', '-1');
            setTimeout(function () { try { caja.focus({ preventScroll: true }); } catch (e) { /* nada */ } }, 60);
        }
        if (formato === 'toast' && p.autoCerrar !== false) setTimeout(cerrar, (Number(p.duracion) || 8) * 1000);
        actualizarCuentas();
        return raiz;
    }

    function cerrarDialogo(raiz) {
        if (!raiz || !raiz.parentNode) return;
        raiz.classList.remove('is-abierto');
        raiz.classList.add('is-cerrando');
        if (dialogoAbierto === raiz) dialogoAbierto = null;
        setTimeout(function () { if (raiz.parentNode) raiz.remove(); }, sinMovimiento() ? 10 : 260);
    }

    // Mismo efecto que "Ver todas las ofertas" de la vitrina (filtro Ofertas + scroll).
    // Sin ofertas vigentes el chip está oculto y el botón sólo cierra el pop-up.
    function irAOfertas() {
        var chip = document.getElementById('filtroOfertas');
        var btn = document.getElementById('verTodasOfertas');
        if (!btn || !chip || chip.hidden || ofertasPausadas()) return;
        setTimeout(function () { btn.click(); }, sinMovimiento() ? 0 : 200);
    }

    function irACategoria(cat) {
        var sel = document.getElementById('categorias');
        if (!sel || !cat) return;
        var objetivo = String(cat).trim().toLowerCase();
        var opcion = Array.prototype.find.call(sel.options, function (o) {
            return o.value.toLowerCase() === objetivo || o.textContent.trim().toLowerCase() === objetivo;
        });
        if (!opcion) return;
        sel.value = opcion.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Motor de pop-ups: disparadores, frecuencia, audiencia y prioridad
    var popupsProgramados = [];
    var popupsMostradosEnPagina = {};
    function puedeMostrarse(p) {
        if (!vigente(p)) return false;
        if (p.audiencia === 'movil' && !esMovil()) return false;
        if (p.audiencia === 'escritorio' && esMovil()) return false;
        if (popupsMostradosEnPagina[p.id]) return false;
        if (PREVIEW) return true;
        var clave = 'hpcms:pop:' + CATALOGO + ':' + p.id + ':' + (p.rev || 0);
        var frec = p.frecuencia || 'sesion';
        if (frec === 'sesion' && ss(clave)) return false;
        if (frec === 'unaVez' && ls(clave)) return false;
        if (frec === 'dias') {
            var ultimo = Number(ls(clave)) || 0;
            if (ultimo && Date.now() - ultimo < Math.max(1, Number(p.dias) || 1) * 86400000) return false;
        }
        return true;
    }
    function registrarMostrado(p) {
        popupsMostradosEnPagina[p.id] = true;
        if (PREVIEW) return;
        var clave = 'hpcms:pop:' + CATALOGO + ':' + p.id + ':' + (p.rev || 0);
        var frec = p.frecuencia || 'sesion';
        if (frec === 'sesion') ss(clave, '1');
        else if (frec === 'unaVez' || frec === 'dias') ls(clave, String(Date.now()));
    }
    function mostrarPopup(p) {
        if (dialogoAbierto) return false;
        // No pisar un modal propio del catálogo que esté abierto
        var abierto = Array.prototype.some.call(document.querySelectorAll('.modal, .welcome-overlay, .maintenance-overlay'), function (m) {
            return m.style.display === 'flex' || m.style.display === 'block';
        });
        if (abierto && p.formato !== 'toast' && !PREVIEW) return false;
        registrarMostrado(p);
        mostrarDialogo({
            id: 'hpcms-pop-' + String(p.id).replace(/[^\w-]/g, ''),
            formato: p.formato, estilo: p.estilo, icono: p.icono, etiqueta: p.etiqueta,
            titulo: p.titulo, cuerpo: p.cuerpo, imagen: p.imagen,
            ctaTexto: p.ctaTexto, ctaTipo: p.ctaTipo, ctaValor: p.ctaValor, ctaMensaje: p.ctaMensaje,
            codigo: p.codigo, cuentaRegresiva: p.cuentaRegresiva, duracion: p.duracion
        });
        return true;
    }
    function candidatos(disparador) {
        return lista(cfg && cfg.popups)
            .filter(function (p) { return (p.disparador || 'carga') === disparador; })
            .filter(puedeMostrarse)
            .sort(function (a, b) { return (Number(b.prioridad) || 0) - (Number(a.prioridad) || 0); });
    }
    function dispararPopups(disparador) {
        var c = candidatos(disparador);
        if (c.length) mostrarPopup(c[0]);
    }
    var scrollEscuchado = false, salidaEscuchada = false;
    function programarPopups() {
        popupsProgramados.forEach(clearTimeout);
        popupsProgramados = [];
        if (!cfg) return;
        // En la vista previa se vuelve a permitir mostrar todo con cada cambio
        if (PREVIEW) popupsMostradosEnPagina = {};

        var demoraCarga = PREVIEW ? 400 : 1200;
        // Si el popup de bienvenida del catálogo está abierto, esperar a que se cierre
        popupsProgramados.push(setTimeout(function esperarBienvenida() {
            var w = document.getElementById('welcomeOverlay');
            if (!PREVIEW && w && w.style.display === 'flex') { popupsProgramados.push(setTimeout(esperarBienvenida, 1500)); return; }
            dispararPopups('carga');
        }, demoraCarga));

        lista(cfg.popups).filter(function (p) { return p.disparador === 'tiempo'; }).forEach(function (p) {
            popupsProgramados.push(setTimeout(function () {
                if (puedeMostrarse(p)) mostrarPopup(p);
            }, (PREVIEW ? 1 : Math.max(1, Number(p.segundos) || 8)) * 1000));
        });

        if (!scrollEscuchado) {
            scrollEscuchado = true;
            window.addEventListener('scroll', function () {
                var h = document.documentElement;
                if ((h.scrollTop + window.innerHeight) / h.scrollHeight > 0.5) dispararPopups('scroll');
            }, { passive: true });
        }
        if (!salidaEscuchada) {
            salidaEscuchada = true;
            document.addEventListener('mouseout', function (e) {
                if (!e.relatedTarget && e.clientY <= 0 && !esMovil()) dispararPopups('salida');
            });
        }
    }

    // 10 · Decoración de temporada
    // Dos familias:
    //   · Efectos simples (SIMBOLOS): caracteres que caen. No bajan nada.
    //   · Temporadas (Navidad, Día de la Madre…): dibujos de cms/temporadas.json,
    //     que sólo se descarga si hay una activa. Se edita en
    //     scripts/generar-temporadas.mjs.
    // Para no cargar al navegador: todo se anima con transform/translate/opacity
    // (los mueve la placa de video, sin recalcular la página), los SVG van como
    // <img> (se dibujan una vez) y nada queda corriendo cuando termina.
    var SIMBOLOS = {
        nieve: ['❄', '❅', '❆', '•'],
        confeti: ['■', '●', '▲', '◆'],
        corazones: ['❤', '♥', '❣'],
        estrellas: ['★', '✦', '✧'],
        hojas: ['🍂', '🍁'],
        globos: ['🎈', '🎉']
    };
    var COLORES_CONFETI = ['#e11d48', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#f97316'];
    var DURACION_DECO = 16000;
    var temporadas = null;        // contenido de temporadas.json
    var pidiendoTemporadas = false;
    var decoHecha = '';           // firma ya mostrada: «sólo al entrar» no se repite en cada repaso
    var decoForzada = false;      // vista previa: mostrarla aunque esté fuera de fecha
    var decoTimers = [];
    var vigiaScroll = null;
    var decoEspera = null;
    var inicioPagina = Date.now();

    // La ventana de bienvenida tapa toda la pantalla: si la animación arranca
    // detrás, quien entra por primera vez no la ve. Se abre a los 500 ms de
    // cargar, así que en el primer segundo también cuenta si está por abrirse.
    function bienvenidaTapa() {
        var w = document.getElementById('welcomeOverlay');
        if (!w || decoForzada) return false;
        if (w.style.display === 'flex') return true;
        if (Date.now() - inicioPagina >= 1200) return false;
        // welcomeSilenciado() es de la página: conoce el plazo de 30 días
        return !(typeof window.welcomeSilenciado === 'function' ? window.welcomeSilenciado() : ls('hideWelcomePopup') === 'true');
    }

    function pedirTemporadas() {
        if (pidiendoTemporadas || typeof fetch !== 'function') return;
        pidiendoTemporadas = true;
        fetch(BASE_CMS + 'temporadas.json').then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (j) {
            temporadas = (j && j.temas) || {};
            aplicarDecoracion();
        }).catch(function (e) {
            pidiendoTemporadas = false; // reintenta en el próximo repaso (1 min)
            if (window.console) console.warn('[HPCMS] temporadas:', e);
        });
    }

    function azar(min, max) { return min + Math.random() * (max - min); }
    function srcPieza(tema, nombre) {
        var s = tema.piezas[nombre];
        return s ? 'data:image/svg+xml,' + encodeURIComponent(s).replace(/'/g, '%27') : '';
    }
    function imgPieza(tema, nombre) { return '<img src="' + srcPieza(tema, nombre) + '" alt="" draggable="false">'; }
    function equipoModesto() {
        var red = navigator.connection || {};
        return !!red.saveData || (navigator.deviceMemory && navigator.deviceMemory <= 2);
    }
    // Año que se está por recibir: de julio en adelante es el siguiente
    function digitosAnio() {
        var f = new Date(ahora());
        return String(f.getFullYear() + (f.getMonth() >= 6 ? 1 : 0)).split('').map(function (d) { return 'd' + d; });
    }

    // Piezas sueltas. Se reparten en columnas, con preferencia por los costados
    // en pantallas anchas para no tapar los productos.
    function htmlSueltas(tema, continua) {
        var c = tema.caen;
        var movil = esMovil();
        var n = Math.round(c.n * (movil ? 0.6 : 1) * (equipoModesto() ? 0.5 : 1));
        var s = '';
        for (var i = 0; i < n; i++) {
            var x = (i + Math.random() * 0.8) / n;                     // 0..1 sin amontonar
            if (!movil) x = x < 0.5 ? Math.pow(x * 2, 1.9) / 2 : 1 - Math.pow((1 - x) * 2, 1.9) / 2;
            var nombre = c.lista[i % c.lista.length];
            var tam = azar(c.tam[0], c.tam[1]) * (movil ? 0.82 : 1);
            var dur = azar(8, 12);
            s += '<span class="hpcms-pz" style="left:' + (x * 96).toFixed(1) + '%;width:' + tam.toFixed(0) + 'px;' +
                '--dur:' + dur.toFixed(1) + 's;--espera:' + azar(0, continua ? 9 : 3.6).toFixed(1) + 's;' +
                '--vaiven:' + azar(14, 46).toFixed(0) + 'px;--giro:' + azar(10, 38).toFixed(0) + 'deg;--ritmo:' + azar(2.2, 3.8).toFixed(1) + 's">' +
                imgPieza(tema, nombre) + '</span>';
        }
        return s;
    }

    // Protagonistas: el trineo, el tren, el sol… Uno o dos por tema.
    function ponerEscena(capa, tema, e, continua) {
        var escala = esMovil() ? 0.66 : 1;
        var n = el('div', 'hpcms-esc hpcms-esc--' + e.mov +
            (e.giro ? ' is-girando' : '') + (e.vaiven ? ' is-vaiven' : '') + (e.rebota ? ' is-rebotando' : '') + (e.aletea ? ' is-aleteando' : '') +
            (e.abajo ? ' is-abajo' : ''), '<i>' + imgPieza(tema, e.pieza) + '</i>');
        n.style.cssText = 'width:' + Math.round(e.ancho * escala) + 'px;--dur:' + e.dur + 's;--espera:' + e.espera + 's;--veces:' + (e.veces || 1) + ';' +
            (e.x != null ? 'left:' + e.x + '%;' : '') + (e.y != null ? 'top:' + e.y + '%;' : '');
        n.addEventListener('animationend', function (ev) {
            if (ev.target !== n) return;
            n.remove();
            // Continua: vuelve a pasar cada tanto, no en bucle (cansa y gasta de más)
            if (continua) decoTimers.push(setTimeout(function () {
                if (capa.parentNode) ponerEscena(capa, tema, Object.assign({}, e, { espera: 0 }), true);
            }, azar(24, 42) * 1000));
        });
        capa.appendChild(n);
    }

    // Adornos que cuelgan del encabezado
    function htmlColgantes(tema) {
        var c = tema.cuelgan;
        if (c.tipo === 'tira') {
            return '<div class="hpcms-tira" style="height:' + c.alto + 'px;background-image:url(&quot;' + srcPieza(tema, c.pieza) + '&quot;)"></div>';
        }
        var ancho = document.documentElement.clientWidth || 1200;
        var conAnio = c.lista.indexOf('@anio') !== -1;
        var lista = c.lista.filter(function (x) { return x !== '@anio'; });
        var n = Math.max(5, Math.min(17, Math.round(ancho / 92)));
        var largos = [12, 26, 8, 20, 32, 14, 24];
        var s = '';
        var hilo = function (nombre, izq, largo, clase, i) {
            return '<span class="hpcms-hilo' + clase + '" style="left:' + izq + ';--largo:' + largo + 'px;--ritmo:' + (3.2 + (i % 4) * 0.45) + 's;--espera:' + (i * 0.05).toFixed(2) + 's">' + imgPieza(tema, nombre) + '</span>';
        };
        for (var i = 0, k = 0; i < n; i++) {
            var x = (i + 0.5) / n;
            if (conAnio && Math.abs(x - 0.5) * ancho < 108) continue;
            s += hilo(lista[k++ % lista.length], (x * 100).toFixed(1) + '%', largos[i % largos.length], '', i);
        }
        if (conAnio) digitosAnio().forEach(function (d, j) {
            s += hilo(d, 'calc(50% + ' + ((j - 1.5) * 38) + 'px)', [12, 20, 14, 22][j], ' hpcms-hilo--grande', j + 3);
        });
        return s;
    }
    function quitarColgantes() {
        var g = document.getElementById('hpcms-guirnalda');
        if (g) g.remove();
        if (vigiaScroll) { vigiaScroll.obs.disconnect(); vigiaScroll.marca.remove(); vigiaScroll = null; }
    }
    // Al bajar por la página los adornos se recogen, para no quedar encima de los
    // productos en el encabezado fijo. Con IntersectionObserver, no con «scroll».
    function recogerAlBajar(nodo) {
        if (!('IntersectionObserver' in window)) return;
        var marca = el('div', 'hpcms-marca');
        document.body.appendChild(marca);
        var obs = new IntersectionObserver(function (es) { nodo.classList.toggle('is-recogida', !es[es.length - 1].isIntersecting); });
        obs.observe(marca);
        vigiaScroll = { obs: obs, marca: marca };
    }
    function ponerColgantes(tipo, tema, continua) {
        var firma = (tema ? tipo : 'luces') + (continua ? '+' : '') + (esMovil() ? 'm' : 'e');
        var actual = document.getElementById('hpcms-guirnalda');
        if (actual && actual.getAttribute('data-firma') === firma) return;
        quitarColgantes();
        var g;
        if (tema) {
            g = el('div', 'hpcms-colgantes' + (continua ? ' is-continua' : ''), '<div class="hpcms-colgantes-in">' + htmlColgantes(tema) + '</div>');
            if (tema.cuelgan.hilo) g.style.setProperty('--hilo', tema.cuelgan.hilo);
        } else {
            g = el('div', 'hpcms-guirnalda');
            var luces = '';
            for (var i = 0; i < 28; i++) luces += '<span style="--i:' + i + '"></span>';
            g.innerHTML = luces;
        }
        g.id = 'hpcms-guirnalda';
        g.setAttribute('aria-hidden', 'true');
        g.setAttribute('data-firma', firma);
        (document.querySelector('.site-header') || document.body).appendChild(g);
        if (tema) recogerAlBajar(g);
    }

    function quitarCapaDeco() {
        decoTimers.forEach(clearTimeout);
        decoTimers = [];
        var capa = document.getElementById('hpcms-deco');
        if (capa) capa.remove();
    }

    function aplicarDecoracion() {
        var d = (cfg && cfg.apariencia && cfg.apariencia.decoracion) || {};
        var tipo = d.tipo || 'ninguna';
        var enFecha = decoForzada || vigente({ desde: d.desde, hasta: d.hasta });
        var esTemporada = tipo !== 'ninguna' && !SIMBOLOS[tipo];
        var continua = d.intensidad === 'continua';

        if (!enFecha || (tipo === 'ninguna' && !d.guirnalda)) { quitarCapaDeco(); quitarColgantes(); decoHecha = ''; return; }
        if (esTemporada && !temporadas) { quitarCapaDeco(); quitarColgantes(); decoHecha = ''; pedirTemporadas(); return; }
        var tema = esTemporada && Object.prototype.hasOwnProperty.call(temporadas, tipo) ? temporadas[tipo] : null;

        if (d.guirnalda && (tema || !esTemporada)) ponerColgantes(tipo, tema, continua); else quitarColgantes();

        if (sinMovimiento() || (!tema && !SIMBOLOS[tipo])) { quitarCapaDeco(); decoHecha = ''; return; }
        var firma = tipo + (continua ? '+' : '');
        if (firma === decoHecha) return;
        clearTimeout(decoEspera);
        if (bienvenidaTapa()) { decoEspera = setTimeout(aplicarDecoracion, 600); return; }
        quitarCapaDeco();
        decoHecha = firma;

        var capa = el('div', 'hpcms-deco' + (tema ? ' hpcms-deco--tema hpcms-deco--' + tema.caen.mov : ' hpcms-deco--' + tipo) + (continua ? ' is-continua' : ''));
        capa.id = 'hpcms-deco';
        capa.setAttribute('aria-hidden', 'true');
        if (tema) {
            capa.innerHTML = htmlSueltas(tema, continua);
            tema.escena.forEach(function (e) { ponerEscena(capa, tema, e, continua); });
        } else {
            var cantidad = esMovil() ? 14 : 24;
            var simbolos = SIMBOLOS[tipo];
            var s = '';
            for (var j = 0; j < cantidad; j++) {
                var dur = 7 + Math.random() * 7;
                var delay = Math.random() * (continua ? 10 : 4);
                var color = tipo === 'confeti' ? COLORES_CONFETI[j % COLORES_CONFETI.length] : '';
                s += '<span style="left:' + (Math.random() * 100).toFixed(2) + '%;animation-duration:' + dur.toFixed(2) + 's;animation-delay:' + delay.toFixed(2) +
                    's;font-size:' + (10 + Math.random() * 14).toFixed(0) + 'px;' + (color ? 'color:' + color + ';' : '') +
                    (continua ? '' : 'animation-iteration-count:1;') + '--deriva:' + ((Math.random() - 0.5) * 120).toFixed(0) + 'px">' +
                    simbolos[j % simbolos.length] + '</span>';
            }
            capa.innerHTML = s;
        }
        document.body.appendChild(capa);
        if (!continua) {
            decoTimers.push(setTimeout(function () { capa.classList.add('is-saliendo'); }, DURACION_DECO));
            decoTimers.push(setTimeout(function () { capa.remove(); }, DURACION_DECO + 900));
        }
    }

    // 11 · Insignias en tarjetas de producto
    var observadorGrid = null;
    var pintarInsignias = null;
    function mapaCategorias() {
        var m = {};
        try {
            /* global productos */
            if (typeof productos !== 'undefined' && Array.isArray(productos)) {
                productos.forEach(function (p) { if (p && p[2] != null) m[String(p[2]).trim()] = String(p[0] || '').trim().toLowerCase(); });
            }
        } catch (e) { /* nada */ }
        return m;
    }
    function aplicarInsignias() {
        var reglas = lista(cfg && cfg.insignias).filter(vigente).filter(function (r) { return r.texto && r.valores; });
        // La grilla y el carril de la vitrina de ofertas (un artículo puede estar en los dos)
        var contenedores = ['catalogo', 'ofertasCarril'].map(function (id) { return document.getElementById(id); }).filter(Boolean);
        if (!contenedores.length) return;
        var pintar = function () {
            var cats = reglas.some(function (r) { return r.tipo === 'categoria'; }) ? mapaCategorias() : {};
            var cards = [];
            contenedores.forEach(function (c) { Array.prototype.push.apply(cards, c.querySelectorAll('.card')); });
            cards.forEach(function (card) {
                var previa = card.querySelector('.hpcms-insignia');
                var input = card.querySelector('input[type="hidden"]');
                var codigo = input ? String(input.value).trim() : '';
                var regla = null;
                for (var i = 0; i < reglas.length && !regla; i++) {
                    var r = reglas[i];
                    var valores = String(r.valores).split(/[,\n;]+/).map(function (v) { return v.trim().toLowerCase(); }).filter(Boolean);
                    if (r.tipo === 'categoria') { if (valores.indexOf(cats[codigo]) !== -1) regla = r; }
                    else if (valores.indexOf(codigo.toLowerCase()) !== -1) regla = r;
                }
                if (!regla) { if (previa) previa.remove(); return; }
                var color = /^(rojo|acento|ambar|oscuro|festivo|azul)$/.test(regla.color) ? regla.color : 'rojo';
                var contenido = texto(regla.texto);
                if (previa && previa.innerHTML === contenido && previa.classList.contains('hpcms-insignia--' + color)) return;
                if (previa) previa.remove();
                var b = el('span', 'hpcms-insignia hpcms-insignia--' + color, contenido);
                card.classList.add('hpcms-con-insignia');
                card.insertBefore(b, card.firstChild);
            });
        };
        pintarInsignias = pintar;
        pintar();
        if (!observadorGrid) {
            var observar = function () { contenedores.forEach(function (c) { observadorGrid.observe(c, { childList: true }); }); };
            observadorGrid = new MutationObserver(function () {
                observadorGrid.disconnect();
                try { if (pintarInsignias) pintarInsignias(); } finally { observar(); }
            });
            observar();
        }
    }

    // 11b · Reglas de artículos: ocultar o mostrar «sin stock» por código, categoría
    // o nombre. Las consulta el JS del catálogo (getStockDe y la lista de productos)
    // fila por fila, así que el resultado se cachea por fila y versión de reglas.
    var reglas = [];
    var reglasFirma = '';
    var reglasVersion = 0;
    var reglasCfg;              // cfg con el que se armaron (undefined = nunca)
    var reglasArmadas = 0;      // ms: se rearman cada 30 s por las vigencias
    var reglasPorFila = typeof WeakMap === 'function' ? new WeakMap() : null;

    function normalizarTxt(s) {
        var t = String(s == null ? '' : s).toLowerCase();
        try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* nada */ }
        return t.replace(/\s+/g, ' ').trim();
    }

    function armarReglas() {
        var t = ahora();
        if (reglasCfg === cfg && t - reglasArmadas < 30000) return;
        reglasCfg = cfg;
        reglasArmadas = t;
        var nuevas = lista(cfg && cfg.articulos).filter(vigente).map(function (r) {
            var tipo = /^(codigos|categoria|nombre)$/.test(r.tipo) ? r.tipo : 'codigos';
            return {
                accion: r.accion === 'sinStock' ? 'sinStock' : 'ocultar',
                tipo: tipo,
                valores: String(r.valores || '').split(/[,\n;]+/).map(normalizarTxt).filter(Boolean)
            };
        }).filter(function (r) { return r.valores.length; });
        var firma = JSON.stringify(nuevas);
        if (firma !== reglasFirma) { reglasFirma = firma; reglas = nuevas; reglasVersion++; }
    }

    // fila de la hoja → 'ocultar' | 'sinStock' | null. Si coincide con las dos, gana ocultar.
    function reglaArticulo(fila) {
        if (!fila || typeof fila !== 'object') return null;
        armarReglas();
        if (!reglas.length) return null;
        var cache = reglasPorFila && reglasPorFila.get(fila);
        if (cache && cache.v === reglasVersion) return cache.r;
        var codigo = normalizarTxt(fila[2]);
        var categoria = normalizarTxt(fila[0]);
        var nombre = normalizarTxt(fila[3]);
        var res = null;
        for (var i = 0; i < reglas.length; i++) {
            var r = reglas[i];
            var coincide = r.tipo === 'categoria' ? r.valores.indexOf(categoria) !== -1
                : r.tipo === 'nombre' ? r.valores.some(function (v) { return nombre.indexOf(v) !== -1; })
                : r.valores.indexOf(codigo) !== -1;
            if (!coincide) continue;
            res = r.accion;
            if (res === 'ocultar') break;
        }
        if (reglasPorFila) reglasPorFila.set(fila, { v: reglasVersion, r: res });
        return res;
    }

    function firmaReglasArticulos() {
        armarReglas();
        return reglasFirma;
    }

    // 12 · Cinta de vista previa
    function cintaPreview() {
        if (!PREVIEW || document.getElementById('hpcms-cinta-preview')) return;
        var c = el('div', 'hpcms-cinta-preview', '<i class="fas fa-eye" aria-hidden="true"></i> Vista previa · los pedidos están deshabilitados');
        c.id = 'hpcms-cinta-preview';
        document.body.appendChild(c);
    }

    /* ================================================ orquestación */

    function aplicarTodo() {
        if (!listo) return;
        // Textos y FAQ antes que los valores: pueden reponer HTML que contiene [data-cms-valor]
        var modulos = SOLO_DATOS ? [aplicarApariencia] : [aplicarApariencia, aplicarTextos, aplicarFAQ, aplicarValores, aplicarContacto, aplicarAnuncios,
            aplicarBanners, aplicarEstado, aplicarDecoracion, aplicarInsignias, cintaPreview];
        modulos.forEach(function (m) {
            try { m(); } catch (e) { if (window.console) console.warn('[HPCMS] ' + (m.name || 'módulo') + ':', e); }
        });
        oyentes.forEach(function (fn) { try { fn(cfg); } catch (e) { /* nada */ } });
    }

    function establecer(nueva, desdeRed) {
        var limpia = (nueva && typeof nueva === 'object') ? nueva : null;
        var antes = JSON.stringify(cfg);
        cfg = limpia;
        if (desdeRed && !PREVIEW) {
            if (cfg) ls(CLAVE_CACHE, JSON.stringify(cfg)); else ls(CLAVE_CACHE, null);
        }
        if (desdeRed) cargadoDeRed = true;
        if (antes !== JSON.stringify(cfg) || !desdeRed) {
            aplicarTodo();
            if (!SOLO_DATOS) programarPopups();
        }
    }

    function conectar() {
        if (PREVIEW) {
            window.addEventListener('message', function (e) {
                if (!ORIGENES_PANEL.some(function (r) { return r.test(e.origin); })) return;
                var d = e.data || {};
                if (d.tipo === 'hpcms:config') {
                    if (typeof d.ahora === 'number') offsetServidor = d.ahora - Date.now();
                    // Si cambió la decoración, vuelven a mandar sus fechas
                    if (JSON.stringify(leerRuta(cfg, 'apariencia.decoracion')) !== JSON.stringify(leerRuta(d.config, 'apariencia.decoracion'))) decoForzada = false;
                    establecer(d.config, false);
                    try { e.source.postMessage({ tipo: 'hpcms:aplicado' }, e.origin); } catch (err) { /* nada */ }
                } else if (d.tipo === 'hpcms:probarPopup' && d.popup) {
                    var previo = dialogoAbierto; if (previo) cerrarDialogo(previo);
                    mostrarDialogo(Object.assign({}, d.popup, { id: 'hpcms-pop-prueba' }));
                } else if (d.tipo === 'hpcms:probarDeco') {
                    // «Ver ahora»: la repite desde cero, aunque todavía no sea la fecha
                    decoForzada = true;
                    decoHecha = '';
                    quitarColgantes();
                    var cerrarBienvenida = function () {
                        var w = document.getElementById('welcomeOverlay');
                        if (w) w.style.display = 'none';
                    };
                    cerrarBienvenida();
                    if (Date.now() - inicioPagina < 1200) setTimeout(cerrarBienvenida, 1200);
                    if (listo) aplicarDecoracion();
                }
            });
            if (window.parent && window.parent !== window) {
                try { window.parent.postMessage({ tipo: 'hpcms:listo', catalogo: CATALOGO }, '*'); } catch (err) { /* nada */ }
            }
            return;
        }
        try {
            if (typeof firebase === 'undefined' || !firebase.apps) return;
            if (!firebase.apps.length) {
                if (typeof firebaseConfig === 'undefined') return;
                firebase.initializeApp(firebaseConfig);
            }
            var db = firebase.database();
            db.ref('.info/serverTimeOffset').on('value', function (s) { offsetServidor = Number(s.val()) || 0; });
            db.ref(RUTA_DB).on('value', function (snap) {
                establecer(snap.val(), true);
            }, function (err) {
                cargadoDeRed = true;
                if (window.console) console.warn('[HPCMS] sin acceso a la configuración:', err && err.code);
            });
        } catch (e) {
            if (window.console) console.warn('[HPCMS] no se pudo conectar:', e);
        }
    }

    function iniciar() {
        listo = true;
        if (SOLO_DATOS) {
            aplicarTodo();
            conectar();
            return;
        }
        try { protegerFlujoPedido(); } catch (e) { /* nada */ }
        aplicarTodo();
        programarPopups();
        conectar();
        // Vigencias, cuentas regresivas y programación
        setInterval(function () { if (!document.hidden) actualizarCuentas(); }, 1000);
        setInterval(function () { if (!document.hidden) aplicarTodo(); }, 60000);
    }

    /* ======================================================= API pública */

    window.HPCMS = {
        catalogo: CATALOGO,
        preview: PREVIEW,
        get: get,
        config: function () { return cfg; },
        cargado: function () { return cargadoDeRed; },
        pedidosPausados: pedidosPausados,
        ofertasPausadas: ofertasPausadas,
        reglaArticulo: reglaArticulo,
        firmaReglasArticulos: firmaReglasArticulos,
        waUrl: function (clave, porDefecto) {
            var num = soloDigitos(leerRuta(cfg, 'contacto.whatsapp.' + clave));
            return num ? urlWhatsApp(num) : porDefecto;
        },
        formatearTel: formatearTel,
        formatearMoneda: formatearMoneda,
        alCambiar: function (fn) { if (typeof fn === 'function') oyentes.push(fn); }
    };

    // setTimeout: corre después de TODOS los DOMContentLoaded de la página
    // (catalogo.js arma sus carruseles ahí y deben ver el HTML original).
    function arrancar() { setTimeout(iniciar, 0); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
    else arrancar();
})();
