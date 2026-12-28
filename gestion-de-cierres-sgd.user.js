// ==UserScript==
// @name         Gestión de cierres · SGD
// @namespace    http://tampermonkey.net/
// @version      1.22.0
// @updateURL    https://raw.githubusercontent.com/paralepepipedo/cierres-waze-script/main/gestion-de-cierres-sgd.user.js
// @downloadURL  https://raw.githubusercontent.com/paralepepipedo/cierres-waze-script/main/gestion-de-cierres-sgd.user.js
// @description  Lo que ocurre dentro del SGD para Gestión de cierres: descargar lo que llega, revisarlo y recién ahí enviarlo a Gestión, dejar el documento listo para despachar, reconocer lo que vuelve firmado o rechazado y traer el documento original cuando no está a mano. Para quien administra, incluye un diagnóstico que anota, solo en este computador, lo que ve y lo que hace.
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2NCIgaGVpZ2h0PSI2NCIgdmlld0JveD0iMCAwIDY0IDY0Ij48cGF0aCBkPSJNMzIgNUMxNyA1IDYgMTUuNSA2IDI5YzAgNy41IDMuNSAxMy41IDguNSAxNy41TDEyIDU2bDEwLTQuNWMzIDEgNiAxLjUgMTAgMS41IDE1IDAgMjYtMTAuNSAyNi0yNFM0NyA1IDMyIDV6IiBmaWxsPSIjMzNjY2ZmIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMyIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxlbGxpcHNlIGN4PSIyNCIgY3k9IjI2IiByeD0iMy40IiByeT0iNC42IiBmaWxsPSIjMWIyNTM4Ii8+PGVsbGlwc2UgY3g9IjQwIiBjeT0iMjYiIHJ4PSIzLjQiIHJ5PSI0LjYiIGZpbGw9IiMxYjI1MzgiLz48cGF0aCBkPSJNMjEgMzZjMyA1IDcgNyAxMSA3czgtMiAxMS03IiBmaWxsPSJub25lIiBzdHJva2U9IiMxYjI1MzgiIHN0cm9rZS13aWR0aD0iMy4yIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48Y2lyY2xlIGN4PSIyMSIgY3k9IjUyIiByPSI1IiBmaWxsPSIjMWIyNTM4IiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMiIvPjxjaXJjbGUgY3g9IjQzIiBjeT0iNTIiIHI9IjUiIGZpbGw9IiMxYjI1MzgiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSIyIi8+PC9zdmc+
// @match        https://sgd.mtt.cl/exedoc/*
// @match        https://cierres-waze.vercel.app/*
// @match        http://localhost:3100/*
// @match        http://localhost:3200/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_openInTab
// @grant        window.focus
// @grant        unsafeWindow
// @run-at       document-start
// @noframes
// ==/UserScript==

/*
 * Extensión independiente de «Cierres Waze · SGD»: no comparte código ni datos con ella y pueden estar las dos instaladas.
 *
 * No habla con la base de datos ni tiene claves: todo lo que guarda lo escribe la propia web, con la sesión de quien la usa.
 * La web le deja la lista de pendientes; la extensión le devuelve lo que vio en el SGD, y la web confirma que lo recibió.
 * No hace consultas periódicas a ningún servidor.
 *
 * «Despachar» y «Sí» los pulsa SIEMPRE la persona. Si algo del SGD no está como se espera, se detiene y dice qué faltó.
 * Los nombres de los elementos del SGD salen de las extensiones que ya lo usan (PNF y Cierres Waze · SGD).
 */
(function () {
'use strict';

const VERSION = (typeof GM_info !== 'undefined' && GM_info && GM_info.script && GM_info.script.version) || '1.22.0';
const ES_SGD = /\/exedoc\//.test(location.pathname);
const URL_SGD = 'https://sgd.mtt.cl/exedoc/pages/bandejaEntrada.seam';

const gget = (k, d) => { try { const v = GM_getValue(k, d); return v === undefined ? d : v; } catch (e) { return d; } };
const gset = (k, v) => { try { GM_setValue(k, v); return true; } catch (e) { return false; } };
const gdel = k => { try { GM_deleteValue(k); } catch (e) { /* nada */ } };
const escuchar = (k, fn) => { try { GM_addValueChangeListener(k, (n, antes, ahora, remoto) => fn(ahora, antes, remoto)); } catch (e) { /* sin avisos entre pestañas */ } };

// Todo queda en este computador, dentro de Tampermonkey
const K_ESTADO = 'gc_estado',     // lo pendiente, por web (la de pruebas y la real no se mezclan)
      K_ORIGEN = 'gc_origen',     // última web que mandó su lista
      K_SALIDA = 'gc_salida',     // lo visto en el SGD que la web todavía no confirma
      K_PEDIDO = 'gc_pedido',     // lo que la web pidió hacer en el SGD
      K_PLAN = 'gc_plan',         // lo que se está haciendo en el SGD (sobrevive a los cambios de página)
      K_ADJ = 'gc_adjunto',       // el PDF que se va a adjuntar al despachar
      K_COPIAS = 'gc_copias',     // índice de documentos bajados
      K_PDF = 'gc_pdf_',
      K_NUEVOS = 'gc_nuevos',     // lo nuevo de los remitentes visto en la bandeja (queda aunque se cambie de página)
      K_VOLVIO = 'gc_volvio',     // ID de lo que espera firma y se vio de vuelta en la bandeja
      K_AVISADOS = 'gc_avisados', // envíos ya resueltos (expediente + Ingreso): enviados, anotados o quitados de pendientes
      K_DIAG = 'gc_diag',         // diagnóstico: casos para marcar
      K_DATOS = 'gc_datos',       // diagnóstico: lo copiado de las pantallas del SGD y lo que se hizo
      K_COLA = 'gc_cola',         // lo descargado que espera revisión (los archivos quedan en el navegador, en IndexedDB)
      K_FOCO = 'gc_foco',         // la web pidió poner el SGD al frente
      K_FALLOS = 'gc_fallos',     // envíos que fallaron: se marcan en «Por despachar»
      K_USUARIO = 'gc_usuario',   // último usuario del SGD visto: lo pendiente de una bandeja es solo de su dueño
      K_SIN_BANDEJA = 'gc_sin_bandeja',   // lo que faltaba guardar y no estaba en la bandeja
      K_PING = 'gc_ping', K_PONG = 'gc_pong';

const nuevaClave = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hoyISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const aISO = t => { const m = /(\d{2})[\/-](\d{2})[\/-](\d{4})/.exec(t || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
const aBase64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) { s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); } return btoa(s); };
const deBase64 = b64 => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) { u[i] = s.charCodeAt(i); } return u; };
const numExp = e => String(e || '').split('/')[0].replace(/\D/g, '');
const anioExp = e => (/\/(\d{4})\s*$/.exec(String(e || '')) || [])[1] || '';
// el número del SGD parte de nuevo cada año: es el mismo expediente si coinciden el número y, cuando se conocen los dos, el año
const mismoExp = (a, b) => !!numExp(a) && numExp(a) === numExp(b) && (!anioExp(a) || !anioExp(b) || anioExp(a) === anioExp(b));
const expDe = s => s.exp || s.expediente;

const estadoDe = origen => (gget(K_ESTADO, {}) || {})[origen] || null;
function guardarEstado(origen, cambios) {
    const todos = gget(K_ESTADO, {}) || {}, e = Object.assign({}, todos[origen] || {});
    Object.keys(cambios).forEach(k => { if (cambios[k] !== undefined && cambios[k] !== null) e[k] = cambios[k]; });
    todos[origen] = e; gset(K_ESTADO, todos);
}
function aLaWeb(origen, msg) {
    const l = gget(K_SALIDA, []) || [];
    l.push({ origen, msg: Object.assign({ clave: nuevaClave() }, msg), ts: Date.now() });
    return gset(K_SALIDA, l.slice(-500));
}
/* documentos bajados de un expediente: [{ nombre, base64 }]; el primero es el principal */
function copiasDe(exp) {
    const x = (gget(K_COPIAS, {}) || {})[exp]; if (!x) return [];
    return (x.archivos || [x.nombre]).map((nombre, k) => ({ nombre, leer: !!(x.leer || [])[k], fuera: (x.fuera || [])[k] || [], base64: gget(x.archivos ? K_PDF + exp + '_' + k : K_PDF + exp, '') })).filter(a => a.base64);
}
function quitarDelIndice(i, exp) { const x = i[exp]; if (x) (x.archivos || []).forEach((n, k) => gdel(K_PDF + exp + '_' + k)); gdel(K_PDF + exp); delete i[exp]; }
function guardarCopias(exp, archivos) {
    const i = gget(K_COPIAS, {}) || {};
    // no se acumulan sin límite: las copias de más de 60 días se borran
    Object.keys(i).forEach(k => { if (Date.now() - i[k].ts > 60 * 86400000) quitarDelIndice(i, k); });
    quitarDelIndice(i, exp);
    i[exp] = { archivos: archivos.map(a => a.nombre), leer: archivos.map(a => !!a.leer), fuera: archivos.map(a => a.fuera || []), ts: Date.now() };
    const bien = archivos.every((a, k) => gset(K_PDF + exp + '_' + k, a.base64) && gget(K_PDF + exp + '_' + k, ''));
    if (!bien) quitarDelIndice(i, exp);
    return gset(K_COPIAS, i) && bien;
}
function borrarCopia(exp) { const i = gget(K_COPIAS, {}) || {}; quitarDelIndice(i, exp); gset(K_COPIAS, i); }
/* lo que se le entrega a la web para ver o ingresar */
const mensajeArchivo = (expediente, ver, archivos) => ({ t: 'archivo', expediente, ver, nombre: archivos.length ? archivos[0].nombre : '', base64: archivos.length ? archivos[0].base64 : '', archivos });

/* ═══════════════ En la web ═══════════════ */
function iniciarWeb() {
    const origen = location.origin, enviados = new Map();
    const marcar = () => { if (document.documentElement) document.documentElement.setAttribute('data-gc-ext', VERSION); };
    marcar(); document.addEventListener('DOMContentLoaded', marcar);
    const emitir = m => document.dispatchEvent(new CustomEvent('gc-ext', { detail: JSON.stringify(m) }));
    function entregar() {
        (gget(K_SALIDA, []) || []).filter(x => x.origen === origen).forEach(x => {
            if (Date.now() - (enviados.get(x.msg.clave) || 0) < 30000) return;
            enviados.set(x.msg.clave, Date.now()); emitir(x.msg);
        });
    }
    // abre el SGD solo si no hay ya una pestaña que conteste
    function despertarSGD() {
        const n = nuevaClave(); let hay = false;
        escuchar(K_PONG, v => { if (v && v.n === n) hay = true; });
        gset(K_PING, { n, ts: Date.now() });
        setTimeout(() => { if (!hay && !((gget(K_PONG, {}) || {}).n === n)) GM_openInTab(URL_SGD, { active: true, insert: true }); }, 1200);
    }
    document.addEventListener('gc-web', ev => {
        let m; try { m = JSON.parse(ev.detail); } catch (e) { return; }
        if (!m || !m.t) return;
        if (m.t === 'estado') {
            guardarEstado(origen, { usuario: m.usuario, receptor: !!m.receptor, porDespachar: m.porDespachar, porFirma: m.porFirma, porUnir: m.porUnir, porGuardar: m.porGuardar, sgd: m.sgd, firmante: m.firmante, carpeta: typeof m.carpeta === 'string' ? m.carpeta : undefined, admin: !!m.admin, ts: Date.now() });
            // lo que dejó de estar «Por despachar» (se volvió al documento, por ejemplo) pierde su advertencia de error
            if (Array.isArray(m.porDespachar)) {
                const todos = gget(K_FALLOS, {}) || {}, quedan = new Set(m.porDespachar.map(x => origen + '|' + x.id));
                const sobran = Object.keys(todos).filter(k => k.indexOf(origen + '|') === 0 && !quedan.has(k));
                if (sobran.length) { sobran.forEach(k => delete todos[k]); gset(K_FALLOS, todos); }
            }
            gset(K_ORIGEN, origen); entregar();
        } else if (m.t === 'recibido') {
            gset(K_SALIDA, (gget(K_SALIDA, []) || []).filter(x => x.msg.clave !== m.clave));
        } else if (m.t === 'pedir_archivo') {
            emitir(mensajeArchivo(m.expediente, !!m.ver, copiasDe(String(m.expediente))));
        } else if (m.t === 'traer_original') {
            const c = copiasDe(numExp(m.expediente));
            if (c.length) { emitir(mensajeArchivo(numExp(m.expediente), true, c)); return; }
            gset(K_ORIGEN, origen);
            gset(K_PEDIDO, { clave: nuevaClave(), origen, t: m.t, sol: { id: m.id, num: m.num, anio: m.anio, expediente: m.expediente, exp: m.exp, nombre: m.nombre }, ts: Date.now() });
            despertarSGD();
        } else if (m.t === 'ir_sgd') {
            gset(K_FOCO, { n: nuevaClave(), ts: Date.now() });
            despertarSGD();
        } else if (m.t === 'archivo_usado') {
            borrarCopia(String(m.expediente));
        } else if (['despachar', 'buscar_firmado', 'unir', 'buscar_llegadas'].includes(m.t)) {
            guardarEstado(origen, { sgd: m.sgd, firmante: m.firmante }); gset(K_ORIGEN, origen);
            // la fila de «Por despachar» queda con los mismos cambios del documento que se envían (si no, el aviso de error se daría por viejo)
            const filas = (estadoDe(origen) || {}).porDespachar;
            if (m.t === 'despachar' && filas) guardarEstado(origen, { porDespachar: filas.map(x => (x.id === m.id ? Object.assign({}, x, { ajuste: m.ajuste || null }) : x)) });
            const sol = m.id ? { id: m.id, num: m.num, anio: m.anio, expediente: m.expediente, exp: m.exp, nombre: m.nombre, doc: m.doc, ajuste: m.ajuste || null } : null;
            // al despachar, la web manda el PDF ya armado
            gset(K_PEDIDO, { clave: nuevaClave(), origen, t: m.t, sol, pdf: m.t === 'despachar' ? m.pdf || '' : '', ts: Date.now() });
            despertarSGD();
        }
    });
    escuchar(K_SALIDA, entregar);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') entregar(); });
}

/* ═══════════════ En el SGD ═══════════════ */
function iniciarSGD() {
    const CARGADA = Date.now();                         // lo que muestra la página es de este momento
    const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    let enVuelo = 0;                                                    // solicitudes del SGD en curso (usa RichFaces)
    let tmCaptura = 0;                                                  // diagnóstico: se copia la pantalla cuando deja de cambiar
    function programarCaptura() { clearTimeout(tmCaptura); tmCaptura = setTimeout(() => { try { capturar(); } catch (e) { /* el diagnóstico nunca detiene lo demás */ } }, 1500); }
    try { const X = W.XMLHttpRequest, env = X.prototype.send; X.prototype.send = function () { enVuelo++; this.addEventListener('loadend', () => { enVuelo = Math.max(0, enVuelo - 1); programarCaptura(); }); return env.apply(this, arguments); }; } catch (e) { /* sin contador */ }

    let PEST = ''; try { PEST = W.sessionStorage.getItem('gc_pest') || nuevaClave(); W.sessionStorage.setItem('gc_pest', PEST); } catch (e) { PEST = nuevaClave(); }

    const quieto = ms => new Promise(r => setTimeout(r, ms));
    const qa = (css, raiz) => [...(raiz || document).querySelectorAll(css)];
    const q1 = (css, raiz) => (raiz || document).querySelector(css);
    const txt = e => String((e && (e.innerText != null ? e.innerText : e.textContent)) || '').replace(/\s+/g, ' ').trim();
    const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
    const visible = e => !!e && (e.offsetParent !== null || (e.getClientRects && e.getClientRects().length > 0));
    const byId = id => document.getElementById(id);
    const porId = (fin, tag) => qa((tag || '*') + '[id$="' + fin + '"]').find(visible) || qa((tag || '*') + '[id$="' + fin + '"]')[0] || null;
    const porIdContiene = (frag, tag) => qa((tag || '*') + '[id*="' + frag + '"]').find(visible) || null;
    function poner(el, v) {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, d = Object.getOwnPropertyDescriptor(proto, 'value');
        if (d && d.set) d.set.call(el, v); else el.value = v;
        ['input', 'change', 'blur'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
    }
    function elegir(sel, texto) {
        const t = norm(texto), op = [...sel.options].find(o => norm(o.text) === t) || [...sel.options].find(o => norm(o.text).includes(t));
        if (!t || !op) return false;
        sel.value = op.value; sel.dispatchEvent(new Event('change', { bubbles: true })); return true;
    }
    async function esperar(fn, maxMs) { const t0 = Date.now(); maxMs = maxMs || 15000; while (Date.now() - t0 < maxMs) { try { const v = fn(); if (v) return v; } catch (e) { /* sigue */ } await quieto(150); } return null; }
    const ocupado = () => qa('#panelEsperaContainer, #panelEspera').some(visible);
    async function calma(maxMs) { const t0 = Date.now(); maxMs = maxMs || 15000; await quieto(250); while (Date.now() - t0 < maxMs) { if (enVuelo === 0 && !ocupado()) { await quieto(300); if (enVuelo === 0 && !ocupado()) return true; } await quieto(120); } return false; }
    // el SGD omite a veces el apellido materno: coincide si las palabras del nombre más corto están en el más largo
    const mismoNombre = (a, b) => { const x = norm(a).split(' ').filter(Boolean), y = norm(b).split(' ').filter(Boolean); if (x.length < 2 || y.length < 2) return false; const c = x.length <= y.length ? x : y, g = x.length <= y.length ? y : x; return c.every(w => g.includes(w)); };

    const pagina = () => /bandejaEntrada\.seam/.test(location.pathname) ? 'bandeja' : /verExpediente\.seam/.test(location.pathname) ? 'ver' : /crearGenerico\w*\.seam/.test(location.pathname) ? 'crear' : 'otra';
    const sinSesion = () => qa('input[type=password]').some(visible);

    // Alto detiene lo que se está haciendo; Caso es algo de un solo expediente: se anota y se sigue con el siguiente
    class Alto extends Error { constructor(m, lento) { super(m); this.lento = !!lento; } }
    const alto = m => { throw new Alto(m); };
    const lento = m => { throw new Alto(m, true); };
    class Caso extends Error { constructor(motivo, m) { super(m); this.motivo = motivo; } }
    const caso = (motivo, m) => { throw new Caso(motivo, m); };

    /* — el plan en curso — */
    const VIDA = 30 * 60 * 1000;
    // los planes de llegadas de versiones anteriores (sin «modo») no se retoman
    const leerPlan = () => { const p = gget(K_PLAN, null); return p && p.id && Date.now() - p.ts < VIDA && !(p.tipo === 'llegadas' && !p.modo) ? p : null; };
    const mio = () => { const p = leerPlan(); return p && p.pest === PEST ? p : null; };
    const anulados = {};      // lo cancelado o detenido no vuelve a guardarse aunque aún esté corriendo
    /* lo que la web muestra en la ficha mientras se despacha: adjunto, detenido (hay que decidir algo aquí) o error */
    const avisarDespacho = (origen, sol, fase, motivo) => { if (origen && sol && sol.id) { anotarFallo(origen, sol, fase, motivo); aLaWeb(origen, { t: 'sgd', id: sol.id, fase, motivo: String(motivo || '').slice(0, 300), ts: Date.now() }); } };
    /* el error de un envío queda marcado 1 hora, o hasta que se vuelva a enviar o cambien los datos o la extensión */
    const DURA_FALLO = 3600000;
    const huellaFallo = (origen, sol) => { const e = estadoDe(origen) || {}, s = e.sgd || {}; return JSON.stringify([VERSION, envioDe(origen, sol), s.tipoResp, s.ciudad, s.actos, (e.firmante || {}).de]); };
    function anotarFallo(origen, sol, fase, motivo) {
        if (fase === 'cancelado') return;      // cancelar no borra el error: sigue sin enviarse
        const todos = gget(K_FALLOS, {}) || {}, k = origen + '|' + sol.id;
        Object.keys(todos).forEach(x => { if (Date.now() - todos[x].ts > DURA_FALLO) delete todos[x]; });
        if (fase === 'error') todos[k] = { motivo: String(motivo || '').slice(0, 300), ts: Date.now(), huella: huellaFallo(origen, sol) }; else delete todos[k];
        gset(K_FALLOS, todos);
    }
    function falloDe(origen, sol) {
        const f = (gget(K_FALLOS, {}) || {})[origen + '|' + sol.id];
        return f && Date.now() - f.ts < DURA_FALLO && f.huella === huellaFallo(origen, sol) ? f : null;
    }
    function contarALaWeb(p) {
        if (p.tipo !== 'despachar' || !p.sol || p.fase === 'fin' || p.fase === 'volver') return;
        let fase = '', motivo = '';
        if (p.estado === 'error') { fase = 'error'; motivo = p.msg; }
        else if (p.estado === 'espera' && p.fase === 'despachar') fase = 'adjunto';
        else if (p.fase === 'repetido') { fase = 'detenido'; motivo = p.msg + ' Elige en la extensión qué hacer.'; }
        else if (p.fase === 'dudoso') { fase = 'detenido'; motivo = p.msg; }
        else if (/^Inicia sesión/.test(p.msg || '')) { fase = 'detenido'; motivo = p.msg; }
        else if (p.estado === 'corriendo' && /^(error|detenido)/.test(p.avisado || '')) fase = 'enviando';     // se reintentó o ya decidiste
        if (fase && p.avisado !== fase + motivo) { p.avisado = fase + motivo; avisarDespacho(p.origen, p.sol, fase, motivo); }
    }
    function guardarPlan(p) { if (anulados[p.id]) return; contarALaWeb(p); p.ts = Date.now(); gset(K_PLAN, p); pintar(); }
    function terminar(p, estado, mensaje) { evento('termino', { tarea: p.tipo, resultado: estado, mensaje, expediente: (p.sol || {}).expediente }); p.estado = estado; p.msg = mensaje; p.fase = 'fin'; gdel(K_ADJ); soltar(); guardarPlan(p); abierto = true; pintar(); }
    function cerrarPlan(callado) {
        const p = gget(K_PLAN, null); if (p && p.id) anulados[p.id] = true;
        if (!callado && p && p.tipo === 'despachar' && ['bandeja', 'ver', 'crear', 'repetido'].includes(p.estado === 'error' ? p.faseError : p.fase)) avisarDespacho(p.origen, p.sol, 'cancelado');
        gdel(K_PLAN); gdel(K_ADJ); soltar(); pintar();
    }
    const paso = (p, mensaje) => { p.estado = 'corriendo'; p.msg = mensaje; guardarPlan(p); };
    // cada espera comprueba que el plan siga siendo este (la persona pudo cancelarlo)
    function vigente(p) { const q = mio(); if (anulados[p.id] || !q || q.id !== p.id) throw new Alto('__fuera__'); }

    const marcar = e => { if (!e) return; try { e.scrollIntoView({ block: 'center' }); } catch (x) { /* nada */ } e.setAttribute('data-gc-marca', '1'); e.style.setProperty('outline', '3px dashed #c2185b', 'important'); e.style.setProperty('outline-offset', '3px', 'important'); };
    const soltar = () => qa('[data-gc-marca]').forEach(e => { e.removeAttribute('data-gc-marca'); e.style.removeProperty('outline'); e.style.removeProperty('outline-offset'); });

    /* — bandeja — */
    const tablaBandeja = () => byId('idFormBandejaEntrada:expedienteList') || q1('table[id$="expedienteList"]');
    const filas = () => { const t = tablaBandeja(); return t ? qa('tbody tr', t).filter(tr => tr.querySelector('a[title="Ver Expediente"], a[id$=":verExpediente"]') && visible(tr)) : []; };
    const celdaExp = tr => [...tr.children].find(td => /^E?\d+\/\d{4}$/i.test(txt(td)));
    const numerosBandeja = () => filas().map(tr => numExp(txt(celdaExp(tr) || tr))).filter(Boolean);
    const claveFecha = t => { const m = /(\d{2})[\/-](\d{2})[\/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(t || ''); return m ? m[3] + m[2] + m[1] + (m[4] || '0').padStart(2, '0') + (m[5] || '00') + (m[6] || '00') : ''; };
    function columnas() {
        const t = tablaBandeja(); if (!t) return null;
        const ths = qa('th', t), col = re => { const th = ths.find(x => re.test(norm(txt(x)))); return th ? [...th.parentElement.children].indexOf(th) : -1; };
        return { rem: col(/^REMITENTE\b/), emi: col(/^EMISOR\b/), ing: col(/^INGRESO\b/), int: col(/DOC INTERNO\b/), acc: col(/^ACCION\b/) };
    }
    const ingresoDe = (tr, c) => { const tds = [...tr.children]; return c.ing >= 0 && tds[c.ing] ? txt(tds[c.ing]) : tds.map(x => txt(x)).find(x => /^\d{2}[\/-]\d{2}[\/-]\d{4}/.test(x)) || ''; };
    function datosFilas() {
        // «Remitente» es quien te hizo ese envío y «Emisor» el autor del último documento (ver REGLAS-SGD.md)
        const c = columnas(); if (!c || c.rem < 0 || c.emi < 0) return [];
        return filas().map(tr => datosDe(tr, c)).filter(Boolean);
    }
    function datosDe(tr, c) {
        const tds = [...tr.children], tdExp = celdaExp(tr); if (!tdExp) return null;
        const exp = txt(tdExp).toUpperCase(), ingreso = ingresoDe(tr, c);
        const celda = i => (i >= 0 && tds[i] ? txt(tds[i]) : '');
        // cada envío se recuerda por separado: el mismo expediente puede volver a llegar
        return { k: exp + '|' + ingreso, exp, num: numExp(exp), nuevo: tds.some(x => x.classList.contains('noleido')) || tr.classList.contains('noleido'),
            remitente: celda(c.rem).split(' - ')[0].trim(), emisor: celda(c.emi), ingreso, fecha: aISO(ingreso), interno: celda(c.int), accion: celda(c.acc) };
    }
    function irBandeja() {
        const m = byId('formMenuPrincipal:menuItemBandejaEntrada');
        if (m) m.click(); else location.href = location.origin + '/exedoc/pages/bandejaEntrada.seam';
    }
    // deja la bandeja cargada en la pestaña «Entrada»; devuelve false si tuvo que cambiar de página
    async function enBandeja(p) {
        if (pagina() !== 'bandeja') {
            if ((p.intentos || 0) >= 3) alto('No logro llegar a la bandeja de entrada. Ábrela tú y pulsa «Reintentar».');
            p.intentos = (p.intentos || 0) + 1; guardarPlan(p); irBandeja();
            await esperar(() => pagina() === 'bandeja', 30000) || lento('La bandeja de entrada no abrió.');
        }
        const tab = await esperar(() => qa('.rich-tab-header').find(t => norm(txt(t)) === 'ENTRADA'), 4000);
        if (tab && /rich-tab-inactive/.test(tab.className)) { tab.click(); await calma(20000); }
        // con un filtro escrito puede no haber filas y aun así estar cargada
        const hay = await esperar(() => filas().length || filtroEscrito(), 25000);
        if (!hay) {
            if (p.recargas) alto('La bandeja de entrada está vacía o no cargó.');
            p.recargas = 1; guardarPlan(p); irBandeja(); await quieto(8000);
            await esperar(() => filas().length, 20000) || lento('La bandeja de entrada está vacía o no cargó.');
        }
        p.intentos = 0; return true;
    }
    const filtroEscrito = () => { const t = tablaBandeja(); return t ? qa('input.rich-filter-input', t).map(i => i.value.trim()).filter(Boolean)[0] || '' : ''; };
    // el SGD filtra por el expediente completo, con la «E»: solo con los números no encuentra nada
    const filtroDe = exp => (/^\d{1,8}\/\d{4}$/.test(exp) ? 'E' : '') + exp;
    async function filtrar(texto) {
        const t = tablaBandeja();
        const inp = await esperar(() => qa('input.rich-filter-input', t).find(i => { const c = i.closest('th,td'); return c && /^EXPEDIENTE$/.test(norm(txt(c))); }) || q1('input.rich-filter-input', t), 15000);
        if (!inp) alto('No encontré el cuadro para filtrar por expediente.');
        poner(inp, texto);
        try { W.sessionStorage.setItem('gc_filtro', texto); } catch (e) { /* nada */ }
        const u = texto.slice(-1) || '\b'; inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, key: texto ? u : 'Backspace', keyCode: u.charCodeAt(0), which: u.charCodeAt(0) }));
        if (!(await calma(30000))) lento('El SGD está lento: la búsqueda no terminó.');
        await quieto(500);
    }
    // borra el filtro que dejó escrito la extensión, para que la bandeja no quede filtrada
    async function quitarFiltro() {
        if (pagina() !== 'bandeja') return;
        let propio = ''; try { propio = W.sessionStorage.getItem('gc_filtro') || ''; } catch (e) { /* nada */ }
        if (propio && filtroEscrito() === propio) { try { await filtrar(''); } catch (e) { /* si el SGD no responde, queda el filtro */ } }
    }
    /* Todo trabajo que termina deja el SGD en la bandeja de entrada («Entrada») y sin el filtro que puso la extensión.
       Es una fase del plan porque cambiar de página recarga el script. Sin «estado» es una descarga de llegadas:
       no deja aviso y, si venía de «Traer», abre ahí la revisión («revisar»). */
    function volver(p, estado, mensaje, revisar) {
        p.fase = 'volver'; p.vueltas = 0; p.fin = { estado, mensaje, revisar: revisar || '' };
        gdel(K_ADJ); soltar(); paso(p, 'Volviendo a la bandeja de entrada');
        return correrVuelta(p);
    }
    async function correrVuelta(p) {
        if (pagina() !== 'bandeja' && (p.vueltas || 0) < 2) {
            p.vueltas = (p.vueltas || 0) + 1; guardarPlan(p);
            if (p.vueltas > 1) location.href = location.origin + '/exedoc/pages/bandejaEntrada.seam'; else irBandeja();     // si el menú no cambió de página, el 2.º intento va directo
            await esperar(() => pagina() === 'bandeja', 30000);
        }
        vigente(p);
        let nota = '';
        if (pagina() === 'bandeja') {
            const tab = await esperar(() => qa('.rich-tab-header').find(t => norm(txt(t)) === 'ENTRADA'), 4000);
            if (tab && /rich-tab-inactive/.test(tab.className)) { tab.click(); await calma(20000); }
            await esperar(() => filas().length || filtroEscrito(), 10000);      // puede no quedar nada en la bandeja
            await quitarFiltro();
        } else nota = ' No pude volver a la bandeja de entrada.';
        vigente(p);
        const fin = p.fin || {};
        if (fin.estado) return terminar(p, fin.estado, fin.mensaje + nota);
        cerrarPlan(); abierto = true; pintar();
        if (fin.revisar) abrirRevision(fin.revisar);
    }
    /* las filas de un expediente en la bandeja, filtrando por él: hay una por cada envío */
    async function filasDe(p, exp) {
        const num = numExp(exp);
        await filtrar(filtroDe(exp)); vigente(p);
        const listo = await esperar(() => { const l = numerosBandeja(); return l.every(n => n.includes(num)) ? { l } : null; }, 20000);
        if (!listo) lento('La bandeja no quedó filtrada por el expediente.');
        const suyas = () => filas().filter(tr => mismoExp(txt(celdaExp(tr) || ''), exp));
        let hay = suyas();
        if (!hay.length) { await quieto(1500); hay = suyas(); }
        return hay;
    }
    /* abre el expediente desde la bandeja. false = no está en la bandeja. «alHallar» recibe lo que dice su fila */
    async function abrir(p, exp, ingreso, alHallar) {
        await enBandeja(p); vigente(p);
        const hay = await filasDe(p, exp);
        if (!hay.length) return false;
        // hay una fila por cada envío y todas abren el mismo expediente: la de ese Ingreso o, si no, la más reciente
        const c = columnas(), cuando = tr => claveFecha(ingresoDe(tr, c));
        const fila = (ingreso && hay.find(tr => ingresoDe(tr, c) === ingreso)) || hay.slice().sort((a, b) => cuando(b).localeCompare(cuando(a)))[0];
        const a = q1('a[title="Ver Expediente"], a[id$=":verExpediente"]', fila); if (!a) alto('La fila no tiene el enlace «Ver expediente».');
        if (alHallar) { const d = datosDe(fila, c); if (d) alHallar(d); }
        vigente(p); p.fase = 'ver'; p.dosPasos = 0; guardarPlan(p); a.click();
        await esperar(() => pagina() === 'ver', 60000) || lento('El SGD no abrió el expediente.');
        return true;
    }

    /* — dentro del expediente — */
    function expedienteDePagina() {
        for (const td of qa('td')) {
            if (/^N ?[O]? ?EXPEDIENTE$/.test(norm(txt(td))) && td.nextElementSibling) { const v = txt(td.nextElementSibling); if (/^E?\d+\/\d{4}$/i.test(v)) return v.toUpperCase(); }
        }
        return '';
    }
    const ESTADOS = /^(CREADO|FIRMADO|RECHAZADO|GUARDADO|VISADO|ENVIADO|ANULADO|EN FIRMA|DESPACHADO)$/;
    /* filas de «Documentos en Trámite», con lo que se pueda reconocer de cada una */
    function documentos() {
        const tabla = qa('table').find(t => /:tableDocumentos$/.test(t.id)) || null;
        // solo las filas de esa tabla: «Antecedentes y Observaciones» usa la misma clase
        let trs = qa('tr.rich-subtable-row', tabla || document).filter(tr => tr.children.length >= 4);
        if (!trs.length && tabla) trs = qa(':scope > tbody > tr', tabla).filter(tr => tr.children.length > 3);
        const t = tabla || (trs[0] && trs[0].closest('table')); if (!t || !trs.length) return null;
        const hdr = qa('thead th', t).map(th => norm(txt(th)));
        const lista = trs.map(tr => {
            const c = [...tr.children].map(td => txt(td));
            const col = frag => { if (hdr.length !== c.length) return -1; return hdr.findIndex(h => h.includes(frag)); };
            const de = (frag, plan) => { const i = col(frag); return i >= 0 ? c[i] : (plan() || ''); };
            const estado = de('ESTADO', () => c.find(x => ESTADOS.test(norm(x))));
            const materia = de('MATERIA', () => c.find(x => /RESPUESTA ID ?\d+/.test(norm(x))));
            const interno = de('INTERNO', () => c.find(x => /^(s\/n|\d{1,7}\/\d{4}( [A-ZÑ .-]+)?)$/i.test(x)));
            const fecha = de('FECHA', () => c.find(x => /^\d{2}[\/-]\d{2}[\/-]\d{4}/.test(x)));
            const emisor = de('EMISOR', () => '');
            return { tr, estado: norm(estado), materia, interno: String(interno).trim(), fecha: aISO(fecha), emisor, ver: qa('a', tr).find(a => a.title === 'Ver archivo') || null };
        });
        lista.sinEmisor = !(hdr.some(h => h.includes('EMISOR')) && lista.some(d => d.emisor));
        return lista;
    }
    const materiaDe = sol => (sol.doc || 'Oficio') + ' respuesta ID' + sol.num + ' ' + sol.nombre;
    const esRespuestaDe = (materia, sol) => new RegExp('RESPUESTA ID ?' + sol.num + '(?!\\d)').test(norm(materia));
    function ultimoComentario() {
        const th = qa('th').find(x => /^OBSERVACION$/.test(norm(txt(x)))); if (!th) return '';
        let mejor = null;
        qa('tbody tr', th.closest('table')).forEach(tr => {
            const c = tr.cells; if (!c || c.length < 2) return;
            const m = txt(c[0]).match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/); if (!m) return;
            const k = +(m[3] + m[2] + m[1] + m[4] + m[5]); if (!mejor || k > mejor.k) mejor = { k, t: txt(c[c.length - 1]) };
        });
        return mejor ? mejor.t : '';
    }
    /* el mismo envío del formulario que hace el icono «Ver archivo»: el SGD devuelve el archivo */
    async function pedirBytes(enlace) {
        const form = enlace.closest('form'); if (!form) alto('No encontré el formulario de los documentos.');
        const p = new URLSearchParams();
        for (const e of form.elements) {
            if (!e.name || e.disabled || ['button', 'submit', 'file', 'image'].includes(e.type)) continue;
            if ((e.type === 'checkbox' || e.type === 'radio') && !e.checked) continue;
            p.append(e.name, e.value);
        }
        p.append(form.id + ':j_idcl', enlace.id);
        const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 60000);
        let r, buf;
        try { r = await fetch(new URL(form.getAttribute('action') || location.href, location.href).href, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: p, signal: ctl.signal }); buf = await r.arrayBuffer(); }
        catch (e) { lento('El SGD no respondió al pedir el archivo.'); } finally { clearTimeout(tm); }
        if (r.status !== 200) lento('El SGD respondió con el código ' + r.status + ' al pedir el archivo.');
        const cd = r.headers.get('content-disposition') || '';
        if (!cd && /text\/html/i.test(r.headers.get('content-type') || '')) lento('El SGD no devolvió el archivo: puede que la sesión haya vencido.');
        let n = ''; const m1 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd), m2 = /filename\s*=\s*"?([^";]+)"?/i.exec(cd);
        try { n = m1 ? decodeURIComponent(m1[1]) : (m2 ? m2[1] : ''); } catch (e) { n = m2 ? m2[1] : ''; }
        return { bytes: new Uint8Array(buf), nombre: n.trim().replace(/[\\/:*?"<>|]/g, '_') };
    }
    const esPdf = u => u.length > 4 && String.fromCharCode(u[0], u[1], u[2], u[3]) === '%PDF';
    async function pedirPdf(enlace) {
        const a = await pedirBytes(enlace);
        if (!esPdf(a.bytes)) alto('El SGD no devolvió un PDF.');
        if (a.bytes.length > MAXIMO) alto('El PDF pesa demasiado para guardar la copia.');
        return { base64: aBase64(a.bytes), nombre: a.nombre };
    }

    /* — archivos que sirven: PDF, Word o imagen. La solicitud suele venir dentro de un correo de Outlook (.msg) — */
    const MAXIMO = 8 * 1024 * 1024;
    /* lector del formato de los .msg (y de los .doc antiguos): un pequeño sistema de archivos dentro de un archivo */
    function leerOle(u) {
        const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), u16 = o => dv.getUint16(o, true), u32 = o => dv.getUint32(o, true);
        const SS = 1 << u16(30), MS = 1 << u16(32), FIN = 0xFFFFFFFA, sec = n => (n + 1) * SS;
        const difat = []; for (let i = 0; i < 109; i++) difat.push(u32(76 + i * 4));
        for (let d = u32(68), i = 0; i < u32(72) && d < FIN; i++) { for (let j = 0; j < SS / 4 - 1; j++) difat.push(u32(sec(d) + j * 4)); d = u32(sec(d) + SS - 4); }
        const fat = []; difat.slice(0, u32(44)).forEach(x => { if (x < FIN) for (let j = 0; j < SS / 4; j++) fat.push(u32(sec(x) + j * 4)); });
        const cadena = (x, tabla) => { const r = []; while (x < FIN && r.length <= tabla.length) { r.push(x); x = tabla[x]; } return r; };
        const juntar = (trozos, largo) => {
            let suma = 0; trozos.forEach(x => { suma += x.length; });
            const out = new Uint8Array(largo === undefined ? suma : largo);
            let o = 0; for (const t of trozos) { if (o >= out.length) break; out.set(t.subarray(0, out.length - o), o); o += t.length; }
            return out;
        };
        const grande = (ini, largo) => juntar(cadena(ini, fat).map(n => u.subarray(sec(n), sec(n) + SS)), largo);
        const dir = grande(u32(48)), ev = new DataView(dir.buffer), entradas = [];
        for (let o = 0; o + 128 <= dir.length; o += 128) {
            let nombre = ''; for (let i = 0; i < ev.getUint16(o + 64, true) - 2; i += 2) nombre += String.fromCharCode(ev.getUint16(o + i, true));
            entradas.push({ nombre, izq: ev.getUint32(o + 68, true), der: ev.getUint32(o + 72, true), hijo: ev.getUint32(o + 76, true), ini: ev.getUint32(o + 116, true), largo: ev.getUint32(o + 120, true) });
        }
        const raiz = entradas[0]; if (!raiz) throw new Error('vacío');
        const corte = u32(56), mini = grande(raiz.ini, raiz.largo), miniFat = [];
        cadena(u32(60), fat).forEach(x => { for (let j = 0; j < SS / 4; j++) miniFat.push(u32(sec(x) + j * 4)); });
        const datos = e => (e.largo < corte ? juntar(cadena(e.ini, miniFat).map(n => mini.subarray(n * MS, (n + 1) * MS)), e.largo) : grande(e.ini, e.largo));
        const hijos = e => {
            const r = {}, vistos = {}, pila = [e.hijo];
            while (pila.length) { const i = pila.pop(); if (i >= entradas.length || vistos[i]) continue; vistos[i] = 1; const x = entradas[i]; r[x.nombre.toUpperCase()] = x; pila.push(x.izq, x.der); }
            return r;
        };
        return { raiz, hijos, datos };
    }
    function adjuntosDeCorreo(ole, carpeta, nivel) {
        const out = [], arriba = ole.hijos(carpeta);
        const texto = (h, id) => {
            const w = h['__SUBSTG1.0_' + id + '001F'], a = h['__SUBSTG1.0_' + id + '001E'];
            if (!w && !a) return '';
            const b = ole.datos(w || a); let s = '';
            for (let i = 0; i < b.length; i += w ? 2 : 1) s += String.fromCharCode(w ? b[i] | (b[i + 1] << 8) : b[i]);
            return s.replace(/\0+$/, '').trim();
        };
        Object.keys(arriba).filter(n => n.indexOf('__ATTACH_VERSION1.0_') === 0).sort().forEach(n => {
            const h = ole.hijos(arriba[n]), dentro = h['__SUBSTG1.0_3701000D'];
            if (dentro) { if (nivel < 3) out.push(...adjuntosDeCorreo(ole, dentro, nivel + 1)); return; }   // un correo adjunto dentro del correo
            const d = h['__SUBSTG1.0_37010102']; if (!d) return;
            out.push({ nombre: texto(h, '3707') || texto(h, '3704') || texto(h, '3001') || 'adjunto', bytes: ole.datos(d), enElTexto: !!texto(h, '3712') });
        });
        return out;
    }
    const esOle = u => u.length > 512 && u[0] === 0xD0 && u[1] === 0xCF && u[2] === 0x11 && u[3] === 0xE0;
    function tipoDe(u) {
        if (esPdf(u)) return 'pdf';
        if (u[0] === 0xFF && u[1] === 0xD8 && u[2] === 0xFF) return 'jpg';
        if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4E && u[3] === 0x47) return 'png';
        if (u[0] === 0x50 && u[1] === 0x4B && u[2] === 3 && u[3] === 4) {          // zip: solo es Word si trae el documento dentro
            const marca = 'word/document.xml';
            for (let i = Math.max(0, u.length - 1000000); i <= u.length - marca.length; i++) {
                let j = 0; while (j < marca.length && u[i + j] === marca.charCodeAt(j)) j++;
                if (j === marca.length) return 'docx';
            }
            return '';
        }
        if (esOle(u)) { try { const o = leerOle(u), h = o.hijos(o.raiz); if (h['__PROPERTIES_VERSION1.0']) return 'msg'; if (h.WORDDOCUMENT) return 'doc'; } catch (e) { /* no se reconoce */ } }
        return '';
    }
    function conExtension(nombre, tipo) {
        const n = String(nombre || '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'documento';
        return !tipo || (tipo === 'jpg' ? /\.jpe?g$/i : new RegExp('\\.' + tipo + '$', 'i')).test(n) ? n : n + '.' + tipo;
    }
    /* lo que trae un archivo del SGD: él mismo o, si es un correo, sus adjuntos */
    function abrirArchivo(a) {
        const tipo = tipoDe(a.bytes);
        if (tipo !== 'msg') return { correo: false, partes: [{ nombre: conExtension(a.nombre, tipo), tipo, bytes: a.bytes, enElTexto: false }] };
        let l = [];
        try { const o = leerOle(a.bytes); l = adjuntosDeCorreo(o, o.raiz, 0); } catch (e) { caso('tipo', 'No pude abrir el correo que trae el expediente.'); }
        return { correo: true, partes: l.map(x => { let t = tipoDe(x.bytes); if (t === 'msg') t = ''; return { nombre: conExtension(x.nombre, t), tipo: t, bytes: x.bytes, enElTexto: x.enElTexto }; }) };
    }
    const sirve = x => !!x.tipo && x.bytes.length <= MAXIMO;
    // las imágenes metidas en el texto de un correo suelen ser el logo de la firma
    const esAdorno = x => x.enElTexto && (x.tipo === 'jpg' || x.tipo === 'png');
    const paraCopia = x => ({ nombre: x.nombre, base64: aBase64(x.bytes) });
    const peso = n => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

    /* — 1. lo que llegó: se descarga, se revisa y recién ahí se envía a Gestión — */
    function emisorCoincide(emisor, lista) { const t = ' ' + norm(emisor) + ' '; return lista.some(n => { const w = norm(n).split(' ').filter(Boolean); return w.length && w.every(x => t.includes(' ' + x + ' ')); }); }
    // viene de fuera del ministerio: el SGD muestra «NOMBRE - CARGO - UNIDAD» solo en la gente de dentro
    const deAfuera = emisor => !!emisor && !/\s-\s/.test(emisor);
    const paraGestion = (f, lista) => emisorCoincide(f.remitente, lista);   // entra por el «Remitente»; el «Emisor» no decide
    const esRespuestaNuestra = d => /RESPUESTA ID ?\d+/.test(norm(d.materia));
    // los documentos que vinieron de fuera, del más nuevo al más antiguo
    const deFuera = docs => docs.map((d, i) => ({ d, i })).filter(x => x.d.ver && deAfuera(x.d.emisor) && !esRespuestaNuestra(x.d))
        .sort((a, b) => (b.d.fecha || '').localeCompare(a.d.fecha || '') || b.i - a.i).map(x => x.d);

    /* la solicitud del expediente abierto: todos los archivos que vinieron de fuera y cuáles quedan marcados */
    async function traerSolicitud(p) {
        const docs = await esperar(documentos, 20000); if (!docs) lento('No encontré «Documentos en Trámite».');
        if (docs.sinEmisor) alto('No pude leer la columna «Emisor» de «Documentos en Trámite».');
        let fuera = deFuera(docs);
        // una solicitud nacida en el ministerio ya ingresada: su documento es el «Original» del expediente
        if (!fuera.length && p.paraGuardar) fuera = docs.filter(d => d.ver && txt(d.tr.children[0]).toUpperCase() === 'ORIGINAL').slice(0, 1);
        if (!fuera.length && p.paraGuardar) fuera = docs.filter(d => d.ver && !esRespuestaNuestra(d)).reverse().slice(0, 1);
        if (!fuera.length) caso('sin', 'En «Documentos en Trámite» no hay ningún documento con archivo que venga de fuera del ministerio.');
        const todos = []; let fallo = null;
        for (let n = 0; n < fuera.length; n++) {
            try {
                const r = abrirArchivo(await pedirBytes(fuera[n].ver)); vigente(p);
                r.partes.forEach(x => { x.doc = n; todos.push(x); });
            } catch (e) { if (!(e instanceof Caso)) throw e; fallo = e; }
        }
        if (!todos.length) { if (fallo) throw fallo; caso('sin', 'El correo no trae archivos adjuntos: la solicitud no viene.'); }
        const principales = todos.filter(x => sirve(x) && !esAdorno(x)), primero = principales.length ? principales[0].doc : -1;   // queda marcado lo del documento más nuevo
        let marcas = 0;
        return { todos, marcados: todos.map(x => sirve(x) && !esAdorno(x) && x.doc === primero && ++marcas <= TOPE_WEB),
            problema: !todos.some(x => x.tipo) ? 'tipo' : !todos.some(sirve) ? 'peso' : '' };
    }

    const filaPara = (c, archivos) => ({ expediente: c.exp, remitente: c.remitente, fecha: c.fecha, ingreso: c.ingreso, manual: !!c.manual,
        archivo: archivos.length ? archivos[0].nombre + (archivos.length > 1 ? ' y ' + (archivos.length - 1) + ' más' : '') : '' });
    const TOPE_WEB = 9;                                 // la web recibe el principal y hasta 8 anexos
    const PROBLEMA_TEXTO = { tipo: 'Es otro tipo de archivo (no es PDF, Word ni imagen).', peso: 'Pesa más de 8 MB: no cabe la copia.' };

    /* lo descargado: la lista queda en Tampermonkey y los archivos en el navegador (IndexedDB), que no se carga en cada página */
    const BD = 'gc_gestion';
    let bdAbierta = null;
    function abrirBD() {
        return bdAbierta || (bdAbierta = new Promise((ok, no) => {
            const r = indexedDB.open(BD, 1);
            r.onupgradeneeded = () => r.result.createObjectStore('archivos');
            r.onsuccess = () => ok(r.result);
            r.onerror = () => { bdAbierta = null; no(r.error); };
        }));
    }
    const enBD = (modo, fn) => abrirBD().then(bd => new Promise((ok, no) => {
        const tx = bd.transaction('archivos', modo), r = fn(tx.objectStore('archivos'));
        tx.oncomplete = () => ok(r && r.result);
        tx.onerror = tx.onabort = () => no(tx.error);
    }));
    const guardarArchivo = (clave, bytes) => enBD('readwrite', t => t.put(bytes, clave));
    const leerArchivo = clave => enBD('readonly', t => t.get(clave));
    const borrarArchivos = x => enBD('readwrite', t => { x.archivos.forEach((a, i) => t.delete(x.id + '|' + i)); });   // las claves van de 0 a n-1, en cualquier orden
    /* — carpeta de red donde se guardan los firmados: se elige una vez por computador y queda en el navegador (el permiso lo vuelve a pedir una vez por sesión) — */
    const CLAVE_CARPETA = 'carpeta-firmados', OPC_CARPETA = { mode: 'readwrite' };
    let carp = { estado: 'cargando', nombre: '' };          // sin · permiso · ok · nosoporta
    const hayApiCarpeta = () => typeof W.showDirectoryPicker === 'function';
    const carpetaGuardada = () => leerArchivo(CLAVE_CARPETA).then(h => (h && h.kind === 'directory' ? h : null), () => null);
    async function revisarCarpeta() {
        let n = { estado: 'nosoporta', nombre: '' };
        if (hayApiCarpeta()) {
            const h = await carpetaGuardada();
            if (!h) n = { estado: 'sin', nombre: '' };
            else { let q = 'prompt'; try { q = await h.queryPermission(OPC_CARPETA); } catch (e) { /* queda sin permiso */ } n = { estado: q === 'granted' ? 'ok' : 'permiso', nombre: h.name }; }
        }
        if (n.estado !== carp.estado || n.nombre !== carp.nombre) { carp = n; pintar(); }
    }
    // el navegador solo deja elegir carpeta con un clic: este se llama directamente desde el botón
    async function elegirCarpeta() {
        try { const h = await W.showDirectoryPicker(OPC_CARPETA); await guardarArchivo(CLAVE_CARPETA, h); }
        catch (e) { if (!e || e.name !== 'AbortError') aviso('No se pudo elegir la carpeta' + (e && e.message ? ': ' + e.message : '.')); }
        await revisarCarpeta();
    }
    async function darPermisoCarpeta() {
        const h = await carpetaGuardada(); if (!h) return elegirCarpeta();
        try { if ((await h.requestPermission(OPC_CARPETA)) !== 'granted') aviso('Sin el permiso no se pueden guardar los firmados en la carpeta.'); } catch (e) { aviso('No se pudo pedir el permiso: ' + (e && e.message ? e.message : '')); }
        await revisarCarpeta();
    }
    const mismaCarpeta = (a, b) => !a || !b || norm(a) === norm(b);
    const limpioNombre = t => String(t || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    /* escribe el PDF firmado en <carpeta>\<año>\Oficios y REX\ con el mismo nombre que le pone la web.
       Devuelve { ok, archivo } o { ok: false, motivo }: sin · permiso · otra · anio · error · nosoporta */
    async function guardarFirmado(origen, sol, base64) {
        // si algo falla o se demora (la carpeta de red puede no responder), se sigue sin guardar y la web lo guarda
        let t; const limite = new Promise(r => { t = setTimeout(() => r({ ok: false, motivo: 'error', detalle: 'la carpeta no respondió' }), 40000); });
        try { return await Promise.race([guardarFirmado1(origen, sol, base64), limite]); }
        catch (e) { return { ok: false, motivo: 'error', detalle: e && e.message }; }
        finally { clearTimeout(t); }
    }
    async function guardarFirmado1(origen, sol, base64) {
        if (!hayApiCarpeta()) return { ok: false, motivo: 'nosoporta' };
        const h = await carpetaGuardada(); if (!h) return { ok: false, motivo: 'sin' };
        const web = (estadoDe(origen) || {}).carpeta;
        if (!mismaCarpeta(h.name, web)) return { ok: false, motivo: 'otra' };
        let q = 'prompt'; try { q = await h.queryPermission(OPC_CARPETA); } catch (e) { /* sin permiso */ }
        if (q !== 'granted') return { ok: false, motivo: 'permiso' };
        const anio = String(sol.anio || anioExp(sol.exp)); if (!/^\d{4}$/.test(anio)) return { ok: false, motivo: 'anio' };
        const archivo = 'ID' + sol.num + ' E' + numExp(sol.expediente) + ' ' + limpioNombre(sol.nombre) + '.pdf', bytes = deBase64(base64);
        try {
            const d1 = await h.getDirectoryHandle(anio, { create: true }), d2 = await d1.getDirectoryHandle('Oficios y REX', { create: true });
            const f = await d2.getFileHandle(archivo, { create: true }), w = await f.createWritable();
            await w.write(bytes); await w.close();
            if ((await f.getFile()).size !== bytes.length) return { ok: false, motivo: 'error' };
            return { ok: true, archivo };
        } catch (e) { return { ok: false, motivo: 'error', detalle: e && e.message }; }
    }
    // lo descargado con una versión anterior no traía la clave ni las marcas de lectura
    const leerCola = () => (gget(K_COLA, []) || []).map(x => { (x.archivos || []).forEach((a, i) => { if (a.k === undefined) a.k = i; if (a.leer === undefined) a.leer = i === x.principal; }); return x; });
    // los que se unen en un solo PDF: los marcados que son PDF o imagen (un Word va aparte)
    const unible = a => !!a.tipo && ['pdf', 'jpg', 'png'].includes(a.tipo) && a.peso <= MAXIMO;
    const unidos = x => x.archivos.filter(a => a.va && unible(a));
    // lo que no va a la web, no se lee
    function limpiarLectura(x) { x.archivos.forEach(a => { if (!a.va || !unible(a)) { a.leer = false; a.fuera = []; } }); }
    // de partida la IA lee al menos uno de los que van, con todas sus hojas; después la persona elige
    function asegurarLectura(x) {
        limpiarLectura(x);
        const u = unidos(x); if (u.length && !u.some(a => a.leer)) { u[0].leer = true; u[0].fuera = []; }
    }
    // `fuera` son las hojas (desde 0) de un archivo «Leer» que no se leen; `hojas`, cuántas tiene (si ya se dibujaron)
    const hojasQueLee = a => (a.leer ? (a.hojas ? a.hojas - (a.fuera || []).length : 1) : 0);
    const totalHojas = l => { let n = 0; l.forEach(a => { n += a.hojas || 0; }); return n; };
    const totalLeidas = l => { let n = 0; l.forEach(a => { n += hojasQueLee(a); }); return n; };
    const guardarCola = l => gset(K_COLA, l);
    // para mostrar: solo lo descargado por esta cuenta del SGD (se escribe siempre sobre la cola completa)
    const esMio = x => !x.u || x.u === yoSgd();
    const miCola = () => leerCola().filter(esMio);
    const porRevisarCola = () => miCola().filter(x => x.estado === 'revisar');

    /* deja un expediente descargado en la cola; si ya estaba sin revisar, se reemplaza */
    async function encolar(p, c, r, problema, texto) {
        const id = nuevaClave(), partes = r ? r.todos : [], archivos = [];
        for (let i = 0; i < partes.length; i++) {
            await guardarArchivo(id + '|' + i, partes[i].bytes.slice());
            archivos.push({ nombre: partes[i].nombre, tipo: partes[i].tipo, peso: partes[i].bytes.length, va: !!r.marcados[i], k: i, leer: false });
        }
        const l = leerCola(), viejos = l.filter(x => mismoExp(x.exp, c.exp) && !!x.guardar === !!c.guardar && (x.estado === 'revisar' || x.estado === 'no'));   // si se trae de nuevo, se reemplaza
        // lo que se baja para su carpeta no marca como visto ningún envío de la bandeja
        const claves = c.guardar ? [c.k0] : [...new Set([c.k0, c.k].concat(c.otras || [], ...viejos.map(x => x.claves)).filter(Boolean))];
        // si la nueva descarga falla y la anterior había traído el documento, se conserva la anterior
        const bueno = problema && viejos.find(x => !x.problema);
        if (bueno) { bueno.claves = claves; bueno.estado = 'revisar'; guardarCola(l); if (archivos.length) borrarArchivos({ id, archivos }).catch(() => {}); return bueno.id; }
        viejos.forEach(x => { borrarArchivos(x).catch(() => {}); });
        const nuevo = { id, claves, origen: p.origen, u: yoSgd(), exp: c.exp, num: c.num, remitente: c.remitente, ingreso: c.ingreso, fecha: c.fecha, manual: !!c.manual,
            estado: 'revisar', problema, texto, archivos, ts: Date.now() };
        if (c.guardar) nuevo.guardar = c.guardar; else asegurarLectura(nuevo);      // de partida la lee la IA el primer archivo marcado
        if (!guardarCola(l.filter(x => !viejos.includes(x)).concat(nuevo))) throw new Error('cola');
        return id;
    }

    /* lo ya resuelto no se vuelve a ofrecer; lo demás queda pendiente aunque se cambie de hoja o se abra a mano */
    const resueltos = () => gget(K_AVISADOS, {}) || {};
    const descargados = () => { const m = {}; leerCola().forEach(x => { x.claves.forEach(k => { m[k] = 1; }); }); return m; };
    /* quién está conectado al SGD. Lo que se vio en la bandeja de otra cuenta no se le ofrece a esta */
    function yoSgd() {
        const u = quien().usuario;
        if (u && u !== gget(K_USUARIO, '')) gset(K_USUARIO, u);
        return u || gget(K_USUARIO, '');
    }
    const pendientes = () => { const a = resueltos(), d = descargados(), yo = yoSgd(); return ((gget(K_NUEVOS, null) || {}).lista || []).filter(c => c.k && c.u === yo && !a[c.k] && !d[c.k]); };
    function decidir(lista) {
        const a = resueltos(), ahora = Date.now();
        Object.keys(a).forEach(k => { if (ahora - a[k] > 90 * 86400000) delete a[k]; });
        lista.forEach(c => { [c.k].concat(c.otras || []).forEach(k => { a[k] = ahora; }); }); gset(K_AVISADOS, a);
        const n = gget(K_NUEVOS, null); if (n) { n.lista = (n.lista || []).filter(c => c.k && !a[c.k]); gset(K_NUEVOS, n); }
    }
    function sumar(halladas, masHojas, leida) {
        const a = resueltos(), d = descargados(), l = pendientes(), en = {}; l.forEach((c, i) => { en[c.exp] = i; });
        halladas.forEach(f => {
            if (a[f.k] || d[f.k]) return;
            // un expediente con varios envíos sin leer cuenta una vez: queda el más reciente y los otros se resuelven con él
            const c = { k: f.k, exp: f.exp, num: f.num, remitente: f.remitente, ingreso: f.ingreso, fecha: f.fecha, otras: [] }, i = en[f.exp];
            if (i === undefined) {
                // uno agregado a mano que resulta estar sin leer queda con los datos de su fila
                const m = l.findIndex(x => x.manual && !x.remitente && mismoExp(x.exp, f.exp));
                if (m >= 0) { c.otras = [l[m].k].concat(l[m].otras || []); l[m] = c; en[f.exp] = m; return; }
                en[f.exp] = l.length; l.push(c); return;
            }
            const v = l[i], otras = (v.otras || []).filter(k => k !== f.k);
            if (v.k === f.k) return;
            if (claveFecha(f.ingreso) > claveFecha(v.ingreso)) { c.otras = otras.concat(v.k); l[i] = c; } else v.otras = otras.concat(f.k);
        });
        const antes = gget(K_NUEVOS, null) || {}, yo = yoSgd();
        // lo de otras cuentas se conserva aparte; lo anotado sin dueño (versiones anteriores) se descarta
        const ajenos = (antes.lista || []).filter(c => c.u && c.u !== yo);
        const rev = Math.max(antes.revU === yo ? antes.rev || 0 : 0, leida || Date.now());
        gset(K_NUEVOS, { lista: ajenos.concat(l.slice(-300).map(c => Object.assign(c, { u: yo }))), ts: Date.now(), masHojas: masHojas === undefined ? !!antes.masHojas : masHojas, rev, revU: yo });
    }
    function anotar(origen, lista) {
        if (!aLaWeb(origen, { t: 'llegadas', filas: lista.map(c => filaPara(c, [])) })) return false;
        decidir(lista); return true;
    }
    const hayOtraHoja = () => qa('.rich-datascr-button').some(b => txt(b) === '»' && !/dsbld/.test(b.className));
    const enPrimeraHoja = () => { const a = qa('.rich-datascr-act').find(visible); return !a || txt(a) === '1'; };
    async function cambiarHoja(boton) {
        const antes = datosFilas().map(f => f.k).join(); boton.click();
        await esperar(() => { const n = datosFilas().map(f => f.k).join(); return n && n !== antes; }, 60000) || lento('La hoja de la bandeja no cargó.');
        await calma(20000);
    }
    async function revisarHojas(p, remitentes) {
        paso(p, 'Revisando la bandeja de entrada');
        await enBandeja(p); vigente(p);
        const f = filtroEscrito();
        if (f) {
            let propio = ''; try { propio = W.sessionStorage.getItem('gc_filtro') || ''; } catch (e) { /* nada */ }
            if (f !== propio) alto('La bandeja tiene un filtro escrito. Bórralo y pulsa «Reintentar».');
            await filtrar(''); vigente(p);
        }
        const primera = !enPrimeraHoja() && qa('.rich-datascr-button').find(b => txt(b) === '«' && !/dsbld/.test(b.className));
        if (primera) { await cambiarHoja(primera); vigente(p); }
        const halladas = [];
        for (let hoja = 1; hoja <= 20; hoja++) {
            const c = columnas(); if (!c || c.rem < 0 || c.emi < 0) alto('No encontré las columnas «Remitente» y «Emisor» de la bandeja.');
            const l = datosFilas();
            l.forEach(x => { if (x.nuevo && paraGestion(x, remitentes)) halladas.push(x); });
            diagnosticarFilas(l); try { capturar(); } catch (e) { /* nada */ }
            // solo si la hoja viene completa de no leídos puede haber más en la siguiente
            if (!l.length || !l.every(x => x.nuevo)) break;
            const sig = qa('.rich-datascr-button').find(b => txt(b) === '»' && !/dsbld/.test(b.className)); if (!sig) break;
            await cambiarHoja(sig); vigente(p);
        }
        sumar(halladas, false);
    }
    async function correrLlegadas(p) {
        const remitentes = ((estadoDe(p.origen) || {}).sgd || {}).remitentes || [];
        if (p.fase === 'recargar') {
            // «Actualizar»: la bandeja se carga de nuevo y el plan sigue en la página nueva
            p.actualizar = true; p.fase = 'buscar'; paso(p, 'Actualizando la bandeja');
            location.href = location.origin + '/exedoc/pages/bandejaEntrada.seam'; return;
        }
        if (p.fase === 'buscar') {
            if (!remitentes.length) alto('Todavía no hay remitentes. Agrégalos en la web, en «Extensión del SGD», y vuelve a intentarlo.');
            await revisarHojas(p, remitentes);
            if (p.actualizar) return cerrarPlan(true);          // solo cuenta de nuevo: no abre nada ni avisa a la web
            if (!pendientes().length) { aLaWeb(p.origen, { t: 'llegadas', filas: [] }); p.cand = []; return volver(p, '', ''); }
            cerrarPlan(); abierto = true; return pintar();       // quedan a la vista en el panel, para descargarlos o elegir cuáles
        }
        // solo se descarga: a Gestión no va nada hasta que la persona lo revise y pulse «Enviar»
        while (p.i < p.cand.length) {
            const c = p.cand[p.i];
            let r = null, problema = '', texto = '';
            c.k0 = c.k0 || c.k;
            try {
                if (p.fase !== 'ver') {
                    paso(p, 'Abriendo ' + c.exp);
                    // lo pedido a mano solo trae el número: el resto se toma de su fila
                    const completar = c.manual ? d => Object.assign(c, { k: d.k, exp: d.exp, remitente: d.remitente, ingreso: d.ingreso, fecha: d.fecha }) : null;
                    if (!(await abrir(p, c.exp, c.ingreso, completar))) caso('no_esta', 'No está en tu bandeja «Entrada»: puede que alguien lo haya derivado o despachado.');
                }
                vigente(p);
                const e = await esperar(expedienteDePagina, 30000);
                if (!e || !mismoExp(e, c.exp)) alto('El expediente abierto no es ' + c.exp + '.');
                paso(p, 'Copiando los documentos de ' + c.exp);
                await esperar(documentos, 20000); try { capturar(); } catch (x) { /* nada */ }
                r = await traerSolicitud(p); vigente(p);
                problema = r.problema; texto = PROBLEMA_TEXTO[problema] || '';
                const marcados = r.todos.filter((x, i) => r.marcados[i]).map(x => x.nombre);
                anotarCaso('solicitud', c.exp, c.ingreso, datosDelExpediente(), 'Descargó «' + r.todos.map(x => x.nombre).join('», «') + '»; dejó marcado: ' + (marcados.join(', ') || 'ninguno'));
            } catch (err) {
                if (!(err instanceof Caso)) throw err;
                problema = err.motivo; texto = err.message;
                if (problema === 'sin') anotarCaso('falta', c.exp, c.ingreso, datosDelExpediente(), 'Avisó que no trae la solicitud: ' + err.message);
                evento('sin_documento', { expediente: c.exp, motivo: problema, texto });
            }
            // lo que solo le falta la carpeta y ya no está en la bandeja no pasa a revisión: queda marcado en la lista
            if (p.paraGuardar && problema === 'no_esta') { anotarSinBandeja(p.origen, c.guardar.id, true); p.i++; p.fase = 'bajar'; p.intentos = 0; p.recargas = 0; guardarPlan(p); continue; }
            if (p.abrirAl && problema === 'no_esta') return volver(p, 'aviso', c.exp + ' no está en tu bandeja «Entrada».');
            let id = '';
            try { id = await encolar(p, c, r, problema, texto); } catch (err) { alto('No se pudo guardar el documento en este computador.'); }
            vigente(p);
            p.ultimo = id; p.i++; p.fase = 'bajar'; p.intentos = 0; p.recargas = 0; guardarPlan(p);
        }
        evento('termino', { tarea: p.tipo, resultado: 'listo', descargados: p.cand.length });
        if (p.paraGuardar) return p.ultimo ? volver(p, '', '', p.ultimo) : volver(p, 'aviso', 'Ninguno está en tu bandeja de entrada: adjúntalos en la web.');
        return volver(p, '', '', p.abrirAl ? p.ultimo : '');
    }

    // el envío más reciente de cada expediente
    function ultimas(l) {
        const u = {}; l.forEach(f => { if (!u[f.exp] || claveFecha(f.ingreso) > claveFecha(u[f.exp].ingreso)) u[f.exp] = f; });
        return Object.keys(u).map(k => u[k]);
    }
    /* — 1b. al abrir la bandeja se mira sola la hoja visible: solo se lee la página, sin pulsar nada ni consultar servidores — */
    function revisarBandeja() {
        if (pagina() !== 'bandeja') return;
        const e = estadoDe(gget(K_ORIGEN, '')), t = tablaBandeja(); if (!e || !t) return;
        const tab = qa('.rich-tab-header').find(x => norm(txt(x)) === 'ENTRADA');
        if (tab && /rich-tab-inactive/.test(tab.className)) return;                       // otra pestaña de la bandeja
        if (filtroEscrito()) return;                                                      // con un filtro escrito la hoja no dice todo
        const l = datosFilas(); if (!l.length) return;
        if (e.receptor) {
            const rem = (e.sgd || {}).remitentes || [];
            sumar(l.filter(f => f.nuevo && paraGestion(f, rem)), enPrimeraHoja() ? l.every(f => f.nuevo) && hayOtraHoja() : undefined, CARGADA);
        }
        const ultima = ultimas(l), suya = s => ultima.find(f => mismoExp(expDe(s), f.exp));
        gset(K_VOLVIO, (e.porFirma || []).filter(suya).map(s => ({ id: s.id, t: comoVolvio(suya(s)) })));
        diagnosticarFilas(l);
        pintar();
    }

    /* ═══════════════ Diagnóstico ═══════════════
     * Anota lo que la extensión ve y hace, solo en este computador. No abre páginas ni consulta nada extra:
     * copia las tablas de las pantallas del SGD que la persona (o la extensión) ya tiene abiertas. */
    const CASOS = [['A', 'A. Solicitud nueva'], ['solicitud', 'Solicitud: qué archivo tomó'], ['firmado', 'C. Volvió firmado'], ['rechazado', 'C. Volvió rechazado'], ['respondido', 'Respondido (solo comentario)'], ['falta', 'Falta la solicitud']];
    const NOMBRE_CASO = k => (CASOS.find(c => c[0] === k) || [k, k])[1];
    const TOPE = { filas: 8000, pantallas: 300, texto: 10000, eventos: 1500, revisar: 600, omitidos: 600 };
    const leerDatos = () => Object.assign({ tablas: {}, pantallas: {}, eventos: [], descartado: 0 }, gget(K_DATOS, {}));
    const leerDiag = () => Object.assign({ casos: {}, revisar: {}, omitidos: {} }, gget(K_DIAG, {}));
    // solo lo junta y lo ve quien administra: a los demás no les ocupa espacio ni les frena el SGD
    const soyAdmin = () => !!(estadoDe(gget(K_ORIGEN, '')) || {}).admin;
    const resumen = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + s.length.toString(36); };
    function quien() {
        const m = /Usuario conectado:\s*([^|\n]+?)\s*\|\s*Cargo:\s*([^|\n]+?)\s*(?:\||Desconectar|\n|$)/i.exec((document.body && document.body.innerText) || '');
        return m ? { usuario: m[1].trim(), cargo: m[2].trim() } : { usuario: '', cargo: '' };
    }
    function expedienteEnPantalla() {
        const m = /Seguimiento Expediente N\S*\s*(E?\d+\/\d{4})/i.exec((document.body && document.body.innerText) || '');
        return m ? m[1].toUpperCase() : pagina() === 'ver' ? expedienteDePagina() : '';
    }
    /* lo que una fila dice sin texto: clase, iconos y enlaces con título */
    const marcasDe = tr => [...new Set([].concat(
        tr.classList.contains('noleido') || tr.querySelector('.noleido') ? ['noleido'] : [],
        qa('img', tr).map(i => i.title || i.alt || (i.getAttribute('src') || '').split('/').pop().split('?')[0]),
        qa('a[title], span[title]', tr).map(a => a.title)).filter(Boolean))];
    function capturar() {
        if (!soyAdmin() || !document.body || sinSesion()) return;                     // nunca la pantalla de ingreso
        const yo = quien(), exp = expedienteEnPantalla(), pag = (location.pathname.split('/').pop() || '').replace('.seam', ''), ahora = Date.now();
        const pestana = qa('.rich-tab-header.rich-tab-active').filter(visible).map(x => txt(x)).join(' / ');
        const datos = leerDatos(); let cambio = false;
        qa('table').filter(t => visible(t) && !/calendar/i.test(t.id || '') && t.querySelector(':scope > thead th')).forEach(t => {
            const columnas = qa(':scope > thead > tr', t).map(tr => [...tr.children].map(c => txt(c))).filter(f => f.some(Boolean));
            const filasT = qa(':scope > tbody > tr', t).map(tr => ({ v: [...tr.children].map(c => txt(c)), m: marcasDe(tr) })).filter(f => f.v.length >= 2 && f.v.some(Boolean));
            if (!columnas.length || !filasT.length) return;
            const esBandeja = /expedienteList$/.test(t.id || '');
            const clave = resumen([yo.usuario, pag, pestana, esBandeja ? '' : exp, JSON.stringify(columnas)].join('|'));
            const g = datos.tablas[clave] || (datos.tablas[clave] = { usuario: yo.usuario, cargo: yo.cargo, pagina: pag, pestana, expediente: esBandeja ? '' : exp, tabla: t.id || '', columnas, filas: {} });
            filasT.forEach((f, n) => {
                const firma = resumen(JSON.stringify([f.v, f.m])), x = g.filas[firma];   // si la fila cambia, queda una versión nueva y la anterior no se pierde
                if (!x) { g.filas[firma] = { v: f.v, m: f.m, n, de: filasT.length, primera: ahora, ultima: ahora }; cambio = true; }
                else if (x.n !== n || x.de !== filasT.length || ahora - x.ultima > 60000) { x.n = n; x.de = filasT.length; x.ultima = ahora; cambio = true; }
            });
        });
        // del expediente y su seguimiento se guarda además el texto completo de la pantalla
        if (exp) {
            const texto = document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, TOPE.texto), clave = resumen([yo.usuario, exp, pag, texto].join('|'));
            if (!datos.pantallas[clave]) { datos.pantallas[clave] = { usuario: yo.usuario, expediente: exp, pagina: pag, texto, ts: ahora }; cambio = true; }
        }
        if (cambio) { recortar(datos); gset(K_DATOS, datos); }
    }
    function recortar(datos) {
        const pantallas = Object.keys(datos.pantallas).sort((a, b) => datos.pantallas[a].ts - datos.pantallas[b].ts);
        pantallas.slice(0, Math.max(0, pantallas.length - TOPE.pantallas)).forEach(k => { delete datos.pantallas[k]; datos.descartado++; });
        const todas = [];
        Object.keys(datos.tablas).forEach(t => Object.keys(datos.tablas[t].filas).forEach(f => todas.push({ t, f, u: datos.tablas[t].filas[f].ultima })));
        todas.sort((a, b) => a.u - b.u).slice(0, Math.max(0, todas.length - TOPE.filas)).forEach(x => {
            delete datos.tablas[x.t].filas[x.f]; datos.descartado++;
            if (!Object.keys(datos.tablas[x.t].filas).length) delete datos.tablas[x.t];
        });
    }
    function evento(que, detalle) {
        try {
            if (!soyAdmin()) return;
            const d = leerDatos(); d.eventos.push(Object.assign({ ts: Date.now(), usuario: quien().usuario, que }, detalle || {}));
            if (d.eventos.length > TOPE.eventos) { d.descartado += d.eventos.length - TOPE.eventos; d.eventos = d.eventos.slice(-TOPE.eventos); }
            gset(K_DATOS, d);
        } catch (e) { /* nada */ }
    }
    const soloUltimos = (obj, max) => { const k = Object.keys(obj); if (k.length > max) k.sort((a, b) => obj[a].ts - obj[b].ts).slice(0, k.length - max).forEach(x => { delete obj[x]; }); };
    /* un caso detectado, para que la persona marque si estuvo bien. La primera vez manda: no se pisa lo marcado */
    function anotarCaso(clase, exp, cuando, detalle, hizo) {
        try {
            if (!soyAdmin()) return;
            const d = leerDiag(), yo = quien().usuario, k = resumen([yo, clase, exp, cuando].join('|'));
            if (d.revisar[k]) return;
            d.revisar[k] = { caso: clase, exp, usuario: yo, datos: detalle, hizo, ts: Date.now(), marca: '', nota: '' };
            soloUltimos(d.revisar, TOPE.revisar); gset(K_DIAG, d);
        } catch (e) { /* nada */ }
    }
    /* lo que se hizo con cada fila de la bandeja: los casos detectados y lo sin leer que se dejó pasar */
    function diagnosticarFilas(l) {
        try {
            if (!soyAdmin()) return;
            const e = estadoDe(gget(K_ORIGEN, '')); if (!e) return;
            const rem = (e.sgd || {}).remitentes || [], firma = e.porFirma || [], ultima = ultimas(l), omitidas = [];
            l.forEach(f => {
                const s = firma.find(x => mismoExp(expDe(x), f.exp));
                const detalle = { Remitente: f.remitente, Emisor: f.emisor, Ingreso: f.ingreso, 'Sin leer': f.nuevo ? 'Sí' : 'No', 'N° interno': f.interno, 'Acción': f.accion };
                if (s) {
                    if (!ultima.includes(f)) return;
                    const t = comoVolvio(f);
                    anotarCaso(t === 'rechazado' ? 'rechazado' : t === 'volvió' ? 'respondido' : 'firmado', f.exp, f.ingreso, detalle, 'Lo marcó «' + t + '» en «Esperando firma» (ID ' + s.num + ')');
                } else if (f.nuevo && e.receptor && paraGestion(f, rem)) anotarCaso('A', f.exp, f.ingreso, detalle, 'La contó en «Nuevos de tus remitentes»');
                else if (f.nuevo) omitidas.push(Object.assign({ motivo: e.receptor ? 'no está en la lista' : 'no está marcado «Recibe llegadas»' }, f));
            });
            if (!omitidas.length) return;
            const d = leerDiag(), yo = quien().usuario; let cambio = false;
            omitidas.forEach(f => {
                const k = resumen([yo, f.k].join('|')); if (d.omitidos[k]) return;
                d.omitidos[k] = { exp: f.exp, usuario: yo, remitente: f.remitente, emisor: f.emisor, ingreso: f.ingreso, motivo: f.motivo, ts: Date.now(), debio: false, nota: '' }; cambio = true;
            });
            if (cambio) { soloUltimos(d.omitidos, TOPE.omitidos); gset(K_DIAG, d); }
        } catch (e) { /* nada */ }
    }
    /* los adjuntos de «Antecedentes y Observaciones», con el expediente abierto */
    function adjuntosDeObservaciones() {
        const obs = qa('th').find(x => /^OBSERVACION$/.test(norm(txt(x)))); if (!obs) return [];
        const i = [...obs.parentElement.children].findIndex(x => /^NOMBRE ARCHIVO$/.test(norm(txt(x)))); if (i < 0) return [];
        return qa(':scope > tbody > tr', obs.closest('table')).map(tr => (tr.children[i] ? txt(tr.children[i]) : '')).filter(Boolean);
    }
    function datosDelExpediente() {
        try {
            return { Documentos: (documentos() || []).map(d => d.emisor || 'sin emisor').join(' · ') || 'Ninguno', 'Adjuntos en Antecedentes': adjuntosDeObservaciones().join(' · ') || 'Ninguno' };
        } catch (e) { return {}; }
    }

    /* — 2. saber si volvió firmado o rechazado (con el expediente abierto) — */
    async function mirarFirma(origen, sol) {
        const docs = await esperar(documentos, 20000); if (!docs) alto('No encontré «Documentos en Trámite» en el expediente.');
        const u = docs[docs.length - 1];
        try { capturar(); } catch (e) { /* nada */ }
        evento('revisar_firma', { expediente: sol.expediente, id: sol.num, estado: u.estado, materia: u.materia, interno: u.interno, emisor: u.emisor });
        if (!u.materia) alto('No pude leer la materia de la última fila de «Documentos en Trámite».');
        if (!esRespuestaDe(u.materia, sol)) return { r: 'no', t: 'La última fila del expediente no es la respuesta del ID ' + sol.num + ' (dice «' + u.materia.slice(0, 70) + '»). No se cambió nada.' };
        const visto = { Estado: u.estado, Materia: u.materia, 'N° interno': u.interno, Emisor: u.emisor };
        if (/RECHAZ/.test(u.estado)) {
            anotarCaso('rechazado', sol.expediente, 'dentro', visto, 'Avisó a la web que el ID ' + sol.num + ' volvió rechazado');
            aLaWeb(origen, { t: 'rechazado', id: sol.id, motivo: ultimoComentario() || 'Sin comentario en el SGD' }); quitarPendiente(origen, 'porFirma', sol.id);
            return { r: 'rechazado', t: 'El ID ' + sol.num + ' volvió rechazado. La web lo devuelve a «Documento».' };
        }
        if (/FIRMADO/.test(u.estado) && u.interno && !/^s\/?n$/i.test(u.interno)) {
            if (!u.ver) alto('La fila firmada no tiene «Ver archivo».');
            const pdf = await pedirPdf(u.ver);
            anotarCaso('firmado', sol.expediente, 'dentro', Object.assign({ Archivo: pdf.nombre }, visto), 'Lo trajo como firmado N° ' + u.interno + ' (ID ' + sol.num + ')');
            const g = await guardarFirmado(origen, sol, pdf.base64);
            if (!aLaWeb(origen, { t: 'firmado', id: sol.id, num: u.interno, fecha: u.fecha || hoyISO(), base64: pdf.base64, guardado: g.ok, archivo: g.ok ? g.archivo : '' })) alto('No se pudo guardar el documento firmado en Tampermonkey.');
            quitarPendiente(origen, 'porFirma', sol.id);
            return { r: 'firmado', guardado: g.ok, motivo: g.motivo || '', t: g.ok ? 'El ID ' + sol.num + ' está firmado: N° ' + u.interno + '. Quedó guardado en la carpeta y la web lo registra.' : 'El ID ' + sol.num + ' está firmado: N° ' + u.interno + '. ' + (g.motivo === 'permiso' ? 'Falta el permiso de la carpeta: dalo en el panel.' : g.motivo === 'otra' ? 'La carpeta elegida no es la de la web: elígela de nuevo en el panel.' : g.motivo === 'sin' ? 'Aún no eliges la carpeta en el panel.' : 'Abre la web para que lo guarde.') };
        }
        return { r: 'no', t: 'El ID ' + sol.num + ' todavía no está firmado (la última fila dice ' + (u.estado || 'sin estado') + ').' };
    }
    function quitarPendiente(origen, lista, id) { const e = estadoDe(origen); if (!e) return; const c = {}; c[lista] = (e[lista] || []).filter(x => x.id !== id); guardarEstado(origen, c); }
    /* «Buscar todos»: recorre los que esperan firma uno por uno. Cada paso cambia de página y recarga el script,
       por eso la cola y lo ya revisado viven en el plan (p.cola, p.i y p.res) */
    const anotarRes = (p, sol, lista, nota) => { (p.res[lista] = p.res[lista] || []).push({ id: sol.id, num: sol.num, exp: sol.exp, nota: nota || '' }); p.i++; p.fase = 'buscar'; p.intentos = 0; p.recargas = 0; guardarPlan(p); };
    async function correrFirmados(p) {
        p.res = p.res || {};
        while (p.i < p.cola.length) {
            const sol = p.cola[p.i];
            try {
                if (p.fase === 'buscar') {
                    paso(p, 'Buscando ' + sol.exp + ' en la bandeja');
                    if (!(await abrir(p, sol.exp))) { anotarRes(p, sol, 'pendientes'); continue; }
                }
                vigente(p);
                const e = await esperar(expedienteDePagina, 30000); if (!e || !mismoExp(e, expDe(sol))) alto('El expediente abierto no es ' + sol.exp + '.');
                paso(p, 'Revisando el documento');
                const r = await mirarFirma(p.origen, sol); vigente(p);
                if (r.r === 'firmado') anotarRes(p, sol, r.guardado ? 'guardados' : 'sinGuardar', r.motivo);
                else if (r.r === 'rechazado') anotarRes(p, sol, 'rechazados');
                else anotarRes(p, sol, 'pendientes', r.t);
            } catch (err) {
                // lo que no se pudo revisar de uno no detiene a los demás; un SGD lento o cerrado sí, para poder reintentar
                if (!(err instanceof Alto) || err.lento || err.message === '__fuera__') throw err;
                anotarRes(p, sol, 'errores', err.message);
            }
        }
        const r = p.res, n = p.cola.length, plural_ = (k, u, v) => (r[k] || []).length ? (r[k].length === 1 ? '1 ' + u : r[k].length + ' ' + v) : '';
        const partes = [plural_('guardados', 'firmado guardado en la carpeta', 'firmados guardados en la carpeta'), plural_('sinGuardar', 'firmado sin guardar', 'firmados sin guardar'), plural_('rechazados', 'rechazado', 'rechazados'), plural_('pendientes', 'todavía no vuelve', 'todavía no vuelven'), plural_('errores', 'no se pudo revisar', 'no se pudieron revisar')].filter(Boolean);
        return volver(p, 'listo', 'Revisados ' + n + ' expedientes: ' + (partes.join(', ') || 'ninguno') + '.');
    }
    async function correrFirmado(p) {
        if (p.modo === 'todos') return correrFirmados(p);
        if (p.fase === 'buscar') {
            paso(p, 'Buscando ' + p.sol.exp + ' en la bandeja');
            if (!(await abrir(p, p.sol.exp))) return volver(p, 'listo', p.sol.exp + ' todavía no vuelve a tu bandeja.');
        }
        vigente(p);
        const e = await esperar(expedienteDePagina, 30000); if (!e || !mismoExp(e, expDe(p.sol))) alto('El expediente abierto no es ' + p.sol.exp + '.');
        paso(p, 'Revisando el documento');
        const res = await mirarFirma(p.origen, p.sol); vigente(p);
        return volver(p, res.r === 'no' ? 'aviso' : 'listo', res.t);
    }

    /* — 4. traer el documento que llegó (el original), para verlo en la web donde no se llega a la carpeta de red — */
    async function correrOriginal(p) {
        const num = numExp(p.sol.expediente);
        if (p.fase === 'buscar') {
            paso(p, 'Buscando ' + p.sol.exp + ' en la bandeja');
            if (!(await abrir(p, p.sol.exp))) return volver(p, 'aviso', p.sol.exp + ' no está en tu bandeja de entrada: el original solo se puede traer mientras el expediente esté ahí. Mientras, en la web puedes leer la copia en texto.');
        }
        vigente(p);
        const e = await esperar(expedienteDePagina, 30000); if (!e || !mismoExp(e, expDe(p.sol))) alto('El expediente abierto no es ' + p.sol.exp + '.');
        paso(p, 'Bajando el documento');
        const docs = await esperar(documentos, 20000); if (!docs) alto('No encontré «Documentos en Trámite».');
        // el que llegó es el que viene de fuera; si no hay ninguno (solicitud nacida en el ministerio), la última fila que no es una respuesta
        let cand = docs.sinEmisor ? [] : deFuera(docs);
        if (!cand.length) cand = docs.filter(d => d.ver && !esRespuestaNuestra(d)).reverse();
        if (!cand.length) alto('No encontré en el expediente un documento con «Ver archivo» que no sea una respuesta.');
        const partes = abrirArchivo(await pedirBytes(cand[0].ver)).partes; vigente(p);
        let utiles = partes.filter(x => sirve(x) && !esAdorno(x));
        if (!utiles.length) utiles = partes.filter(sirve);
        if (!utiles.length) alto('El documento del expediente no se puede mostrar en la web (no trae un PDF, Word o imagen de hasta 8 MB).');
        if (!aLaWeb(p.origen, mensajeArchivo(num, true, utiles.map(paraCopia)))) alto('No se pudo guardar el documento en Tampermonkey.');
        return volver(p, 'listo', 'El original del ID ' + p.sol.num + ' quedó listo: vuelve a la web para verlo.');
    }

    /* — 3. dejar el documento listo para despachar — */
    /* lo que va en el formulario: la configuración de quien despacha según sea oficio o resolución, más lo que cambió para este documento */
    function envioDe(origen, sol) {
        const e = estadoDe(origen) || {}, s = e.sgd || {}, f = e.firmante || {}, res = sol.doc === 'Resolución';
        const a = sol.ajuste && sol.ajuste.para === sol.doc ? sol.ajuste : {}, v = (k, d) => a[k] !== undefined ? a[k] : d;
        return {
            tipoDoc: v('tipoDoc', res ? s.docRes : s.docOficio), tipoMateria: v('tipoMateria', res ? s.materiaRes : s.materiaOficio), materia: v('materia', materiaDe(sol)),
            visadores: v('visadores', s.visadores) || [], usuarioFirma: v('usuarioFirma', f.usuario), lista: v('lista', s.lista), grupos: v('grupos', s.grupos) || []
        };
    }
    function faltaConfig(origen, sol) {
        const s = (estadoDe(origen) || {}).sgd || {}, env = envioDe(origen, sol), falta = [];
        if (!env.usuarioFirma) falta.push('el usuario en el SGD de quien firma (Configuración › Firma)');
        if (!env.lista) falta.push('la lista de distribución');
        if (!s.tipoResp) falta.push('el tipo de respuesta');
        if (!env.tipoDoc) falta.push('el tipo de documento');
        if (!env.tipoMateria) falta.push('el tipo de materia');
        return falta;
    }
    async function correrDespacho(p) {
        const e = estadoDe(p.origen) || {}, s = e.sgd || {}, firm = e.firmante || {}, sol = p.sol;
        const env = envioDe(p.origen, sol), tipoDoc = env.tipoDoc, materia = env.materia;
        if (p.fase === 'bandeja') {
            paso(p, 'Buscando ' + sol.exp + ' en la bandeja');
            // el Ingreso de la fila que se abre sirve para comprobar después que salió de la bandeja
            if (!(await abrir(p, sol.exp, '', d => { p.ingreso = d.ingreso; }))) alto(sol.exp + ' no está en tu bandeja de entrada.');
        }
        if (p.fase === 'ver') {
            vigente(p);
            const ex = await esperar(expedienteDePagina, 30000); if (!ex || !mismoExp(ex, expDe(sol))) alto('El expediente abierto no es ' + sol.exp + '. No se hizo nada.');
            const boton = await esperar(() => q1('#panelDocumentoOriginal_header a.buttonright'), 20000); if (!boton) alto('No encontré el botón «Adjuntar respuesta».');
            const previos = (documentos() || []).filter(d => esRespuestaDe(d.materia, sol) && /CREADO|FIRMADO/.test(d.estado));
            if (previos.length && !p.igual) {
                p.estado = 'espera'; p.fase = 'repetido'; p.creado = /CREADO/.test(previos[previos.length - 1].estado); p.msg = 'El expediente ya tiene una respuesta del ID ' + sol.num + ' en estado ' + previos[previos.length - 1].estado + '.'; abierto = true; return guardarPlan(p);
            }
            paso(p, 'Abriendo «Adjuntar respuesta»'); boton.click();
            const sel = await esperar(() => { const x = q1('#panelCrearRespuestaContainer select'); return x && visible(x) ? x : null; }, 10000); if (!sel) alto('No se abrió la ventana «Adjuntar respuesta».');
            p.fase = 'crear'; p.sub = 0; guardarPlan(p);
            if (!elegir(sel, s.tipoResp)) alto('No encontré la opción «' + s.tipoResp + '».');
            await esperar(() => porId('decorateCiudad:inputCiudad', 'input'), 40000) || alto('No cargó el formulario del documento.');
        }
        if (p.fase === 'crear') {
            vigente(p);
            await esperar(() => porId('decorateCiudad:inputCiudad', 'input'), 30000) || alto('No cargó el formulario del documento.');
            if (p.sub > 0) alto('La página se recargó a mitad del formulario. Cancela y vuelve a despachar (o completa el resto a mano).');
            p.sub = 1; guardarPlan(p);
            const en = async (nombre, fn) => { vigente(p); paso(p, nombre); await fn(); await calma(15000); };
            await en('Tipo de documento «' + tipoDoc + '»', () => { const x = porIdContiene('idDocumentosElectronicosList', 'select'); if (!x || !elegir(x, tipoDoc)) alto('No pude elegir el tipo de documento «' + tipoDoc + '».'); });
            await en('Tipo de materia «' + env.tipoMateria + '»', () => { const x = porId('comboTipoMateria', 'select'); if (!x || !elegir(x, env.tipoMateria)) alto('No pude elegir el tipo de materia «' + env.tipoMateria + '».'); });
            await en('Materia', () => { const x = porId('decorateMateria:ioMateria', 'textarea'); if (!x) alto('No encontré el campo Materia.'); poner(x, materia); });
            await en('Ciudad', () => { const x = porId('decorateCiudad:inputCiudad', 'input'); if (!x) alto('No encontré el campo Ciudad.'); poner(x, s.ciudad); });
            await en('Actos con efectos sobre terceros', () => { const x = qa('select', q1('form[id="crearGenerico"]') || document).find(v => visible(v) && v.options.length <= 3 && [...v.options].some(o => norm(o.text) === 'SI') && [...v.options].some(o => norm(o.text) === 'NO')); if (!x || !elegir(x, s.actos)) alto('No pude elegir «Actos con efectos sobre terceros».'); });
            const archivo = 'ID' + sol.num + '.pdf';
            paso(p, 'Adjuntando ' + archivo); await adjuntar(archivo); vigente(p);
            const visas = [];      // pueden ser varios, o ninguno
            for (const u of env.visadores) visas.push(await persona(p, 'Visador', 'botonAgregarVisador', 'buscarUsuarioCrearResolucionVisacion', 'botonVolverAgregarVisadores', u, ''));
            const firma = await persona(p, 'Firmante', 'botonAgregarFirmante', 'buscarUsuarioCrearResolucionFirma', 'botonVolverAgregarFirmantes', env.usuarioFirma, String(firm.de || '').replace(/\(subrogante\)/i, '').replace(/^\s*SRA?\.\s*/i, ''));
            await distribucion(p, env.lista, env.grupos);
            // antes de guardar se comprueba que quedó todo
            const faltan = [], cuerpo = norm(document.body.innerText);
            const td = porIdContiene('idDocumentosElectronicosList', 'select'); if (!td || norm(td.options[td.selectedIndex].text) !== norm(tipoDoc)) faltan.push('el tipo de documento');
            const mt = porId('decorateMateria:ioMateria', 'textarea'); if (!mt || !mt.value.trim()) faltan.push('la materia');
            if (!cuerpo.includes(norm(archivo.replace(/\.pdf$/i, '')))) faltan.push('el PDF adjunto');
            visas.forEach((v, i) => { if (!cuerpo.includes(norm(v))) faltan.push('el visador ' + comoSeLlama(env.visadores[i])); });
            if (!cuerpo.includes(norm(firma))) faltan.push('el firmante');
            if (faltan.length) alto('Antes de guardar no veo ' + faltan.join(', ') + '. No guardé nada.');
            const g = porId('crearGenerico:guardar', 'input') || qa('input[type=button],input[type=submit]').find(x => x.value === 'Guardar' && visible(x)); if (!g) alto('No encontré el botón Guardar.');
            paso(p, 'Guardando'); p.fase = 'despachar'; guardarPlan(p); g.click();
        }
        if (p.fase === 'despachar') {
            vigente(p);
            const b = await esperar(botonDespachar, 40000);
            if (!b) alto('No encontré el botón «Despachar». El documento pudo quedar guardado: revísalo en el expediente.');
            marcar(b); gdel(K_ADJ);
            p.estado = 'espera'; p.msg = 'Todo cargado. Revisa y pulsa tú «Despachar» (marcado con líneas).'; abierto = true; guardarPlan(p);
        }
    }
    const botonDespachar = () => qa('input[type=button],input[type=submit],a.button,a.buttonright,button').find(x => /^Despachar$/i.test((x.value || x.innerText || '').trim()) && visible(x));
    async function adjuntar(nombre) {
        const ag = porId('crearGenerico:botonAgregarAntecedentes', 'input') || porId('botonAgregarAntecedentes', 'input'); if (!ag) alto('No encontré el botón «Agregar» de los documentos adjuntos.');
        ag.click();
        const fi = await esperar(() => qa('input[type=file][id*="uploadFile"]').find(visible) || qa('input[type=file][id*="uploadFile"]')[0], 12000); if (!fi) alto('No se abrió la ventana para adjuntar el archivo.');
        const b64 = gget(K_ADJ, ''); if (!b64) alto('Ya no tengo el PDF. Cancela y vuelve a despachar.');
        const dt = new DataTransfer(); dt.items.add(new File([deBase64(b64)], nombre, { type: 'application/pdf' })); fi.files = dt.files; fi.dispatchEvent(new Event('change', { bubbles: true })); await calma(20000);
        const bt = await esperar(() => porId('botonAgregarArchivo', 'input'), 10000); if (!bt) alto('No encontré el botón «Adjuntar».');
        bt.click(); await calma(20000);
        await esperar(() => norm(document.body.innerText).includes(norm(nombre.replace(/\.pdf$/i, ''))), 10000) || alto('No veo el archivo adjunto en el formulario.');
    }
    /* busca por usuario y agrega; devuelve el texto de la persona elegida. Nunca elige por posición. */
    /* un visador se anota «Nombres|Apellidos»: al SGD van los nombres y solo el primer apellido (con los dos no encuentra a nadie) */
    const comoSeLlama = u => String(u).replace('|', ' ');
    function primerApellido(a) { const p = String(a).trim().split(/\s+/); let i = 0; while (i < p.length - 1 && /^(de|del|la|las|los|san|santa|da|das|do|dos|van|von|di)$/i.test(p[i])) i++; return p.slice(0, i + 1).join(' '); }
    async function persona(p, rotulo, idBoton, idBusca, idVolver, usuario, nombre) {
        const [nombres, apellidos] = String(usuario).split('|'), porNombre = apellidos !== undefined, quien = comoSeLlama(usuario);
        vigente(p); paso(p, rotulo + ': ' + (nombre || quien));
        const mod = porId(idBoton, 'input'); if (!mod) alto('No encontré el botón del ' + rotulo.toLowerCase() + '.');
        mod.click();
        const campo = await esperar(() => { const c = porId(idBusca + ':idUsuario', 'input'); return c && visible(c) ? c : null; }, 12000); if (!campo) alto('No se abrió la búsqueda del ' + rotulo.toLowerCase() + '.');
        const cont = campo.closest('[id$="panelBuscarUsuarioFiltro_body"]') || campo.closest('form') || campo.closest('table');
        // el SGD a veces abre el buscador con algo escrito: se vacían todos los casilleros antes de escribir
        qa('input[type=text],input:not([type]),textarea', cont).filter(visible).forEach(i => { if (i.value) poner(i, ''); });
        if (porNombre) {
            const nom = porId(idBusca + ':nombreUsuario', 'input'), ape = porId(idBusca + ':apellidoUsuario', 'input'); if (!nom || !ape) alto('El buscador no tiene los casilleros «Nombre» y «Apellido».');
            poner(nom, nombres.trim()); poner(ape, primerApellido(apellidos));
        } else poner(campo, usuario);
        const bus = porId(idBusca + ':addDestinatarioExterno', 'input'); if (!bus) alto('No encontré el botón «Buscar».');
        bus.click(); await calma(15000);
        const filaDe = i => { let tr = i.closest('tr'); while (tr && norm(tr.innerText).replace(/\bAGREGAR\b/g, '').trim().length < 3) tr = tr.parentElement && tr.parentElement.closest('tr'); return tr; };
        const res = await esperar(() => { const f = qa('input[id*="' + idBusca + '"][id$=":botonAgregarDestinatario"]').filter(visible).map(filaDe).filter(Boolean); return f.length ? f : null; }, 12000);
        if (!res) alto('La búsqueda de «' + quien + '» no devolvió resultados.');
        const sinBoton = tr => [...tr.cells].map(c => txt(c)).filter(t => t && !/^agregar$/i.test(t)).join(' ');
        const cand = nombre ? res.filter(tr => mismoNombre(nombre, tr.innerText) || norm(tr.innerText).includes(norm(nombre).split(' ').slice(0, 3).join(' '))) : porNombre ? res.filter(tr => mismoNombre(quien, sinBoton(tr))) : res;
        if (cand.length !== 1) alto(cand.length ? 'La búsqueda de «' + quien + '» devolvió ' + cand.length + ' personas; no elijo a ciegas.' : 'Entre los resultados no está «' + (nombre || quien) + '».');
        const celdas = [...cand[0].cells].map(c => txt(c)).filter(t => t && !/^agregar$/i.test(t));
        // se comprueba con lo que dice la fila del SGD (él puede mostrar el nombre completo aunque acá esté más corto)
        const elegido = celdas.find(t => t.split(' ').length > 1) || celdas[0] || quien;
        q1('input[id$=":botonAgregarDestinatario"]', cand[0]).click(); await calma(15000);
        const vol = await esperar(() => porId(idVolver, 'input'), 10000); if (!vol) alto('No encontré el botón «Volver».');
        vol.click(); await calma(20000);
        return elegido;
    }
    async function distribucion(p, lista, grupos) {
        vigente(p); paso(p, 'Distribución: lista «' + lista + '»');
        const ag = porId('crearGenerico:botonAgregarDistribucion', 'input') || porId('botonAgregarDistribucion', 'input'); if (!ag) alto('No encontré el botón «Agregar» de la distribución.');
        ag.click();
        const pest = await esperar(() => qa('td[id$="tabListaDestinatarios_lbl"]').find(visible), 12000); if (!pest) alto('No se abrió la ventana de distribución.');
        pest.click(); await calma(15000);
        const l = await esperar(() => { const f = qa('a[id$=":botonAgregarListaDestFrecuentes"]').filter(visible).map(i => i.closest('tr')); return f.length ? f : null; }, 12000); if (!l) alto('No veo listas en «Mis Listas».');
        const cand = l.filter(tr => norm(tr.innerText).includes(norm(lista))); if (cand.length !== 1) alto(cand.length ? 'Hay ' + cand.length + ' listas que coinciden con «' + lista + '».' : 'No existe la lista «' + lista + '» en tus «Mis Listas».');
        q1('a[id$=":botonAgregarListaDestFrecuentes"]', cand[0]).click(); await calma(15000);
        for (const g of grupos) {
            vigente(p); paso(p, 'Distribución: grupo «' + g + '»');
            const tg = await esperar(() => qa('td[id$="buscarGrupoUsuario_lbl"]').find(visible), 12000); if (!tg) alto('No encontré la pestaña «Grupos».');
            tg.click(); await calma(15000);
            const bus = await esperar(() => qa('input[id$=":botonBuscarPersonas"]').find(visible), 12000); if (!bus) alto('No encontré «Buscar» en «Grupos».');
            let caja = bus.parentElement, campo = null;
            for (let i = 0; i < 6 && caja && !campo; i++, caja = caja.parentElement) campo = qa('input[type=text],input:not([type])', caja).find(visible);
            if (!campo) alto('No encontré el campo «Nombre Grupo».');
            poner(campo, g); bus.click(); await calma(15000);
            const c = await esperar(() => { const x = qa('input[id*="tableGruposEncontrados"][id$=":botonAgregarGrupo"]').filter(visible).filter(b => { const tr = b.closest('tr'); return tr && norm(tr.cells[0].textContent) === norm(g); }); return x.length ? x : null; }, 12000);
            if (!c || c.length !== 1) alto(c ? 'Hay varios grupos llamados «' + g + '»; no elijo a ciegas.' : 'No encontré el grupo «' + g + '».');
            c[0].click(); await calma(15000);
        }
        const vol = await esperar(() => porId('botonVolverAgregarDistribucion', 'input'), 10000); if (!vol) alto('No encontré el botón «Volver» de la distribución.');
        vol.click(); await calma(20000);
    }

    /* — despachar lo pulsa la persona; aquí solo se detecta — */
    function pendienteDespachar(exp) {
        const todos = gget(K_ESTADO, {}) || {}, primero = gget(K_ORIGEN, '');
        for (const o of [primero].concat(Object.keys(todos).filter(x => x !== primero))) {
            const s = ((todos[o] || {}).porDespachar || []).find(x => mismoExp(expDe(x), exp));
            if (s) return { origen: o, sol: s };
        }
        return null;
    }
    document.addEventListener('click', ev => {
        const b = ev.target && ev.target.closest ? ev.target.closest('input,button,a') : null; if (!b) return;
        const valor = String(b.value || txt(b)).trim();
        let p = mio();
        if (/^Despachar$/i.test(valor) && pagina() === 'ver') {
            const exp = expedienteDePagina();
            if (!p || p.tipo !== 'despachar' || p.fase !== 'despachar') {
                const pend = exp && pendienteDespachar(exp);
                // solo si es de Gestión de cierres y el expediente tiene preparada la respuesta de esa solicitud
                if (!pend || !(documentos() || []).some(d => esRespuestaDe(d.materia, pend.sol) && /CREADO/.test(d.estado))) return;
                if (p && p.estado === 'corriendo') return;
                p = { id: nuevaClave(), pest: PEST, tipo: 'despachar', origen: pend.origen, sol: pend.sol, fase: 'despachar', externo: true, estado: 'espera', msg: 'Confirma el despacho en el SGD.' };
            }
            if (!mismoExp(exp, expDe(p.sol))) return;
            p.pulso = Date.now(); return guardarPlan(p);
        }
        if (!p || p.tipo !== 'despachar' || p.fase !== 'despachar' || !p.pulso || Date.now() - p.pulso > 3 * 60000) return;
        if (/^no$/i.test(valor)) { p.pulso = 0; return guardarPlan(p); }
        if (pagina() !== 'ver' || !mismoExp(expedienteDePagina(), expDe(p.sol))) return;
        const enRechazar = (() => { for (let e = b; e; e = e.parentElement) { if (/rechazar/i.test(e.id || '')) return true; } return false; })();
        if (/^s[ií]$/i.test(valor) && !enRechazar) {
            p.fase = 'comprobando'; p.estado = 'corriendo'; p.msg = 'Comprobando que quedó despachado'; p.confirmado = Date.now(); p.yaDecia = dijoDespachado(); p.mirando = false; p.otraVez = false; p.intentos = 0; p.recargas = 0; soltar(); guardarPlan(p);
            setTimeout(() => comprobar().catch(fallo), 400);
        }
    }, true);
    function despachado(p) {
        aLaWeb(p.origen, { t: 'despachado', id: p.sol.id });
        const e = estadoDe(p.origen) || {};
        guardarEstado(p.origen, { porDespachar: (e.porDespachar || []).filter(x => x.id !== p.sol.id), porFirma: (e.porFirma || []).filter(x => x.id !== p.sol.id).concat(p.sol) });
        return volver(p, 'listo', p.sol.exp + ' quedó despachado. La web lo pasa a «Esperando firma».');
    }
    /* Solo se da por despachado con una prueba: el SGD dice «Expediente despachado» o ese envío ya no está en la bandeja.
       Que la página cambie no basta: también cambia si se cierra la sesión o si el SGD falla. */
    const dijoDespachado = () => /expediente\s+despachado/i.test((document.body && document.body.innerText) || '');
    const PIDE_SESION = 'Inicia sesión en el SGD: sigo solo cuando entres.';
    async function comprobar() {
        const p = mio(); if (!p || p.fase !== 'comprobando') return;
        const sigue = () => { const q = mio(); return !!q && q.id === p.id && q.fase === 'comprobando'; };
        const pideSesion = () => { if (!sinSesion()) return false; p.msg = PIDE_SESION; guardarPlan(p); return true; };
        if (!p.mirando) {
            for (let i = 0, fuera = 0; i < 40 || (enVuelo > 0 && i < 120); i++) {       // hasta 20 s (60 si el SGD sigue trabajando)
                if (!sigue()) return;
                if (dijoDespachado() && !(p.yaDecia && pagina() === 'ver')) return despachado(p);
                if (pideSesion()) return;
                // si ya no se ve el expediente, el mensaje no va a salir ahí
                if ((pagina() !== 'ver' || !expedienteDePagina()) && ++fuera >= 6) break;
                await quieto(500);
            }
            if (!sigue()) return;
            p.mirando = true;
        }
        const duda = m => { p.fase = 'dudoso'; p.estado = 'espera'; p.msg = m; abierto = true; guardarPlan(p); };
        try {
            paso(p, 'Mirando en tu bandeja si salió');
            await enBandeja(p); vigente(p);
            const hay = await filasDe(p, p.sol.exp); vigente(p);
            if (!hay.length) {
                // un filtro que falla también deja la lista vacía: sin él tiene que verse la bandeja, y el expediente no estar
                await filtrar(''); vigente(p);
                await esperar(() => filas().length, 20000) || lento('La bandeja no volvió a cargar.');
                if (!filas().some(tr => mismoExp(txt(celdaExp(tr) || ''), p.sol.exp))) return despachado(p);
            } else if (p.ingreso) {
                // si volvió a llegar tiene otro Ingreso: el envío que se despachó ya no está
                const c = columnas(); if (!hay.some(tr => ingresoDe(tr, c) === p.ingreso)) return despachado(p);
            }
            if (!p.otraVez) {      // el SGD puede tardar en sacarlo: se mira otra vez, con la bandeja recién cargada
                p.otraVez = true; guardarPlan(p); await quieto(4000); vigente(p);
                location.href = location.origin + '/exedoc/pages/bandejaEntrada.seam'; return;
            }
            duda(p.sol.exp + ' sigue en tu bandeja: parece que no se despachó.');
        } catch (err) {
            if ((err && err.message === '__fuera__') || !sigue()) return;
            if (pideSesion()) return;
            evento('error', { tarea: p.tipo, fase: p.fase, mensaje: (err && err.message) || String(err) });
            duda('No pude comprobar si ' + p.sol.exp + ' quedó despachado. Mira si sigue en tu bandeja.');
        }
    }

    /* — motor — */
    let corriendo = false;
    function fallo(err) {
        if (err && err.message === '__fuera__') return;
        const p = mio(); if (!p) return;
        evento('error', { tarea: p.tipo, fase: p.fase, mensaje: (err && err.message) || String(err) });
        try { capturar(); } catch (e) { /* nada */ }
        p.estado = 'error'; p.msg = (err && err.message) || String(err); p.lento = !!(err && err.lento); p.faseError = p.fase; soltar(); abierto = true; guardarPlan(p);
    }
    async function correr() {
        const p = mio(); if (!p || corriendo || p.estado !== 'corriendo') return;
        if (sinSesion()) { if (p.tipo === 'llegadas') p.sesion = true; p.msg = PIDE_SESION; return guardarPlan(p); }
        p.sesion = false; corriendo = true;
        try {
            if (p.fase === 'volver') await correrVuelta(p);
            else if (p.tipo === 'llegadas') await correrLlegadas(p);
            else if (p.tipo === 'firmado') await correrFirmado(p);
            else if (p.tipo === 'guardar') await correrGuardarFirmado(p);
            else if (p.tipo === 'original') await correrOriginal(p);
            else if (p.tipo === 'despachar') { if (p.fase === 'comprobando') await comprobar(); else await correrDespacho(p); }
        } catch (err) {
            // revisar un firmado no deja al SGD dentro del expediente: se vuelve a la bandeja y el motivo queda en el panel
            // (en «Buscar todos» un SGD lento o cerrado sí se detiene, para reintentar sin perder lo ya revisado)
            if (p.tipo === 'firmado' && p.modo !== 'todos' && p.fase !== 'volver' && err instanceof Alto && err.message !== '__fuera__') {
                try { evento('error', { tarea: p.tipo, fase: p.fase, mensaje: err.message }); await volver(p, 'aviso', 'No se pudo revisar ' + p.sol.exp + ': ' + err.message + (err.lento ? ' Vuelve a pulsar «Buscar el firmado».' : '')); } catch (e2) { fallo(e2 instanceof Alto || (e2 && e2.message === '__fuera__') ? e2 : err); }
            } else fallo(err);
        }
        finally {
            corriendo = false; pintar();
            const q = mio(); if (q && q.id !== p.id && q.estado === 'corriendo') correr();   // otro empezó mientras este terminaba
        }
    }
    function empezar(plan) {
        const p = leerPlan();
        if (p && p.fase !== 'fin' && p.estado !== 'error') { aviso(p.pest === PEST ? 'Termina o cancela lo que está en curso.' : 'Hay algo en curso en otra pestaña del SGD.'); return false; }
        const n = Object.assign({ id: nuevaClave(), pest: PEST, estado: 'corriendo', msg: 'Comenzando' }, plan);
        abierto = true; eligiendo = null; verQuitados = false; if (diag) verDiag(null);
        verPestana({ llegadas: 'llegadas', despachar: 'despacho', firmado: 'firma', guardar: 'firma' }[n.tipo] || pestana);
        guardarPlan(n); correr();
        return true;
    }

    /* — lo que pide la web — */
    const alFrente = () => { try { window.focus(); } catch (e) { /* el navegador no lo permite */ } };
    /* «Ir al SGD»: se muestra la pestaña que está con el despacho; si ninguna, la que alcance a responder */
    function atenderFoco(n) {
        const f = gget(K_FOCO, null); if (!f || f.n !== n || f.tomado || Date.now() - f.ts > 60000) return;
        gset(K_FOCO, Object.assign({}, f, { tomado: PEST }));
        abierto = true; verPestana('despacho'); pintar(); alFrente();
    }
    function atenderPedido() {
        const q = gget(K_PEDIDO, null); if (!q || Date.now() - q.ts > 5 * 60000) return;
        if (q.tomado && q.tomado !== PEST) return;
        q.tomado = PEST; gset(K_PEDIDO, q);
        setTimeout(() => {
            const r = gget(K_PEDIDO, null); if (!r || r.clave !== q.clave || r.tomado !== PEST) return;
            gdel(K_PEDIDO); abierto = true;
            if (r.t === 'despachar') alFrente();
            if (r.t === 'buscar_llegadas') empezar({ tipo: 'llegadas', modo: 'cola', origen: r.origen, fase: 'buscar' });
            else if (r.t === 'buscar_firmado' && r.sol) empezar({ tipo: 'firmado', origen: r.origen, sol: r.sol, fase: 'buscar' });
            else if (r.t === 'despachar' && r.sol) pedirPdfAdjunto(r.origen, r.sol, r.pdf);
            else if (r.t === 'traer_original' && r.sol) empezar({ tipo: 'original', origen: r.origen, sol: r.sol, fase: 'buscar' });
            else pintar();
        }, 200);
    }

    /* ═══════════════ Panel ═══════════════ */
    let abierto = false, elegirPdf = null, sombra = null, toast = '', eligiendo = null, verQuitados = false;
    let rem = null;                                     // edición de remitentes (solo administrador): { lista, base, nuevo, error, enviado }
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const TRAZOS = {
        engranaje: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
        tablero: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 14l2 2 4-4"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', bajar: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
        subir: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>', arriba: '<path d="m6 15 6-6 6 6"/>', volver: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>', lupa: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', ok: '<path d="M20 6 9 17l-5-5"/>', alerta: '<path d="M12 3 2 20h20zM12 10v4M12 17h.01"/>', unir: '<path d="M7 3v6a5 5 0 0 0 5 5 5 5 0 0 1 5 5v2M17 3v6a5 5 0 0 1-5 5"/>', web: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
        mas: '<path d="M12 5v14M5 12h14"/>', menos: '<path d="M5 12h14"/>', der: '<path d="m9 6 6 6-6 6"/>', abajo: '<path d="m6 9 6 6 6-6"/>', ojo: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        girar: '<path d="M20 11a8 8 0 0 0-14.5-4L3 9M3 4v5h5M4 13a8 8 0 0 0 14.5 4L21 15M21 20v-5h-5"/>',
        dir: '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>', doc: '<path d="M6 3h8l5 5v13H6zM14 3v5h5"/>'
    };
    // el logo de Cierres Waze
    const logo = t => '<svg width="' + t + '" height="' + t + '" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5C17 5 6 15.5 6 29c0 7.5 3.5 13.5 8.5 17.5L12 56l10-4.5c3 1 6 1.5 10 1.5 15 0 26-10.5 26-24S47 5 32 5z" fill="#33ccff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><ellipse cx="24" cy="26" rx="3.4" ry="4.6" fill="#1b2538"/><ellipse cx="40" cy="26" rx="3.4" ry="4.6" fill="#1b2538"/><path d="M21 36c3 5 7 7 11 7s8-2 11-7" fill="none" stroke="#1b2538" stroke-width="3.2" stroke-linecap="round"/><circle cx="21" cy="52" r="5" fill="#1b2538" stroke="#fff" stroke-width="2"/><circle cx="43" cy="52" r="5" fill="#1b2538" stroke="#fff" stroke-width="2"/></svg>';
    const ic = (n, t) => '<svg width="' + (t || 15) + '" height="' + (t || 15) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + TRAZOS[n] + '</svg>';
    const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: "Segoe UI", Arial, sans-serif; }
#fab { position: fixed; right: 18px; bottom: 88px; width: 58px; height: 58px; padding: 0; border-radius: 50%; border: 3px solid #fff; background: #2196f3; color: #fff; box-shadow: 0 4px 14px rgba(0,0,0,.35); cursor: pointer; display: flex; align-items: center; justify-content: center; z-index: 2147482900; padding: 0; }
#fab:hover { transform: scale(1.06); }
#fab b { position: absolute; border: 2px solid #fff; border-radius: 11px; min-width: 22px; height: 22px; font-size: 11px; display: flex; align-items: center; justify-content: center; padding: 0 4px; color: #fff; }
#fab b.n { top: -8px; right: -8px; background: #d64545; } #fab b.d { bottom: -8px; right: -8px; background: #f08a1c; } #fab b.f { bottom: -8px; left: -8px; background: #0f9d8a; } #fab b.x { top: -8px; left: -8px; background: #1b2538; }
#panel { position: fixed; right: 84px; bottom: 88px; width: 380px; max-height: calc(100vh - 120px); display: none; flex-direction: column; background: #fff; border: 1px solid #b9c1ce; border-radius: 12px; box-shadow: 0 10px 34px rgba(0,0,0,.35); overflow: hidden; z-index: 2147482901; color: #1b2538; font-size: 13.5px; }
#panel.open { display: flex; }
.ph { background: #2b3445; color: #fff; padding: 10px 12px; display: flex; align-items: center; gap: 8px; border-bottom: 3px solid #c2185b; }
.ph b { flex: 1; } .ph .ver { font-weight: 600; font-size: 11px; color: #cfd6e4; border: 1px solid #5b667d; border-radius: 9px; padding: 1px 7px; margin-left: 4px; } .ph button { background: none; border: 0; color: #fff; cursor: pointer; display: flex; padding: 3px; }
.de { font-size: 11.5px; color: #667; background: #f4f6f9; border-bottom: 1px solid #e1e5ec; padding: 5px 12px; }
.pb { overflow: auto; padding: 10px 12px; }
h4 { margin: 12px 0 6px; font-size: 11.5px; letter-spacing: .05em; text-transform: uppercase; color: #6b7690; display: flex; justify-content: space-between; }
.fila { display: flex; align-items: center; gap: 8px; border: 1px solid #e1e5ec; border-radius: 9px; padding: 7px 9px; margin-bottom: 6px; }
.fila div { flex: 1; min-width: 0; } .fila small { display: block; color: #667; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nada { color: #98a1b5; font-size: 12.5px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 0; border-radius: 7px; padding: 8px 13px; font-size: 13px; font-weight: 600; cursor: pointer; background: #e6eaf1; color: #1b2538; }
.btn.p { background: #c2185b; color: #fff; } .btn.sm { padding: 5px 10px; font-size: 12px; white-space: nowrap; } .btn.w { width: 100%; }
.plan { border: 1px solid #a9d2f7; background: #eef6ff; border-radius: 10px; padding: 10px 11px; }
.plan.error { border-color: #f0b3b3; background: #fdecec; } .plan.listo { border-color: #9bd5b0; background: #e8f7ee; } .plan.espera, .plan.aviso { border-color: #f3c68f; background: #fff4e5; }
.plan b { display: block; margin-bottom: 3px; } .plan ul { margin: 6px 0 0; padding-left: 18px; }
.acc { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.zona { border: 2px dashed #c9d0dd; border-radius: 10px; padding: 14px; text-align: center; margin-top: 8px; }
.zona input { display: none; }
.pill { font-size: 10.5px; background: #fff0d9; color: #8a4b00; border-radius: 9px; padding: 1px 7px; margin-left: 4px; }
.pill.mal { background: #fdecea; color: #b3261e; }
.pf { border-top: 1px solid #e1e5ec; background: #fafbfc; padding: 8px 12px; display: flex; justify-content: flex-end; }
.total { display: flex; align-items: baseline; gap: 8px; }
.total strong { font-size: 30px; color: #c2185b; line-height: 1; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 10px; }
.chip { font: inherit; font-size: 12px; color: #1b2538; background: #f0f3f8; border: 1px solid #dde2ec; border-radius: 20px; padding: 3px 4px 3px 10px; display: inline-flex; align-items: center; gap: 6px; }
.chip i { font-style: normal; background: #2b3445; color: #fff; border-radius: 10px; min-width: 19px; text-align: center; padding: 0 5px; font-size: 11px; line-height: 17px; }
button.chip { cursor: pointer; padding: 4px 5px 4px 11px; }
button.chip.solo { padding-right: 11px; }
button.chip.on { background: #2b3445; border-color: #2b3445; color: #fff; }
button.chip.on i { background: #c2185b; }
.mas { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #fff4e5; border: 1px solid #f3c68f; border-radius: 8px; padding: 6px 8px; font-size: 11.5px; margin-bottom: 8px; }
.btn.claro { background: none; color: #c2185b; border: 1px solid #e6b3c6; }
.btn:disabled { opacity: .45; cursor: default; }
.nota { color: #6b7690; font-size: 11.5px; margin: 8px 0 0; }
.ck { display: flex; align-items: center; gap: 9px; border: 1px solid #e1e5ec; background: #fff; border-radius: 8px; padding: 5px 9px; margin-bottom: 5px; cursor: pointer; }
.ck input, .arch input { appearance: none; width: 17px; height: 17px; border: 2px solid #b9c1ce; border-radius: 5px; margin: 0; cursor: pointer; flex: none; display: grid; place-content: center; }
.ck input:checked, .arch input:checked { background: #c2185b; border-color: #c2185b; }
.ck input:checked::after, .arch input:checked::after { content: ""; width: 4px; height: 8px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg) translate(-1px, -1px); }
.ck input:disabled, .arch input:disabled { background: #eef1f6; cursor: default; }
.ck b { font-size: 12.5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ck small { color: #667; margin-left: auto; font-size: 11.5px; white-space: nowrap; }
.lista { max-height: 300px; overflow: auto; }
.pie { border-top: 1px solid #e1e5ec; background: #fafbfd; padding: 10px 12px; }
.plan .t { display: flex; align-items: center; gap: 7px; font-weight: 700; margin-bottom: 4px; }
.plan .ck { margin-top: 8px; margin-bottom: 0; }
.barra { height: 7px; background: #cfe3f9; border-radius: 6px; margin-top: 8px; overflow: hidden; }
.barra span { display: block; height: 100%; background: #2f7fd0; }
.lin { display: flex; justify-content: space-between; gap: 10px; border-top: 1px solid rgba(0,0,0,.08); padding: 4px 0; font-size: 12px; }
.lin span { color: #6b4a1f; text-align: right; }
.lin b { display: inline; margin: 0; }
.pf.dos { justify-content: space-between; }
.cuenta { background: #c2185b; color: #fff; border-radius: 10px; min-width: 19px; padding: 0 5px; font-size: 11px; line-height: 17px; }
.est { font-size: 11px; border-radius: 9px; padding: 2px 9px; white-space: nowrap; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; background: #f0f3f8; color: #6b7690; border: 1px solid #dde2ec; }
.est.listo { background: #e8f7ee; color: #1d6b3f; border-color: #9bd5b0; } .est.mal { background: #fdecec; color: #b3261e; border-color: #f0b3b3; }
.fila.caso small { white-space: normal; }
.reg { border: 1px solid #a9d2f7; background: #eef6ff; border-radius: 10px; padding: 9px 10px; margin-bottom: 8px; }
.reg.bien { border-color: #9bd5b0; background: #e8f7ee; } .reg.mal { border-color: #f0b3b3; background: #fdecec; }
.reg .t { display: flex; justify-content: space-between; gap: 8px; font-weight: 700; margin-bottom: 4px; }
.reg .t span { font-weight: 400; color: #667; font-size: 11.5px; white-space: nowrap; }
.dato { display: grid; grid-template-columns: 82px minmax(0, 1fr); gap: 2px 8px; font-size: 12px; overflow-wrap: anywhere; }
.dato i { font-style: normal; color: #6b7690; }
.hizo { margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(0,0,0,.08); font-size: 12.5px; font-weight: 600; overflow-wrap: anywhere; }
.marca { display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 12px; font-weight: 700; color: #1d6b3f; }
.marca.no { color: #b3261e; } .marca .btn { margin-left: auto; }
textarea { width: 100%; margin-top: 6px; border: 1px solid #c9d0dd; border-radius: 7px; padding: 6px 8px; font-size: 12px; resize: vertical; min-height: 48px; color: #1b2538; background: #fff; }
.campo { display: flex; gap: 6px; }
.campo input { flex: 1; min-width: 0; border: 1px solid #c9d0dd; border-radius: 7px; padding: 6px 9px; font-size: 13px; color: #1b2538; background: #fff; }
.tst { position: fixed; right: 84px; bottom: 30px; background: #2b3445; color: #fff; border-radius: 18px; padding: 8px 14px; font-size: 12.5px; z-index: 2147483100; }
.btn.mm { width: 32px; padding: 0; flex: none; }
a.btn { text-decoration: none; }
button.chip.mano { border-style: dashed; border-color: #c2185b; }
.rev { margin-bottom: 4px; }
.fondo { position: fixed; inset: 0; background: rgba(27,37,56,.62); display: flex; align-items: center; justify-content: center; z-index: 2147483000; }
.modal { width: min(1180px, calc(100vw - 32px)); height: min(760px, calc(100vh - 32px)); display: flex; flex-direction: column; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 14px 40px rgba(0,0,0,.4); font-size: 13.5px; color: #1b2538; outline: 0; }
.modal .ph, .modal .pie { flex: none; }
.modal { position: relative; }
.preg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(27,37,56,.55); z-index: 5; }
.preg > div { width: min(380px, calc(100% - 32px)); background: #fff; border-radius: 12px; border-top: 4px solid #c2185b; padding: 16px 18px; box-shadow: 0 12px 30px rgba(0,0,0,.35); }
.preg b { font-size: 15px; }
.preg p { margin: 8px 0 14px; color: #56627a; line-height: 1.45; }
.preg .acc { display: flex; justify-content: flex-end; gap: 8px; }
.cuerpo { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(290px, 390px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.izq { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid #e1e5ec; background: #fafbfd; }
.cab { display: flex; justify-content: space-between; gap: 8px; padding: 10px 12px 6px; font-size: 11.5px; letter-spacing: .05em; text-transform: uppercase; color: #6b7690; font-weight: 700; }
.arbol { position: relative; flex: 1; overflow-y: auto; padding: 0 6px 8px 8px; }
.carpeta { display: flex; width: 100%; align-items: center; gap: 7px; padding: 6px; border: 0; background: none; border-radius: 7px; cursor: pointer; color: #1b2538; text-align: left; }
.carpeta:hover { background: #f0f3f8; }
.carpeta svg { flex: none; }
.carpeta .fl { display: flex; color: #98a1b5; } .carpeta .di { display: flex; color: #d99a2b; }
.carpeta b { font-size: 13px; white-space: nowrap; }
.carpeta small { color: #667; font-size: 11.5px; margin-left: auto; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; }
.carpeta.abierta { background: #fbe9f0; }
.carpeta small.ok { color: #1d6b3f; font-weight: 600; } .carpeta small.mal { color: #b3261e; font-weight: 600; }
.hijos { margin: 2px 0 6px 16px; border-left: 2px solid #e6b3c6; padding-left: 10px; }
.hijos .nota { margin: 4px 0; }
.arch { display: flex; align-items: flex-start; gap: 8px; padding: 5px 7px; border-radius: 7px; border: 1px solid transparent; }
.arch.ver1 { border-color: #c2185b; background: #fff; }
.arch input { margin-top: 2px; }
.arch .col { flex: 1; min-width: 0; }
.nom { display: flex; width: 100%; gap: 8px; border: 0; background: none; padding: 0; cursor: pointer; text-align: left; color: #56627a; }
.nom svg { flex: none; }
.nom span { min-width: 0; }
.nom b { display: block; font-size: 12.5px; font-weight: 600; color: #1b2538; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nom small { display: block; color: #667; font-size: 11px; }
.lee { display: inline-block; margin-top: 4px; border: 1px solid #d5dbe6; background: #fff; border-radius: 9px; padding: 2px 9px; font-size: 11.5px; font-weight: 700; color: #66728a; cursor: pointer; }
.lee.si { background: #c2185b; border-color: #c2185b; color: #fff; }
.num { width: 22px; height: 22px; flex: none; display: grid; place-content: center; border-radius: 6px; background: #2b3445; color: #fff; font-weight: 700; font-size: 12px; }
.num.no { background: #dfe3ea; color: #66728a; }
.orden { display: flex; flex-direction: column; gap: 3px; flex: none; }
.orden button { width: 24px; height: 20px; display: grid; place-content: center; padding: 0; border: 1px solid #d5dbe6; border-radius: 5px; background: #fff; color: #56627a; cursor: pointer; }
.orden button:hover:not(:disabled) { background: #f0f3f8; }
.orden button:disabled { opacity: .35; cursor: default; }
.visor { background: #525659; min-width: 0; min-height: 0; display: flex; align-items: center; justify-content: center; }
.visor iframe { width: 100%; height: 100%; border: 0; background: #fff; }
.zoom { width: 100%; height: 100%; display: flex; flex-direction: column; min-height: 0; }
.zbar { flex: none; display: flex; align-items: center; justify-content: center; gap: 4px; background: #323639; color: #fff; padding: 5px 8px; font-size: 12.5px; }
.zbar button { display: inline-flex; align-items: center; gap: 5px; border: 0; background: none; color: #fff; cursor: pointer; border-radius: 6px; padding: 6px 9px; font-size: 12.5px; }
.zbar button:hover { background: rgba(255,255,255,.16); }
.zbar .zn { min-width: 54px; text-align: center; font-variant-numeric: tabular-nums; }
.lienzo { position: relative; flex: 1; min-height: 0; overflow: auto; display: flex; cursor: grab; }
.lienzo.arrastra { cursor: grabbing; }
.lienzo img { margin: auto; flex: none; max-width: none; max-height: none; user-select: none; }
.visor.hojas { flex-direction: column; align-items: stretch; }
.visor.hojas .zoom { flex: 1; height: auto; }
.tira { flex: none; display: flex; gap: 8px; padding: 8px 10px; background: #eef1f5; border-top: 3px solid #c2185b; overflow-x: auto; }
.tira > .nota { margin: 6px 0; }
.hj { flex: none; width: 82px; border: 2px solid #d5dbe6; border-radius: 9px; background: #fff; padding: 3px; text-align: center; }
.hj.si { border-color: #c2185b; }
.hj.on { box-shadow: 0 0 0 3px #1565c0; }
.hj .mini { display: block; width: 100%; padding: 0; border: 0; background: #fff; cursor: zoom-in; }
.hj .mini img { display: block; width: 100%; height: 86px; object-fit: contain; object-position: top; }
.hj:not(.si):not(.solo) .mini { opacity: .55; }
.hj small { display: block; font-size: 11px; color: #667; margin-top: 2px; }
.hj .lee { margin-top: 2px; }
.cnt { font-size: 11.5px; font-weight: 700; color: #c2185b; margin-left: 6px; }
.cnt.cero { color: #66728a; }
.pie .van .falta { color: #c2185b; }
.tabs { flex: none; display: flex; border-bottom: 1px solid #e3e7ee; background: #f5f7fa; }
.tab { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 9px 4px 7px; border: 0; border-bottom: 3px solid transparent; background: none; cursor: pointer; font-size: 12.5px; font-weight: 600; color: #66728a; }
.tab.on { color: #1b2538; background: #fff; border-bottom-color: #c2185b; }
.tab i { font-style: normal; font-size: 11px; line-height: 17px; min-width: 19px; text-align: center; border-radius: 10px; background: #e3e7ee; color: #66728a; padding: 0 5px; }
.tab.on i { background: #c2185b; color: #fff; }
.pb { flex: 1 1 auto; min-height: 0; }
.fijo { flex: none; }
.fijo .accion { padding: 8px 12px 10px; }
.fijo .traer { border-top: 1px dashed #d5dbe6; padding: 9px 12px; }
/* Firma: cabecera fija con «Buscar todos» y ID con su expediente al pasar el cursor; el panel no crece, el cuerpo se desliza */
.encab { position: sticky; top: -6px; z-index: 2; background: #fff; display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 8px -12px 4px; padding: 6px 12px 8px; border-bottom: 1px solid #e1e5ec; font-weight: 700; font-size: 13px; }
.encab .btn[disabled] { opacity: .5; cursor: default; }
.plan .gr { margin-top: 9px; font-weight: 700; font-size: 12.5px; }
.ids { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 4px; }
.pi { position: relative; border-radius: 12px; padding: 2px 9px; font-size: 12px; font-weight: 600; background: #fff; border: 1px solid #c9d0dd; cursor: default; }
.pi:hover { border-color: #c2185b; }
.pi[data-tip]:hover::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 5px); transform: translateX(-50%); background: #1b2538; color: #fff; font-size: 12px; font-weight: 600; padding: 4px 9px; border-radius: 7px; white-space: nowrap; z-index: 5; pointer-events: none; }
.nota.ok { color: #1b7a3d; }
.rm { display: flex; justify-content: space-between; align-items: center; gap: 8px; border: 1px solid #e1e5ec; border-radius: 9px; padding: 6px 8px 6px 10px; margin-bottom: 5px; font-size: 12.5px; font-weight: 600; }
.rm span { min-width: 0; overflow-wrap: anywhere; }
.btn[disabled] { opacity: .5; cursor: default; }
.ph button:hover { background: #3b4660; border-radius: 6px; }
.grupo { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 2px 0 4px; font-size: 12px; font-weight: 700; }
.ex + .grupo, .btn + .grupo, .nota + .grupo { margin-top: 12px; }
.enlace { border: 0; background: none; padding: 0; cursor: pointer; font-size: 12.5px; font-weight: 600; color: #c2185b; }
.ex { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid #e3e7ee; }
.ex .q { flex: 1; min-width: 0; }
.ex b { font-size: 13px; font-variant-numeric: tabular-nums; }
.ex small { display: block; color: #66728a; font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tag { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; border-radius: 9px; padding: 2px 8px; white-space: nowrap; background: #e4f5f1; color: #0d7a6b; }
.tag.mal { background: #fdecec; color: #b3261e; }
.tag.falta { background: #fff0d9; color: #8a4b00; position: relative; cursor: help; }
.tag.falta.mal { background: #fdecec; color: #b3261e; }
.tag.falta[data-tip]:hover::after { content: attr(data-tip); position: absolute; right: calc(100% + 6px); top: 50%; transform: translateY(-50%); width: 210px; white-space: normal; background: #1b2538; color: #fff; font-size: 11.5px; font-weight: 600; line-height: 1.35; padding: 6px 9px; border-radius: 7px; z-index: 5; }
.btn.borde { background: #fff; border: 1px solid #d5dbe6; }
.btn.ojo { background: #fff4e5; border: 1px solid #e8a04c; color: #8a4b00; }
/* fijo y sin posición: queda bajo la fila sin correr nada ni recortarse con el desplazamiento del panel */
.globo { display: none; position: fixed; width: 270px; margin: -2px 0 0 84px; z-index: 6; background: #2b3445; color: #fff; border-radius: 8px; padding: 8px 11px; font-size: 12px; line-height: 1.45; box-shadow: 0 6px 18px rgba(0,0,0,.3); }
.globo b { display: block; }
.ex:has(.btn.ojo:hover) + .globo, .ex:has(.btn.ojo:focus-visible) + .globo { display: block; }
.campo .btn.sm { padding: 7px 12px; }
.sinvista { background: #fff; border-radius: 10px; padding: 20px 22px; margin: 16px; max-width: 380px; text-align: center; overflow-wrap: anywhere; }
.sinvista .acc { justify-content: center; }
.modal .pie { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.pie .van { flex: 1; color: #6b7690; font-size: 12px; min-width: 160px; }
/* «Llegadas»: hora y «Actualizar» siempre a la vista, y «Quitados» en el pie */
.cima { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #e3e7ee; }
.cima span { color: #66728a; font-size: 12px; } .cima > b { font-size: 13px; }
.nota.arriba { margin: 0 0 6px; }
.pf.dos > :only-child { margin-left: auto; }
.pf.dos { flex: none; gap: 5px; padding-left: 8px; padding-right: 8px; }
.pf.dos .btn.sm { padding-left: 8px; padding-right: 8px; gap: 5px; }
.cuenta.gris { background: #2b3445; display: inline-block; text-align: center; }
.btn.activo { background: #2b3445; color: #fff; } .btn.activo .cuenta.gris { background: #c2185b; }
`;
    /* lo que dice la fila de la bandeja sobre lo que esperaba firma: «Acción» avisa el rechazo y «Nº Doc. Interno» trae el número al firmarse */
    const comoVolvio = f => /RECHAZ/.test(norm(f.accion)) ? 'rechazado' : /\d/.test(f.interno || '') ? 'firmado N° ' + f.interno : 'volvió';
    function lecturas() { const m = {}; (gget(K_VOLVIO, []) || []).forEach(x => { if (x && x.id !== undefined) m[x.id] = x.t; }); return m; }
    function volvieron(e) { const m = lecturas(); return ((e || {}).porFirma || []).filter(s => m[s.id] !== undefined); }
    function aviso(t) { toast = t; pintar(); setTimeout(() => { if (toast === t) { toast = ''; pintar(); } }, 4000); }
    function origenActual() { const o = gget(K_ORIGEN, ''); return { origen: o, e: estadoDe(o) }; }
    const haceCuanto = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'recién' : m < 60 ? 'hace ' + m + ' min' : m < 1440 ? 'hace ' + Math.round(m / 60) + ' h' : 'hace ' + Math.round(m / 1440) + ' días'; };
    const fila = (s, boton, nota) => '<div class="fila"><div><b>ID ' + esc(s.num) + '</b> ' + esc(s.exp) + (nota ? '<span class="pill' + (nota === 'rechazado' ? ' mal' : '') + '">' + esc(nota) + '</span>' : '') + '<small title="' + esc(s.nombre) + '">' + esc(s.nombre) + '</small></div>' + boton + '</div>';
    const bt = (a, t, cls, id) => '<button type="button" class="btn ' + (cls || '') + '" data-a="' + a + '"' + (id !== undefined ? ' data-id="' + id + '"' : '') + '>' + t + '</button>';
    const nombreBonito = s => String(s || '').toLowerCase().split(' ').map(w => (/^(de|del|la|las|los|y)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
    const diaMes = f => (f ? f.split('-').reverse().slice(0, 2).join('-') : '');
    const tarjeta = (cls, icono, titulo, cuerpo, acc) => '<div class="plan ' + cls + '"><div class="t">' + ic(icono) + esc(titulo) + '</div>' + (cuerpo || '') + (acc ? '<div class="acc">' + acc + '</div>' : '') + '</div>';
    const CORTO_MOTIVO = { sin: 'No trae la solicitud', no_esta: 'No está en la bandeja', tipo: 'No es PDF, Word ni imagen', peso: 'Pesa más de 8 MB' };
    const copiable = f => f.problema === 'tipo' || f.problema === 'peso';   // hay documento, pero no se puede copiar
    const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
    function llegadasHTML(p) {
        const total = (p.cand || []).length, cerrar = bt('cancelar', 'Cerrar', 'sm'), c = (p.cand || [])[p.i];
        if (p.fase === 'fin') return p.estado === 'aviso' ? tarjeta('aviso', 'alerta', p.msg, '', cerrar) : '';
        const iba = c ? 'Iba en ' + c.exp + '. ' + (p.paraGuardar ? 'No se ha guardado nada.' : 'No se ha enviado nada.') : '';
        if (p.sesion) return tarjeta('error', 'alerta', 'El SGD pide iniciar sesión', 'Entra con tu usuario y sigue desde donde quedaste.', bt('reintentar', 'Reintentar', 'p sm') + bt('detener', 'Detener', 'sm'));
        if (p.estado === 'error') return tarjeta('error', 'alerta', p.lento ? 'El SGD no respondió' : 'No se pudo seguir', (p.lento ? '' : esc(p.msg) + ' ') + esc(iba), bt('reintentar', 'Reintentar', 'p sm') + bt('detener', 'Detener', 'sm'));
        if (p.fase === 'volver') return tarjeta('', 'lupa', 'Volviendo a la bandeja', esc(p.msg), '');
        if (p.fase === 'buscar' || !total) return tarjeta('', 'lupa', 'Revisando la bandeja', esc(p.msg), bt('cancelar', 'Cancelar', 'sm'));
        return tarjeta('', 'bajar', (p.paraGuardar ? 'Descargando para guardar: ' : 'Descargando para revisar: ') + Math.min(p.i + 1, total) + ' de ' + total,
            esc(p.msg) + '<div class="barra"><span style="width:' + Math.round(100 * p.i / total) + '%"></span></div>' + (p.paraGuardar ? '' : '<p class="nota">No se envía nada a Gestión en este paso.</p>'), bt('detener', 'Detener', 'sm'));
    }
    /* «Buscar todos»: el avance y, al terminar, el resultado agrupado (cada ID muestra su expediente al pasar el cursor) */
    function firmadosHTML(p) {
        const total = (p.cola || []).length, r = p.res || {};
        if (p.estado === 'error') return '<div class="plan error"><b>No se pudo seguir</b>' + esc(p.msg) + '<div class="acc">' + bt('reintentar', 'Reintentar', 'p sm') + bt('cancelar', 'Detener', 'sm') + '</div></div>';
        if (p.fase !== 'fin') {
            const n = Math.min(p.i + 1, total);
            return '<div class="plan"><b>' + (p.fase === 'volver' ? 'Volviendo a la bandeja' : 'Buscando los firmados: ' + n + ' de ' + total) + '</b>' + esc(p.msg) + '<div class="barra"><span style="width:' + Math.round(100 * p.i / Math.max(total, 1)) + '%"></span></div><div class="acc">' + bt('cancelar', 'Detener', 'sm') + '</div></div>';
        }
        const pills = l => '<div class="ids">' + l.map(x => '<span class="pi" data-tip="' + esc(x.exp || 'sin expediente') + '">ID ' + esc(x.num) + '</span>').join('') + '</div>';
        const grupoR = (k, t) => (r[k] || []).length ? '<div class="gr">' + t + '</div>' + pills(r[k]) : '';
        const sin = r.sinGuardar || [], porPermiso = sin.some(x => x.nota === 'permiso' || x.nota === 'sin' || x.nota === 'otra');
        const tituloSin = sin.length ? plural(sin.length, 'firmado', 'firmados') + ', sin guardar: ' + (sin.some(x => x.nota === 'permiso') ? 'falta el permiso de la carpeta' : sin.some(x => x.nota === 'otra') ? 'la carpeta elegida no es la de la web' : sin.some(x => x.nota === 'sin') ? 'aún no eliges la carpeta' : 'abre la web para que los guarde') : '';
        const accion = porPermiso ? (sin.some(x => x.nota === 'permiso') ? bt('carpeta-permiso', 'Dar permiso a la carpeta', 'p sm') : bt('carpeta-elegir', 'Elegir la carpeta', 'p sm')) : '';
        const clase = sin.length || (r.errores || []).length ? 'plan aviso' : 'plan listo';
        return '<div class="' + clase + '"><b>Revisados ' + total + ' expedientes</b>' +
            grupoR('guardados', plural((r.guardados || []).length, 'firmado, guardado en la carpeta', 'firmados, guardados en la carpeta')) +
            (sin.length ? '<div class="gr">' + tituloSin + '</div>' + pills(sin) + (accion ? '<div class="acc">' + accion + '</div>' : '') : '') +
            grupoR('rechazados', plural((r.rechazados || []).length, 'rechazado', 'rechazados')) +
            grupoR('pendientes', plural((r.pendientes || []).length, 'todavía no vuelve', 'todavía no vuelven')) +
            grupoR('errores', plural((r.errores || []).length, 'no se pudo revisar', 'no se pudieron revisar')) +
            '<div class="acc">' + bt('cancelar', 'Cerrar', 'sm') + '</div></div>';
    }
    function planHTML(p) {
        if (!p) return '';
        if (p.pest !== PEST) return p.fase === 'fin' ? '' : '<div class="plan"><b>En curso en otra pestaña</b>' + esc(p.msg) + '<div class="acc">' + bt('cancelar', 'Cancelar', 'sm') + '</div></div>';
        if (p.tipo === 'llegadas') return llegadasHTML(p);
        if (p.tipo === 'firmado' && p.modo === 'todos') return firmadosHTML(p);
        const titulo = (p.tipo === 'guardar' ? 'Guardar el firmado · ID ' : p.tipo === 'firmado' ? 'Buscar el firmado · ID ' : p.tipo === 'original' ? 'Traer el original · ID ' : 'Despachar · ID ') + (p.sol || {}).num;
        let acc = '';
        if (p.fase === 'repetido') acc = (p.creado ? bt('esa', 'Despachar el que ya está', 'p sm') : '') + bt('igual', 'Crear otro', 'sm') + bt('cancelar', 'No crear', 'sm');
        else if (p.fase === 'dudoso') acc = bt('sidesp', 'Sí, se despachó', 'p sm') + bt('nodesp', 'No se despachó', 'sm');
        else if (p.fase === 'fin') acc = bt('cancelar', 'Cerrar', 'sm');
        else if (p.estado === 'error') acc = bt('reintentar', 'Reintentar', 'p sm') + bt('cancelar', 'Cancelar', 'sm');
        else acc = bt('cancelar', 'Cancelar', 'sm');
        return '<div class="plan ' + esc(p.estado) + '"><b>' + esc(titulo) + '</b>' + esc(p.msg) + '<div class="acc">' + acc + '</div></div>';
    }
    /* — lo nuevo: cuántos son y de quién. Se puede dejar solo un nombre (o varios) antes de descargar — */
    let grupos = null;                                  // nombres elegidos en el panel; null = todos
    const A_MANO = 'Agregados a mano';
    const aMano = c => !!c.manual && !c.remitente;
    const grupo = c => (aMano(c) ? A_MANO : nombreBonito(c.remitente));
    function porGrupo(l) {
        const n = {}; l.forEach(c => { const q = grupo(c); n[q] = (n[q] || 0) + 1; });
        return Object.keys(n).sort((a, b) => (a === A_MANO) - (b === A_MANO)).map(q => [q, n[q]]);
    }
    function delPanel(l) {
        if (grupos) { const hay = new Set(porGrupo(l).map(x => x[0])); grupos = new Set([...grupos].filter(q => hay.has(q))); if (!grupos.size || grupos.size === hay.size) grupos = null; }
        return grupos ? l.filter(c => grupos.has(grupo(c))) : l;
    }
    function textoDescargar(l, van) {
        if (!grupos) return l.length === 1 ? 'Descargar para revisar' : 'Descargar los ' + l.length + ' para revisar';
        const quien = [...grupos];
        if (quien.length > 1) return 'Descargar los ' + van.length + ' marcados';
        if (quien[0] === A_MANO) return van.length === 1 ? 'Descargar el agregado a mano' : 'Descargar los ' + van.length + ' agregados a mano';
        return (van.length === 1 ? 'Descargar el de ' : 'Descargar los ' + van.length + ' de ') + quien[0];
    }
    /* — las tres pestañas del panel: Llegadas, Despacho y Firma — */
    let pestana = '';
    try { pestana = W.sessionStorage.getItem('gc_tab') || ''; } catch (e) { /* la primera */ }
    function verPestana(v) { pestana = v; try { W.sessionStorage.setItem('gc_tab', v); } catch (e) { /* nada */ } }
    const hayBajada = p => !!(p && p.tipo === 'llegadas' && p.fase !== 'fin' && p.pest === PEST);
    function pestanas(e) {
        const l = [], cola = miCola();
        const faltan = sinDescargar().length;
        if ((e && e.receptor) || cola.length || faltan) l.push(['llegadas', 'Llegadas', (e && e.receptor ? pendientes().length : 0) + porRevisarCola().length + faltan]);
        if (e) l.push(['despacho', 'Despacho', (e.porDespachar || []).length + (e.porUnir || []).length], ['firma', 'Firma', (e.porFirma || []).length + faltantes('firmado').length]);
        return l;
    }
    const activa = l => (l.some(x => x[0] === pestana) ? pestana : (l[0] || [''])[0]);
    function pestanasHTML(e) {
        const l = pestanas(e), on = activa(l);
        return l.length < 2 ? '' : '<div class="tabs" role="tablist">' + l.map(x => '<button type="button" role="tab" aria-selected="' + (x[0] === on) + '" class="tab' + (x[0] === on ? ' on' : '') + '" data-a="pestana" data-q="' + x[0] + '">' + x[1] + '<i>' + x[2] + '</i></button>').join('') + '</div>';
    }
    /* la hora de la última lectura de la bandeja y el botón para leerla de nuevo */
    function revisado() {
        const n = gget(K_NUEVOS, null);
        if (!n || !n.rev || n.revU !== yoSgd()) return 'Sin revisar todavía';
        const d = new Date(n.rev), dos = v => ('0' + v).slice(-2), hoy = d.toDateString() === new Date().toDateString();
        return 'Revisado ' + (hoy ? 'hoy' : 'el ' + dos(d.getDate()) + '-' + dos(d.getMonth() + 1)) + ' a las ' + dos(d.getHours()) + ':' + dos(d.getMinutes());
    }
    function cimaHTML(e, p) {
        if (diag || eligiendo || rem || activa(pestanas(e)) !== 'llegadas') return '';
        if (verQuitados) return '<div class="cima"><b>Quitados · ' + quitados().length + '</b>' + bt('q-volver', 'Volver', 'sm') + '</div>';
        return e && e.receptor && !hayBajada(p) ? '<div class="cima"><span>' + revisado() + '</span>' + bt('actualizar', ic('girar', 13) + ' Actualizar', 'sm') + '</div>' : '';
    }
    const filaCola = (x, boton) => '<div class="ex"><div class="q"><b>' + esc(x.exp.split('/')[0]) + '</b><small>' +
        esc([x.guardar ? 'ID ' + x.guardar.num : nombreBonito(x.remitente) || 'Agregado a mano', x.archivos.length ? plural(x.archivos.length, 'archivo', 'archivos') : ''].filter(Boolean).join(' · ')) + '</small></div>' +
        (x.problema ? '<span class="tag mal">' + CORTO_MOTIVO[x.problema] + '</span>' : '') + boton + '</div>';
    const quitadosHTML = () => '<p class="nota arriba">Se guardan 7 días y después se borran solos.</p>' + quitados().map(x => filaCola(x, bt('devolver', 'Devolver', 'sm', x.id))).join('');
    /* — lo que está en Gestión y no llegó a la carpeta del servidor (subido fuera de la oficina) — */
    const extDe = n => (/\.([a-z0-9]{2,5})$/i.exec(n || '') || ['', ''])[1].toLowerCase();
    const enSalida = (origen, id, tipo) => (gget(K_SALIDA, []) || []).some(x => x.origen === origen && x.msg.t === 'guardado' && x.msg.id === id && x.msg.tipo === tipo);
    function faltantes(tipo) { const { origen, e } = origenActual(); return ((e || {}).porGuardar || []).filter(s => s.falta && s.falta[tipo] && !enSalida(origen, s.id, tipo)); }
    function sinDescargar() { const c = {}; porRevisarCola().forEach(x => { if (x.guardar) c[x.guardar.id] = 1; }); return faltantes('recibido').filter(s => !c[s.id]); }
    function anotarSinBandeja(origen, id, si) { const m = gget(K_SIN_BANDEJA, {}) || {}; if (si) m[origen + '|' + id] = Date.now(); else delete m[origen + '|' + id]; gset(K_SIN_BANDEJA, m); }
    const sinBandeja = (origen, id) => !!(gget(K_SIN_BANDEJA, {}) || {})[origen + '|' + id];
    function quitarFaltante(origen, id, tipo) {
        const e = estadoDe(origen); if (!e) return;
        guardarEstado(origen, { porGuardar: (e.porGuardar || []).map(x => { if (x.id !== id) return x; const f = Object.assign({}, x.falta); delete f[tipo]; return Object.assign({}, x, { falta: f }); }).filter(x => Object.keys(x.falta || {}).length) });
        anotarSinBandeja(origen, id, false);
    }
    const pillFalta = (texto, mal, ayuda) => '<span class="tag falta' + (mal ? ' mal' : '') + '" data-tip="' + esc(ayuda) + '">' + texto + '</span>';
    const PILL_CARPETA = pillFalta('falta carpeta', false, 'Falta descargar para crear la carpeta en el servidor');
    /* qué le falta a la carpeta para poder escribir en ella (null = lista) */
    function trabaCarpeta(origen) {
        const web = (estadoDe(origen) || {}).carpeta;
        if (carp.estado === 'ok' && mismaCarpeta(carp.nombre, web)) return null;
        if (carp.estado === 'nosoporta') return { t: 'Este navegador no deja guardar en carpetas: adjúntalo en la web.' };
        if (carp.estado === 'permiso') return { t: 'Falta el permiso de la carpeta.', a: 'permiso', b: 'Dar permiso a la carpeta' };
        if (carp.estado === 'sin' || carp.estado === 'ok') return web ? { t: 'Elige la carpeta «' + web + '», la misma de la web.', a: 'elegir', b: 'Elegir la carpeta' } : { t: 'Enlaza antes la carpeta en la web (Mi cuenta).' };
        return null;
    }
    function avisoCarpeta(origen) {
        const t = trabaCarpeta(origen);
        return t ? '<div class="plan espera">' + esc(t.t) + (t.a ? '<div class="acc">' + bt('carpeta-' + t.a, t.b, 'p sm') + '</div>' : '') + '</div>' : '';
    }
    function faltaLlegadas(l, principal) {
        const { origen } = origenActual(), conExp = l.filter(s => numExp(s.expediente || s.exp));
        return '<div class="grupo"><span>Falta crear la carpeta · ' + l.length + '</span></div>' + l.map(s => '<div class="ex"><div class="q"><b>' + esc((s.exp || 'Sin expediente').split('/')[0]) + '</b><small>' + esc('ID ' + s.num + ' · ' + s.nombre) + '</small></div>' +
            (!numExp(s.expediente || s.exp) ? pillFalta('sin expediente', true, 'No se puede buscar en el SGD: adjúntalo en la web') : sinBandeja(origen, s.id) ? pillFalta('no está en la bandeja', true, 'No está en tu bandeja de entrada: adjúntalo en la web') : PILL_CARPETA) + '</div>').join('') +
            (conExp.length ? bt('guardar-bajar', ic('bajar') + ' Descargar para guardar', (principal ? 'p' : 'borde') + ' w') : '');
    }
    function bajarParaGuardar(origen) {
        const l = sinDescargar().filter(s => numExp(s.expediente || s.exp));
        if (!l.length) return;
        l.forEach(s => anotarSinBandeja(origen, s.id, false));
        empezar({ tipo: 'llegadas', modo: 'cola', origen, fase: 'bajar', paraGuardar: true, i: 0, cand: l.map(s => ({
            k: 'g|' + origen + '|' + s.id + '|' + nuevaClave(), exp: expDe(s), num: numExp(s.expediente || s.exp), manual: true, remitente: '', ingreso: '', fecha: '', otras: [],
            guardar: { id: s.id, num: s.num, anio: s.falta.recibido.anio, archivos: s.falta.recibido.archivos } })) });
    }
    function sacarDeCola(x) { borrarArchivos(x).catch(() => {}); guardarCola(leerCola().filter(q => q.id !== x.id)); pintar(); }
    /* escribe en <carpeta>\<año>\<sub>\ y comprueba el tamaño de lo escrito. Devuelve { ok } o { ok: false, motivo } */
    async function escribirEnCarpeta(origen, anio, sub, archivos) {
        let t; const limite = new Promise(r => { t = setTimeout(() => r({ ok: false, motivo: 'la carpeta no respondió' }), 40000); });
        const escribir = async () => {
            const h = hayApiCarpeta() ? await carpetaGuardada() : null;
            if (!h || !mismaCarpeta(h.name, (estadoDe(origen) || {}).carpeta)) return { ok: false, motivo: 'la carpeta elegida no es la de la web' };
            let q = 'prompt'; try { q = await h.queryPermission(OPC_CARPETA); } catch (e) { /* sin permiso */ }
            if (q !== 'granted') return { ok: false, motivo: 'falta el permiso de la carpeta' };
            if (!/^\d{4}$/.test(String(anio))) return { ok: false, motivo: 'no se conoce el año' };
            const d = await (await h.getDirectoryHandle(String(anio), { create: true })).getDirectoryHandle(sub, { create: true });
            for (const a of archivos) {
                const f = await d.getFileHandle(a.nombre, { create: true }), w = await f.createWritable();
                await w.write(a.bytes); await w.close();
                if ((await f.getFile()).size !== a.bytes.byteLength) return { ok: false, motivo: 'lo escrito no quedó completo' };
            }
            return { ok: true };
        };
        try { return await Promise.race([escribir(), limite]); }
        catch (e) { return { ok: false, motivo: (e && e.message) || 'no se pudo escribir' }; }
        finally { clearTimeout(t); }
    }
    async function guardarRevisado(x) {
        const van = x.archivos.filter(a => a.va), g = x.guardar;
        if (!van.length || rv.ocupado) return;
        rv.ocupado = true;
        try {
            const leidos = [];
            for (const a of van) {
                const b = await leerArchivo(x.id + '|' + a.k);
                if (!b) return aviso('Falta la copia de «' + a.nombre + '»: descarga de nuevo el expediente.');
                leidos.push({ a, bytes: new Uint8Array(b) });
            }
            const unen = leidos.filter(z => unible(z.a)), aparte = leidos.filter(z => !unible(z.a)), salida = [];
            // una foto sola queda como foto, salvo que la web esperaba un PDF
            if (unen.length > 1 || (unen.length === 1 && unen[0].a.tipo !== 'pdf' && extDe(g.archivos[0]) === 'pdf')) salida.push({ bytes: await unirPdf(unen), ext: 'pdf' });
            else if (unen.length) salida.push({ bytes: unen[0].bytes, ext: unen[0].a.tipo });
            aparte.forEach(z => salida.push({ bytes: z.bytes, ext: extDe(z.a.nombre) || 'bin' }));
            const archivos = salida.map((z, i) => ({ nombre: 'ID' + g.num + (i ? ' anexo ' + (i + 1) : '') + '.' + z.ext, bytes: z.bytes }));
            // puede que otra pestaña ya lo haya guardado mientras se unía
            if (!leerCola().some(q => q.id === x.id && q.estado === 'revisar')) return pintarRevision();
            const r = await escribirEnCarpeta(x.origen, g.anio, 'ID', archivos);
            if (!r.ok) return aviso('No se guardó: ' + r.motivo + '.');
            if (!aLaWeb(x.origen, { t: 'guardado', id: g.id, tipo: 'recibido', archivos: g.archivos, principal: archivos[0].nombre })) return aviso('Quedó en la carpeta, pero no se pudo avisar a la web.');
            quitarFaltante(x.origen, g.id, 'recibido');
            evento('revision', { expediente: x.exp, decision: 'guardado', marcados: van.map(a => a.nombre) });
            if (rv) rv.vistos.add(x.id);
            cambiarEnCola(x.id, { estado: 'guardado' }); borrarArchivos(x).catch(() => {});
            if (rv) { pintar(); siguiente(); } else { depurarCola(); pintar(); }
        } catch (e) { aviso('No se pudo guardar: ' + ((e && e.message) || e)); }
        finally { if (rv) rv.ocupado = false; }
    }
    /* el firmado que faltaba: se saca del expediente por su número y se deja con el nombre que espera la web */
    async function correrGuardarFirmado(p) {
        const s = p.sol, falta = s.falta.firmado;
        if (p.fase === 'buscar') {
            paso(p, 'Buscando ' + s.exp + ' en la bandeja');
            if (!(await abrir(p, s.exp))) return volver(p, 'aviso', s.exp + ' no está en tu bandeja de entrada: adjúntalo en la web.');
        }
        vigente(p);
        const e = await esperar(expedienteDePagina, 30000); if (!e || !mismoExp(e, expDe(s))) alto('El expediente abierto no es ' + s.exp + '.');
        paso(p, 'Buscando el documento firmado');
        const docs = await esperar(documentos, 20000); if (!docs) alto('No encontré «Documentos en Trámite» en el expediente.');
        const solo = t => String(t || '').split('/')[0].replace(/\D/g, ''), num = solo(s.docNum);
        const firmados = docs.filter(d => d.ver && /FIRMADO/.test(d.estado) && solo(d.interno) === num);
        if (!num || !firmados.length) return volver(p, 'aviso', 'No encontré en ' + s.exp + ' el documento firmado N° ' + (s.docNum || '(sin número)') + ': adjúntalo en la web.');
        paso(p, 'Guardando el documento firmado');
        const pdf = await pedirPdf(firmados[firmados.length - 1].ver); vigente(p);
        const r = await escribirEnCarpeta(p.origen, falta.anio, 'Oficios y REX', [{ nombre: falta.archivos[0], bytes: deBase64(pdf.base64) }]);
        if (!r.ok) return volver(p, 'aviso', 'ID ' + s.num + ' no se guardó: ' + r.motivo + '.');
        if (!aLaWeb(p.origen, { t: 'guardado', id: s.id, tipo: 'firmado', archivos: falta.archivos })) alto('Quedó en la carpeta, pero no se pudo avisar a la web.');
        quitarFaltante(p.origen, s.id, 'firmado');
        return volver(p, 'listo', 'El firmado del ID ' + s.num + ' quedó guardado en la carpeta.');
    }
    function faltaFirma() {
        const l = faltantes('firmado'), { origen } = origenActual(), p = leerPlan(), ocupado = !!(p && p.fase !== 'fin' && p.estado !== 'error');
        if (!l.length) return '';
        return avisoCarpeta(origen) + '<div class="grupo"><span>Falta crear la carpeta · ' + l.length + '</span></div>' + l.map(s => '<div class="ex"><div class="q"><b>ID ' + esc(s.num) + '</b> ' + pillFalta('falta carpeta', false, 'Falta guardar el firmado en el servidor') + '<small>' + esc(s.exp + ' · ' + s.nombre) + '</small></div>' +
            '<button type="button" class="btn p sm" data-a="guardar-firmado" data-id="' + s.id + '"' + (ocupado || trabaCarpeta(origen) ? ' disabled' : '') + '>Guardar en carpeta</button></div>').join('');
    }
    function llegadasLista(e) {
        const todas = porRevisarCola(), cola = todas.filter(x => !x.guardar), paraCarpeta = todas.filter(x => x.guardar), faltan = sinDescargar();
        let h = '';
        if (e && e.receptor) {
            const nv = gget(K_NUEVOS, null), l = pendientes(), n = l.length;
            const mas = nv && nv.masHojas ? '<div class="mas"><span>Puede haber más en las hojas siguientes.</span>' + bt('llegadas', ic('lupa', 13) + ' Revisar todas', 'sm') + '</div>' : '';
            if (n) {
                const van = delPanel(l);
                h += '<div class="grupo"><span>Sin descargar · ' + n + '</span><button type="button" class="enlace" data-a="elegir">Elegir cuáles</button></div>' +
                    '<div class="chips">' + porGrupo(l).map(x => '<button type="button" class="chip' + (x[0] === A_MANO ? ' mano' : '') + (grupos && grupos.has(x[0]) ? ' on' : '') + '" data-a="grupo" data-q="' + esc(x[0]) + '" aria-pressed="' + !!(grupos && grupos.has(x[0])) + '">' + esc(x[0]) + '<i>' + x[1] + '</i></button>').join('') + '</div>' + mas +
                    bt('descargar', ic('bajar') + ' ' + esc(textoDescargar(l, van)), (cola.length ? 'borde' : 'p') + ' w') +
                    '<p class="nota">' + (grupos ? 'Pulsa otro nombre para sumarlo, o el mismo para volver a todos.' : 'Al descargarlos quedan como leídos en el SGD. Todavía no se envían.') + '</p>';
            } else {
                h += mas;
                if (!todas.length && !faltan.length) h += '<div class="nada">' + (nv && nv.revU === yoSgd() ? 'No hay expedientes sin leer de tus remitentes.' : 'Abre la bandeja de entrada y se revisa sola.') + '</div>';
            }
        }
        if (cola.length) h += '<div class="grupo"><span>Descargados, sin enviar · ' + cola.length + '</span></div>' + cola.map(x => filaCola(x, bt('quitar', ic('x', 12) + ' Quitar', 'sm', x.id))).join('');
        const { origen } = origenActual();
        if (paraCarpeta.length || faltan.length) h += avisoCarpeta(origen);
        if (paraCarpeta.length) h += '<div class="grupo"><span>Descargados, sin guardar · ' + paraCarpeta.length + '</span></div>' + paraCarpeta.map(x => filaCola(x, bt('quitar', ic('x', 12) + ' Quitar', 'sm', x.id))).join('');
        if (faltan.length) h += faltaLlegadas(faltan, !(e && e.receptor && pendientes().length) && !todas.length);
        return h;
    }
    /* lo que queda siempre a la vista en «Llegadas»: el botón de revisar y «Traer» */
    function fijoHTML(e, p) {
        if (diag || eligiendo || rem || verQuitados || activa(pestanas(e)) !== 'llegadas' || hayBajada(p)) return '';
        const cola = porRevisarCola(), n = cola.length, todos = cola.every(x => !x.problema);    // «enviar» solo si todos se pueden enviar
        const traer = e && e.receptor && !(p && p.fase !== 'fin' && p.estado !== 'error');
        const guardan = n && cola.every(x => x.guardar), envian = todos && !cola.some(x => x.guardar);
        return (n ? '<div class="accion">' + bt('revisar', ic('ojo') + ' ' + (guardan ? (n === 1 ? 'Revisar y guardar el descargado' : 'Revisar y guardar los ' + n) : n === 1 ? (envian ? 'Revisar y enviar el descargado' : 'Revisar el descargado') : (envian ? 'Revisar y enviar los ' : 'Revisar los ') + n), 'p w') + '</div>' : '') + (traer ? '<div class="traer">' + traerHTML() + '</div>' : '');
    }
    const filaID = (s, boton, nota) => '<div class="ex"><div class="q"><b>ID ' + esc(s.num) + '</b>' + (nota ? ' <span class="tag' + (nota === 'rechazado' ? ' mal' : '') + '">' + esc(nota) + '</span>' : '') + '<small title="' + esc(s.nombre) + '">' + esc(s.exp) + ' · ' + esc(s.nombre) + '</small></div>' + boton + '</div>';
    function despachoHTML(e) {
        const unir = e.porUnir || [], desp = e.porDespachar || [];
        let h = '';
        if (unir.length) h += '<div class="grupo"><span>Por unir</span></div>' + unir.map(s => filaID(s, bt('unidos', 'Ya los uní', 'borde sm', s.id))).join('') + '<p class="nota">La unión se hace en el SGD con «Unir Expedientes»; después márcalo aquí.</p>';
        const { origen } = origenActual();
        const porDesp = s => {
            const f = falloDe(origen, s); if (!f) return filaID(s, bt('despachar', 'Despachar', 'p sm', s.id));
            const d = new Date(f.ts), dos = n => ('0' + n).slice(-2), dia = d.toDateString() === new Date().toDateString() ? 'hoy' : 'el ' + dos(d.getDate()) + '-' + dos(d.getMonth() + 1);
            return filaID(s, bt('ficha-fallo', ic('alerta', 14) + ' Abrir la ficha', 'ojo sm', s.id)) + '<div class="globo" role="tooltip"><b>No se pudo enviar · ' + dia + ' a las ' + dos(d.getHours()) + ':' + dos(d.getMinutes()) + '</b>' + esc(f.motivo) + '</div>';
        };
        return h + '<div class="grupo"><span>Por despachar</span></div>' + (desp.length ? desp.map(porDesp).join('') : '<div class="nada">Nada por despachar.</div>');
    }
    /* qué falta para que la extensión guarde los firmados directo en la carpeta de red */
    function carpetaHTML(e) {
        if (carp.estado === 'cargando') return '';
        const web = e.carpeta, otra = carp.nombre && !mismaCarpeta(carp.nombre, web);
        if (carp.estado === 'nosoporta') return '<p class="nota">Este navegador no deja guardar en carpetas desde la extensión: la web guarda los firmados.</p>';
        if (!web && carp.estado === 'sin') return '<p class="nota">Para que la extensión guarde los firmados, enlaza antes la carpeta en la web (Mi cuenta).</p>';
        if (otra) return '<div class="plan espera"><b>La carpeta elegida no es la de la web</b>Aquí tienes «' + esc(carp.nombre) + '» y en la web está «' + esc(web) + '». Elige «' + esc(web) + '» para guardar los firmados.<div class="acc">' + bt('carpeta-elegir', 'Elegir la carpeta', 'p sm') + '</div></div>';
        if (carp.estado === 'sin') return '<div class="plan espera"><b>Elige la carpeta de los firmados</b>Elige la carpeta «' + esc(web) + '», la misma de la web. Se hace una sola vez en este computador.<div class="acc">' + bt('carpeta-elegir', 'Elegir la carpeta', 'p sm') + '</div></div>';
        if (carp.estado === 'permiso') return '<div class="plan espera"><b>Falta el permiso de la carpeta</b>El navegador lo pide una vez cada vez que lo abres.<div class="acc">' + bt('carpeta-permiso', 'Dar permiso a la carpeta', 'p sm') + '</div></div>';
        return '<p class="nota ok">Los firmados se guardan en la carpeta «' + esc(carp.nombre) + '».</p>';
    }
    function firmaHTML(e) {
        const firma = e.porFirma || [], leido = lecturas(), enBandejaAhora = pagina() === 'bandeja' ? filas().map(tr => txt(celdaExp(tr) || '')) : [], p = leerPlan();
        const ocupado = !!(p && p.fase !== 'fin' && p.estado !== 'error');
        return carpetaHTML(e) + '<div class="encab"><span>Esperando firma: ' + firma.length + '</span>' + (firma.length ? '<button type="button" class="btn p sm" data-a="firmados-todos"' + (ocupado ? ' disabled' : '') + '>' + ic('lupa', 13) + ' Buscar todos</button>' : '') + '</div>' +
            (firma.length ? firma.map(s => filaID(s, bt('firmado', 'Buscar el firmado', 'borde sm', s.id), leido[s.id] || (enBandejaAhora.some(t => mismoExp(t, expDe(s))) ? 'volvió' : ''))).join('') : '<div class="nada">Nada esperando firma.</div>') + faltaFirma();
    }
    function descargar(origen, lista, abrirAl) {
        if (!lista.length) return false;
        const bien = empezar({ tipo: 'llegadas', modo: 'cola', origen, fase: 'bajar', cand: lista.map(c => Object.assign({}, c)), i: 0, abrirAl: !!abrirAl });
        if (bien) { grupos = null; guardarCola(leerCola().filter(x => x.estado === 'revisar' || x.estado === 'no')); pintar(); }   // lo quitado se conserva
        return bien;
    }
    const marcadosDe = l => l.filter(c => eligiendo.no[c.k] !== true);
    /* — traer un expediente por su número, esté leído o no, sea de quien sea — */
    let traerTexto = '';
    const traerHTML = () => '<div class="campo"><input type="text" data-traer value="' + esc(traerTexto) + '" placeholder="Traer: E214777" aria-label="Traer un expediente por su número">' +
        '<button type="button" class="btn mm" data-a="agregar" title="Agregar a la lista" aria-label="Agregar a la lista">' + ic('mas', 16) + '</button>' + bt('traer', ic('bajar', 13) + ' Traer', 'borde sm') + '</div>';
    function escrito() {
        const m = /^\s*E?\s*(\d{1,8})\s*(?:\/\s*(\d{4}))?\s*$/i.exec(traerTexto);
        if (!m) { aviso('Escribe el número del expediente, por ejemplo E214777.'); return null; }
        // un número corto sin año (los de enero) calza con miles de otros: se busca el de este año
        const anio = m[2] || (m[1].length < 5 ? String(new Date().getFullYear()) : ''), exp = 'E' + m[1] + (anio ? '/' + anio : '');
        return { k: exp + '|m' + nuevaClave(), exp, num: m[1], manual: true, remitente: '', ingreso: '', fecha: '', otras: [] };
    }
    function traerExpediente(origen) {
        const c = escrito(); if (!c) return;
        evento('traer', { expediente: c.exp });
        if (descargar(origen, [c], true)) { traerTexto = ''; pintar(); }
    }
    function agregarExpediente() {
        const c = escrito(); if (!c) return;
        if (pendientes().some(x => mismoExp(x.exp, c.exp))) return aviso(c.exp + ' ya está en la lista.');
        if (porRevisarCola().some(x => mismoExp(x.exp, c.exp))) return aviso(c.exp + ' ya está descargado, por revisar.');
        const n = gget(K_NUEVOS, null) || {};
        gset(K_NUEVOS, Object.assign({}, n, { lista: (n.lista || []).concat(Object.assign(c, { u: yoSgd() })), ts: Date.now(), masHojas: !!n.masHojas }));
        traerTexto = ''; evento('agregar', { expediente: c.exp }); pintar();
    }
    function elegirHTML() {
        const l = pendientes(), m = marcadosDe(l), todos = m.length === l.length;
        const chip = (a, t, on, n, q) => '<button type="button" class="chip' + (n ? '' : ' solo') + (q === A_MANO ? ' mano' : '') + (on ? ' on' : '') + '" data-a="' + a + '"' + (q ? ' data-q="' + esc(q) + '"' : '') + '>' + esc(t) + (n ? '<i>' + n + '</i>' : '') + '</button>';
        return '<h4><span>Elegir cuáles</span>' + bt('volver', 'Volver', 'sm') + '</h4><div class="chips">' + chip('ch-todos', 'Todos', todos) +
            porGrupo(l).map(x => chip('ch-nombre', x[0], !todos && l.filter(c => grupo(c) === x[0]).every(c => !eligiendo.no[c.k]), x[1], x[0])).join('') +
            chip('ch-ninguno', 'Ninguno', !m.length) + '</div><div class="lista">' +
            l.map(c => '<label class="ck"><input type="checkbox" data-k="' + esc(c.k) + '"' + (eligiendo.no[c.k] ? '' : ' checked') + '><b>' + esc(c.exp) + '</b><small>' + esc(aMano(c) ? 'Agregado a mano' : nombreBonito(c.remitente) + (c.fecha ? ' · ' + diaMes(c.fecha) : '')) + '</small></label>').join('') + '</div>';
    }
    /* — remitentes (solo el administrador): se editan aquí y la web los guarda en el servidor — */
    const remPendiente = () => (gget(K_SALIDA, []) || []).find(x => x.msg && x.msg.t === 'remitentes') || null;
    const remBase = e => { const p = remPendiente(); return (p ? p.msg.lista : ((e || {}).sgd || {}).remitentes) || []; };
    const mismaLista = (a, b) => a.length === b.length && a.every((x, i) => norm(x) === norm(b[i]));
    function remHTML(e) {
        const pend = remPendiente(), hecho = rem.enviado && !pend;
        return '<b>Remitentes que traen solicitudes</b><p class="nota" style="margin:2px 0 8px">«Llegadas» baja solo los expedientes sin leer de estas personas. El cambio vale para todos.</p>' +
            (rem.lista.length ? rem.lista.map((n, i) => '<div class="rm"><span>' + esc(n) + '</span>' + bt('rem-quitar', ic('x', 12) + ' Quitar', 'sm', i) + '</div>').join('') : '<div class="nada">No hay remitentes: «Llegadas» no encontrará nada.</div>') +
            '<div class="campo" style="margin-top:8px"><input type="text" data-rem value="' + esc(rem.nuevo) + '" placeholder="Nombre como aparece en el SGD" aria-label="Agregar remitente">' + bt('rem-agregar', ic('mas', 12) + ' Agregar', 'sm') + '</div>' +
            (rem.error ? '<p class="nota" style="color:#b3261e">' + esc(rem.error) + '</p>' : '') +
            (pend ? '<div class="plan aviso" style="margin-top:10px"><b>Pendiente de guardar</b>Abre la web de Gestión en alguna pestaña: se guarda apenas la veas. Mientras tanto «Llegadas» usa la lista de antes.</div>' : '') +
            (hecho ? '<div class="plan listo" style="margin-top:10px"><b>Guardado</b>La web ya registró la lista.</div>' : '');
    }
    function pieRem(e) {
        const igual = mismaLista(rem.lista, remBase(e));
        return '<div class="pf dos">' + bt('rem-volver', 'Volver', 'sm') + '<button type="button" class="btn p sm" data-a="rem-guardar"' + (igual ? ' disabled' : '') + '>Guardar cambios</button></div>';
    }
    function remAgregar() {
        const n = rem.nuevo.replace(/\s+/g, ' ').trim(); if (!n) return;
        if (rem.lista.some(x => norm(x) === norm(n))) { rem.error = 'Ese remitente ya está en la lista.'; return pintar(); }
        if (rem.lista.length >= 30) { rem.error = 'La lista admite hasta 30 remitentes.'; return pintar(); }
        rem.lista.push(n); rem.nuevo = ''; rem.error = ''; rem.enviado = false; pintar();
    }
    function alPulsarRem(a, t) {
        const { origen, e } = origenActual();
        if (a === 'rem-abrir') { rem = { lista: remBase(e).slice(), nuevo: '', error: '', enviado: false }; abierto = true; pintar(); return; }
        if (!rem) return;
        if (a === 'rem-volver') { rem = null; pintar(); }
        else if (a === 'rem-quitar') { rem.lista.splice(Number(t.dataset.id), 1); rem.error = ''; rem.enviado = false; pintar(); }
        else if (a === 'rem-agregar') remAgregar();
        else if (a === 'rem-guardar') {
            if (rem.nuevo.trim()) remAgregar();
            if (mismaLista(rem.lista, remBase(e))) return;
            gset(K_SALIDA, (gget(K_SALIDA, []) || []).filter(x => !(x.msg && x.msg.t === 'remitentes')));
            if (!aLaWeb(origen, { t: 'remitentes', lista: rem.lista.slice() })) { rem.error = 'No se pudo guardar el cambio en Tampermonkey.'; return pintar(); }
            rem.enviado = true; rem.error = ''; pintar();
        }
    }
    function pieElegir() {
        const m = marcadosDe(pendientes()), n = m.length, a = m.filter(c => !aMano(c)).length;      // de lo agregado a mano no se sabe nada: no se anota sin abrir
        const b = (acc, t, cls, hay) => '<button type="button" class="btn ' + cls + '" data-a="' + acc + '"' + (hay ? '' : ' disabled') + '>' + t + '</button>';
        return '<div class="pie">' + b('descargar-sel', ic('bajar') + ' Descargar ' + n + ' para revisar', 'p w', n) + '<div class="acc">' + b('anotar-sel', 'Anotar ' + a + ' sin abrir', 'sm', a) + b('quitar-sel', 'Quitar ' + n + ' de pendientes', 'sm', n) + '</div></div>';
    }

    /* — las hojas de un PDF se dibujan en un marco aparte: la librería antigua del SGD rompe pdf.js en su propia página.
         El marco se crea al abrir la revisión; nada se carga antes y nada sale de este computador — */
    const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    let marco = null;
    const esperando = {};
    function dibujante() {                              // esto corre DENTRO del marco
        addEventListener('message', async ev => {
            const m = ev.data; if (!m || !m.gc) return;
            try {
                const doc = await window.pdfjsLib.getDocument({ data: m.bytes }).promise;
                const dibujar = async n => {
                    const pg = await doc.getPage(n), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(4, m.ancho / v0.width) }), c = document.createElement('canvas');
                    c.width = vp.width; c.height = vp.height;
                    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
                    await pg.render({ canvasContext: x, viewport: vp, intent: 'print' }).promise;       // «print» no depende de que la pestaña esté a la vista
                    return c.toDataURL('image/jpeg', 0.85);
                };
                const urls = [];
                if (m.hoja !== undefined) urls.push(await dibujar(m.hoja + 1));
                else for (let i = 1; i <= doc.numPages; i++) urls.push(await dibujar(i));
                parent.postMessage({ gc: m.gc, urls }, '*');
            } catch (e) { parent.postMessage({ gc: m.gc, error: String((e && e.message) || e) }, '*'); }
        });
    }
    function abrirMarco() {
        if (marco) return marco;
        window.addEventListener('message', ev => {
            const m = ev.data, p = m && m.gc && m.gc in esperando ? esperando[m.gc] : null; if (!p || (!m.urls && !m.error)) return;
            delete esperando[m.gc];
            if (m.error) p.no(new Error(m.error)); else p.ok(m.urls);
        });
        return (marco = new Promise(ok => {
            const f = document.createElement('iframe');
            f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
            f.style.cssText = 'position:fixed;left:-20000px;top:0;width:10px;height:10px;border:0';
            f.srcdoc = '<script src="' + PDFJS + 'pdf.min.js"><\/script><script src="' + PDFJS + 'pdf.worker.min.js"><\/script><script>(' + String(dibujante) + ')()<\/script>';
            f.onload = () => ok(f);
            document.documentElement.appendChild(f);
        }));
    }
    function pedirAlMarco(msg) {
        return abrirMarco().then(f => new Promise((ok, no) => {
            const id = nuevaClave(); esperando[id] = { ok, no };
            f.contentWindow.postMessage(Object.assign({ gc: id }, msg), '*');
            setTimeout(() => { if (esperando[id]) { delete esperando[id]; no(new Error('sin respuesta')); } }, 30000);
        }));
    }
    const PDFLIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
    let marcoUnir = null;
    function unidor() {                                  // esto corre DENTRO del marco
        addEventListener('message', async ev => {
            const m = ev.data; if (!m || !m.gcu) return;
            let va = '';
            try {
                const L = window.PDFLib, doc = await L.PDFDocument.create();
                for (const z of m.partes) {
                    va = z.nombre;
                    if (z.tipo === 'pdf') {
                        const o = await L.PDFDocument.load(z.bytes);
                        (await doc.copyPages(o, o.getPageIndices())).forEach(h => doc.addPage(h));
                    } else {
                        const img = await createImageBitmap(new Blob([z.bytes])), esc = Math.min(1, 3000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
                        c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc);
                        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
                        const jpg = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9)), foto = await doc.embedJpg(await jpg.arrayBuffer()), ancho = c.width > c.height ? 842 : 595, alto = ancho * c.height / c.width;
                        doc.addPage([ancho, alto]).drawImage(foto, { x: 0, y: 0, width: ancho, height: alto });
                    }
                }
                parent.postMessage({ gcu: m.gcu, bytes: await doc.save() }, '*');
            } catch (e) { parent.postMessage({ gcu: m.gcu, error: 'no se pudo unir «' + va + '»: puede estar protegido o dañado; adjúntalo en la web' }, '*'); }
        });
    }
    const uniendo = {};
    function abrirUnidor() {
        if (marcoUnir) return marcoUnir;
        window.addEventListener('message', ev => {
            const m = ev.data, p = m && m.gcu ? uniendo[m.gcu] : null; if (!p || (!m.bytes && !m.error)) return;
            delete uniendo[m.gcu];
            if (m.error) p.no(new Error(m.error)); else p.ok(new Uint8Array(m.bytes));
        });
        return (marcoUnir = new Promise(ok => {
            const f = document.createElement('iframe');
            f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
            f.style.cssText = 'position:fixed;left:-20000px;top:0;width:10px;height:10px;border:0';
            f.srcdoc = '<script src="' + PDFLIB + '"><\/script><script>(' + String(unidor) + ')()<\/script>';
            f.onload = () => ok(f);
            document.documentElement.appendChild(f);
        }));
    }
    function unirPdf(leidos) {
        return abrirUnidor().then(f => new Promise((ok, no) => {
            const id = nuevaClave(); uniendo[id] = { ok, no };
            f.contentWindow.postMessage({ gcu: id, partes: leidos.map(z => ({ nombre: z.a.nombre, tipo: z.a.tipo, bytes: z.bytes })) }, '*');
            setTimeout(() => { if (uniendo[id]) { delete uniendo[id]; no(new Error('no se pudo unir (sin respuesta); revisa la conexión')); } }, 60000);
        }));
    }
    const vistas = {};                                  // 'id|k' → { urls } de cada hoja, o { error }
    function anotarHojas(id, k, n) {
        const l = leerCola(), x = l.find(q => q.id === id), a = x && x.archivos.find(z => z.k === k);
        if (a && a.hojas !== n) { a.hojas = n; a.fuera = (a.fuera || []).filter(j => j < n); guardarCola(l); }
    }
    function prepararHojas(x) {
        if (x.estado !== 'revisar') return;
        x.archivos.forEach(a => {
            const c = x.id + '|' + a.k;
            if (!unible(a) || vistas[c]) return;
            const h = vistas[c] = {};
            leerArchivo(c).then(b => {
                if (!b) throw new Error('sin copia');
                return a.tipo === 'pdf' ? pedirAlMarco({ bytes: b, ancho: 200 }) : [URL.createObjectURL(new Blob([b], { type: a.tipo === 'jpg' ? 'image/jpeg' : 'image/png' }))];
            }).then(urls => { h.urls = urls; anotarHojas(x.id, a.k, urls.length); }).catch(() => { h.error = true; }).then(() => { if (rv) pintarRevision(); });
        });
    }

    /* ═══════════════ La ventana de revisión: una carpeta por expediente, vista previa y recién ahí se envía ═══════════════ */
    let rv = null;                                      // { id: expediente abierto, i: archivo a la vista }
    const sirveA = a => !!a.tipo && a.peso <= MAXIMO;
    const primerArchivo = x => (x.archivos.length ? Math.max(0, x.archivos.findIndex(a => a.va)) : -1);
    const marcadosEn = x => x.archivos.filter(a => a.va).length;
    function estadoCarpeta(x) {
        if (x.estado === 'enviado') return ['ok', ic('ok', 12) + 'Enviado'];
        if (x.estado === 'anotado') return ['ok', ic('ok', 12) + 'Anotado'];
        if (x.estado === 'guardado') return ['ok', ic('ok', 12) + 'Guardado'];
        if (x.guardar && x.estado === 'revisar' && !x.problema) return ['', 'ID ' + x.guardar.num];
        if (x.estado === 'no') return ['mal', 'No se envió'];
        if (x.problema) return ['mal', CORTO_MOTIVO[x.problema] || 'Con problema'];
        return ['', plural(x.archivos.length, 'archivo', 'archivos')];
    }
    const yaDecidido = x => (x.estado === 'guardado' ? 'Quedó guardado en la carpeta.' : x.estado === 'enviado' ? 'Ya se envió a Gestión.' : x.estado === 'anotado' ? 'Quedó anotado en Gestión, sin documento.' : 'Decidiste no enviarlo.');
    function abrirRevision(id) {
        const l = enRevision(); if (!l.length || !sombra) return;
        const x = l.find(q => q.id === id) || l.find(q => q.estado === 'revisar') || l[0];
        if (!rv) {
            sombra.getElementById('rv').innerHTML = '<div class="fondo"><div class="modal" role="dialog" aria-modal="true" aria-label="Revisar antes de enviar" tabindex="-1">' +
                '<div class="ph">' + ic('ojo', 18) + '<b id="rvt"></b><button type="button" data-a="rv-cerrar" aria-label="Cerrar">' + ic('x', 16) + '</button></div>' +
                '<div class="cuerpo"><div class="izq"><div class="cab" id="rvc"></div><div class="arbol" id="rva"></div></div><div class="visor" id="rvv"></div></div>' +
                '<div class="pie" id="rvp"></div></div></div>';
            rv = { url: '', mostrado: '', vistos: new Set() };
        }
        rv.id = x.id; rv.i = primerArchivo(x); rv.plegada = false;
        // si una vez no se pudieron dibujar (por ejemplo sin internet), al abrir de nuevo se reintenta
        Object.keys(vistas).forEach(c => { if (vistas[c].error) delete vistas[c]; });
        pintarRevision(); seguirCarpeta();
        sombra.querySelector('.modal').focus();
    }
    function soltarVista() { if (rv && rv.url) { URL.revokeObjectURL(rv.url); rv.url = ''; } }
    function cerrarRevision() { if (!rv) return; soltarVista(); rv = null; sombra.getElementById('rv').innerHTML = ''; depurarCola(); pintar(); }
    function pintarRevision() {
        if (!rv) return;
        const l = enRevision(); let x = l.find(q => q.id === rv.id);
        if (!x) { x = l.find(q => q.estado === 'revisar') || l[0]; if (!x) return cerrarRevision(); rv.id = x.id; rv.i = primerArchivo(x); }
        prepararHojas(x);
        const faltan = l.filter(q => q.estado === 'revisar').length;
        sombra.getElementById('rvt').textContent = (l.every(q => q.guardar) ? 'Revisar antes de guardar · ' : l.some(q => q.guardar) ? 'Revisar · ' : 'Revisar antes de enviar · ') + plural(l.length, 'expediente', 'expedientes');
        sombra.getElementById('rvc').innerHTML = '<span>Expedientes</span><span>' + (faltan ? (faltan === 1 ? 'Falta 1' : 'Faltan ' + faltan) + ' de ' + l.length : 'No falta ninguno') + '</span>';
        const hijos = q => {
            if (q.estado !== 'revisar') return '<p class="nota">' + esc(yaDecidido(q) + (q.estado === 'no' && q.guardados ? ' Tus archivos siguen aquí.' : '')) + '</p>';
            let n = 0;
            return (q.problema && q.archivos.length ? '<p class="nota">' + esc(q.texto) + '</p>' : '') + q.archivos.map((a, i) => {
                const nota = !a.tipo ? 'no sirve en la web' : !sirveA(a) ? 'más de 8 MB' : a.va && !unible(a) ? 'va aparte: no se une' : '';
                const num = a.va && unible(a) ? '<span class="num">' + (++n) + '</span>' : '<span class="num no">' + ic('doc', 11) + '</span>';
                const mover = (acc, icono, titulo, apagado) => '<button type="button" data-a="' + acc + '" data-k="' + i + '" title="' + titulo + '" aria-label="' + titulo + ' ' + esc(a.nombre) + '"' + (apagado ? ' disabled' : '') + '>' + ic(icono, 12) + '</button>';
                return '<div class="arch' + (i === rv.i ? ' ver1' : '') + '">' + num + '<input type="checkbox" data-rvf="' + i + '"' + (a.va ? ' checked' : '') + (sirveA(a) ? '' : ' disabled') + ' aria-label="' + (q.guardar ? 'Guardar ' : 'Enviar ') + esc(a.nombre) + '">' +
                    '<div class="col"><button type="button" class="nom" data-a="rv-ver" data-k="' + i + '" title="' + esc(a.nombre) + '"><span><b>' + esc(a.nombre) + '</b><small>' + esc(peso(a.peso) + (a.hojas ? ' · ' + plural(a.hojas, 'hoja', 'hojas') : '') + (nota ? ' · ' + nota : '')) + '</small></span></button>' +
                    (unible(a) && !q.guardar ? '<button type="button" class="lee' + (a.leer ? ' si' : '') + '" data-a="rv-lee" data-k="' + i + '" aria-pressed="' + !!a.leer + '">' + (a.leer ? 'Leer' : 'No leer') + '</button>' + (a.hojas ? '<span class="cnt' + (a.leer ? '' : ' cero') + '">' + hojasQueLee(a) + ' de ' + plural(a.hojas, 'hoja', 'hojas') + '</span>' : '') : '') + '</div>' +
                    (q.archivos.length > 1 ? '<div class="orden">' + mover('rv-subir', 'arriba', 'Subir', i === 0) + mover('rv-bajar', 'abajo', 'Bajar', i === q.archivos.length - 1) + '</div>' : '') + '</div>';
            }).join('');
        };
        const arbol = sombra.getElementById('rva'), arriba = arbol.scrollTop;
        arbol.innerHTML = l.map(q => {
            const abierta = q.id === rv.id, desplegada = abierta && !rv.plegada, e = estadoCarpeta(q);
            return '<button type="button" class="carpeta' + (abierta ? ' abierta' : '') + '" data-a="rv-carpeta" data-k="' + esc(q.id) + '" aria-expanded="' + desplegada + '"><span class="fl">' + ic(desplegada ? 'abajo' : 'der', 13) + '</span><span class="di">' + ic('dir', 16) + '</span><b>' + esc(q.exp.split('/')[0]) + '</b><small class="' + e[0] + '">' + e[1] + '</small></button>' +
                (desplegada && (q.estado !== 'revisar' || q.archivos.length) ? '<div class="hijos">' + hijos(q) + '</div>' : '');
        }).join('');
        arbol.scrollTop = arriba;
        const pend = l.filter(q => q.estado === 'revisar').length, pie = sombra.getElementById('rvp');
        if (x.estado === 'revisar' && x.guardar) pie.innerHTML = pieGuardar(x);
        else if (x.estado !== 'revisar') pie.innerHTML = '<span class="van">' + (pend ? (pend === 1 ? 'Queda 1' : 'Quedan ' + pend) + ' por decidir' : 'Ya revisaste todo') + '</span>' + (pend ? bt('rv-luego', 'Siguiente por revisar', 'sm') : '') + bt('rv-cerrar', 'Cerrar', 'p sm');
        else {
            const n = marcadosEn(x), u = unidos(x).length, aparte = n - u;
            const sinLectura = u > 0 && !totalLeidas(unidos(x)), contadas = u > 0 && unidos(x).every(a => a.hojas);
            const lectura = sinLectura ? ' <b class="falta">Marca al menos una hoja para la IA.</b>' : contadas ? ' La IA lee <b>' + totalLeidas(unidos(x)) + ' de ' + plural(totalHojas(unidos(x)), 'hoja', 'hojas') + '</b>.' : '';
            pie.innerHTML = '<span class="van">' + (u > 1 ? 'Se unen en <b>un solo PDF</b>, en este orden: ' + unidos(x).map((a, i) => i + 1).join(', ') + (aparte ? ' (' + plural(aparte, 'archivo va', 'archivos van') + ' aparte)' : '') + '.'
                : esc(x.exp.split('/')[0]) + (x.archivos.length ? ': van ' + n + ' de ' + plural(x.archivos.length, 'archivo', 'archivos') + '.' : '')) + lectura + '</span>' +
                bt('rv-luego', 'Dejar para después', 'sm') + bt('rv-no', 'No enviar este expediente', 'sm') +
                (copiable(x) ? bt('rv-anotar', 'Anotar sin documento y seguir', 'p') : x.problema ? '' : '<button type="button" class="btn p" data-a="rv-enviar"' + (n && !sinLectura ? '' : ' disabled') + '>' + ic('subir') + ' Enviar a Gestión y seguir</button>');
        }
        pintarVisor(x);
    }
    function pieGuardar(x) {
        const van = x.archivos.filter(a => a.va), u = van.filter(unible).length, aparte = van.length - (u || 1), traba = trabaCarpeta(x.origen), donde = ' en la carpeta ' + x.guardar.anio + '\\ID';
        const texto = !van.length ? (x.problema ? esc(x.texto) + ' Adjúntalo en la web.' : 'Marca al menos un archivo.')
            : (u > 1 ? 'Se unen en <b>un solo PDF</b>: ID' + esc(x.guardar.num) + '.pdf,' : 'Queda como <b>ID' + esc(x.guardar.num) + '.' + esc(u ? van.filter(unible)[0].tipo : extDe(van[0].nombre)) + '</b>,') + donde + (aparte > 0 ? ' (' + plural(aparte, 'archivo va', 'archivos van') + ' como anexo)' : '') + '.';
        return '<span class="van">' + texto + (traba ? ' <b class="falta">' + esc(traba.t) + '</b>' : '') + '</span>' + bt('rv-luego', 'Dejar para después', 'sm') +
            (traba && traba.a ? bt('rv-' + traba.a, traba.b, 'p') : '<button type="button" class="btn p" data-a="rv-guardar"' + (van.length && !traba ? '' : ' disabled') + '>' + ic('subir') + ' Guardar en carpeta y seguir</button>');
    }
    // la vista previa solo se rehace si cambia el archivo: así el PDF no se recarga con cada marca
    function pintarVisor(x) {
        const a = x.estado === 'revisar' ? x.archivos[rv.i] : null, clave = a ? x.id + '|' + a.k : x.id + '|' + x.estado;
        const vista = a && unible(a) ? vistas[clave] : null;
        if (vista && !vista.error) return visorHojas(x, a, vista, clave);       // si no se pueden dibujar, se ve como antes
        if (rv.mostrado === clave) return;
        soltarVista(); rv.mostrado = clave;
        sombra.getElementById('rvv').classList.remove('hojas');
        const v = sombra.getElementById('rvv'), dicho = (t, acc) => { v.innerHTML = '<div class="sinvista">' + t + (acc ? '<div class="acc">' + acc + '</div>' : '') + '</div>'; };
        if (x.estado === 'no') return dicho(esc('No envió ' + x.exp.split('/')[0] + '. No ha salido nada a la web.'), bt('rv-volver', ic('volver', 13) + ' Volver a revisar', 'p sm'));
        if (!a) return dicho(esc(x.estado === 'revisar' ? x.texto || 'No hay documento que mostrar.' : yaDecidido(x)));
        dicho('Abriendo ' + esc(a.nombre));
        const perdido = () => { if (rv && rv.mostrado === clave) dicho('La copia de este archivo ya no está en este computador.', bt('rv-denuevo', ic('bajar', 13) + ' Descargar de nuevo', 'p sm')); };
        leerArchivo(clave).then(b => {
            if (!rv || rv.mostrado !== clave) return;
            if (!b) return perdido();
            const mime = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' }[a.tipo];
            rv.url = URL.createObjectURL(new Blob([b], { type: mime || 'application/octet-stream' }));
            if (a.tipo === 'pdf') v.innerHTML = '<iframe src="' + rv.url + '" title="' + esc(a.nombre) + '"></iframe>';
            else if (mime) verImagen(v, a);
            else dicho('<b>' + esc(a.nombre) + '</b><br>Este tipo de archivo no se puede mostrar aquí.', '<a class="btn p sm" href="' + rv.url + '" download="' + esc(a.nombre) + '">' + ic('bajar', 13) + ' Descargar para revisar</a>');
        }).catch(perdido);
    }
    /* — las hojas del archivo: la elegida en grande y, abajo, todas para marcar cuáles lee la IA — */
    function visorHojas(x, a, vista, clave) {
        const v = sombra.getElementById('rvv'), marca = 'h:' + clave;
        if (rv.mostrado !== marca) {
            soltarVista(); rv.mostrado = marca; rv.h = undefined; rv.grande = -1;
            v.classList.add('hojas');
            verImagen(v, a);
            v.insertAdjacentHTML('beforeend', '<div class="tira"></div>');
        }
        const tira = v.querySelector('.tira');
        if (!vista.urls) { tira.innerHTML = '<span class="nota">Dibujando las hojas…</span>'; return; }
        const fuera = a.fuera || [], lee = j => a.leer && fuera.indexOf(j) < 0;
        if (rv.h === undefined || rv.h >= vista.urls.length) { let j = 0; while (j < vista.urls.length - 1 && !lee(j)) j++; rv.h = lee(j) ? j : 0; }
        const izq = tira.scrollLeft;
        tira.innerHTML = vista.urls.map((u, j) => '<div class="hj' + (x.guardar ? ' solo' : lee(j) ? ' si' : '') + (j === rv.h ? ' on' : '') + '"><button type="button" class="mini" data-a="rv-hoja" data-k="' + j + '" title="Ver en grande" aria-label="Ver la hoja ' + (j + 1) + '"><img src="' + u + '" alt=""></button><small>Hoja ' + (j + 1) + '</small>' +
            (x.guardar ? '' : '<button type="button" class="lee' + (lee(j) ? ' si' : '') + '" data-a="rv-hlee" data-k="' + j + '" aria-pressed="' + lee(j) + '">' + (lee(j) ? 'Leer' : 'No leer') + '</button>') + '</div>').join('');
        tira.scrollLeft = izq;
        if (rv.grande !== rv.h) verGrande(v, a, vista, clave, marca);
    }
    function verGrande(v, a, vista, clave, marca) {
        const j = rv.h, img = v.querySelector('.lienzo img'); rv.grande = j;
        const poner = u => { if (rv && rv.mostrado === marca && rv.grande === j) img.src = u; };
        img.alt = a.nombre + ', hoja ' + (j + 1);
        if (a.tipo !== 'pdf') return poner(vista.urls[j]);
        leerArchivo(clave).then(b => pedirAlMarco({ bytes: b, hoja: j, ancho: 1400 })).then(u => poner(u[0])).catch(() => poner(vista.urls[j]));
    }
    /* — las imágenes se acercan, se alejan y se arrastran (las fotos de una solicitud se leen así) — */
    function verImagen(v, a) {
        const z = (acc, icono, titulo) => '<button type="button" data-a="' + acc + '" title="' + titulo + '" aria-label="' + titulo + '">' + ic(icono, 16) + '</button>';
        v.innerHTML = '<div class="zoom"><div class="zbar">' + z('rv-menos', 'menos', 'Alejar') + '<span class="zn"></span>' + z('rv-mas', 'mas', 'Acercar') + '<button type="button" data-a="rv-ajustar">Ajustar a la ventana</button></div>' +
            '<div class="lienzo" title="Ctrl + rueda para acercar; arrastra para moverte"><img' + (rv.url ? ' src="' + rv.url + '"' : '') + ' alt="' + esc(a.nombre) + '" draggable="false"></div></div>';
        const lz = v.querySelector('.lienzo'), img = lz.querySelector('img'), donde = ev => { const r = lz.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
        img.addEventListener('load', ajustar);
        lz.addEventListener('wheel', ev => { if (!ev.ctrlKey) return; ev.preventDefault(); escalar(rv.esc * (ev.deltaY < 0 ? 1.15 : 1 / 1.15), ...donde(ev)); }, { passive: false });
        lz.addEventListener('dblclick', ev => { if (Math.abs(rv.esc - rv.ajuste) < 0.001) escalar(Math.max(1, rv.ajuste * 2.5), ...donde(ev)); else ajustar(); });
        let desde = null;
        lz.addEventListener('pointerdown', ev => { if (ev.button !== 0) return; desde = [ev.clientX, ev.clientY, lz.scrollLeft, lz.scrollTop]; lz.classList.add('arrastra'); try { lz.setPointerCapture(ev.pointerId); } catch (e) { /* sin captura */ } });
        lz.addEventListener('pointermove', ev => { if (!desde) return; lz.scrollLeft = desde[2] - (ev.clientX - desde[0]); lz.scrollTop = desde[3] - (ev.clientY - desde[1]); });
        ['pointerup', 'pointercancel'].forEach(t => lz.addEventListener(t, () => { desde = null; lz.classList.remove('arrastra'); }));
    }
    function partesImagen() { const lz = sombra.querySelector('.lienzo'), img = lz && lz.querySelector('img'); return img && img.naturalWidth ? { lz, img } : null; }
    function ponerEscala(x, escala) { rv.esc = escala; x.img.style.width = Math.round(x.img.naturalWidth * escala) + 'px'; sombra.querySelector('.zn').textContent = Math.round(escala * 100) + ' %'; }
    // entera dentro de la ventana, sin agrandar las pequeñas
    function ajustar() {
        const x = rv && partesImagen(); if (!x) return;
        rv.ajuste = Math.min(1, (x.lz.clientWidth - 24) / x.img.naturalWidth, (x.lz.clientHeight - 24) / x.img.naturalHeight);
        ponerEscala(x, rv.ajuste); x.lz.scrollLeft = 0; x.lz.scrollTop = 0;
    }
    // acerca o aleja dejando quieto el punto (cx, cy); sin él, el centro
    function escalar(escala, cx, cy) {
        const x = rv && partesImagen(); if (!x) return;
        if (cx === undefined) { cx = x.lz.clientWidth / 2; cy = x.lz.clientHeight / 2; }
        const n = Math.min(6, Math.max(Math.min(rv.ajuste, 1) / 2, escala));
        const px = (x.lz.scrollLeft + cx - x.img.offsetLeft) / rv.esc, py = (x.lz.scrollTop + cy - x.img.offsetTop) / rv.esc;
        ponerEscala(x, n);
        x.lz.scrollLeft = px * n + x.img.offsetLeft - cx; x.lz.scrollTop = py * n + x.img.offsetTop - cy;
    }
    function seguirCarpeta() {
        const arbol = sombra.getElementById('rva'), c = arbol && arbol.querySelector('.carpeta.abierta'); if (!c) return;
        if (c.offsetTop < arbol.scrollTop || c.offsetTop > arbol.scrollTop + arbol.clientHeight - 90) arbol.scrollTop = Math.max(0, c.offsetTop - 40);
    }
    const SIETE_DIAS = 7 * 86400000;
    /* lo enviado o anotado ya no se guarda; lo quitado se conserva 7 días, por si se quiere devolver */
    function depurarCola() {
        const ahora = Date.now(), l = leerCola(), fuera = [];
        let fechados = false;
        l.forEach(x => { if (x.estado === 'no' && !x.quitado) { x.quitado = ahora; fechados = true; } });
        const queda = l.filter(x => { const sale = x.estado === 'enviado' || x.estado === 'anotado' || x.estado === 'guardado' || (x.estado === 'no' && ahora - x.quitado > SIETE_DIAS); if (sale) fuera.push(x); return !sale; });
        if (!fechados && !fuera.length) return;
        fuera.forEach(x => { borrarArchivos(x).catch(() => {}); });
        guardarCola(queda);
    }
    const quitados = () => miCola().filter(x => x.estado === 'no');
    // en la ventana se ve lo que falta decidir y lo que se decidió mientras está abierta
    const enRevision = () => miCola().filter(x => x.estado === 'revisar' || !!(rv && rv.vistos.has(x.id)));
    function cambiarEnCola(id, cambios) { const l = leerCola(), x = l.find(q => q.id === id); if (x) { Object.assign(x, cambios); guardarCola(l); } }
    // pasa al siguiente sin revisar (dando la vuelta); false = no queda otro
    function siguiente() {
        const l = enRevision(), desde = l.findIndex(q => q.id === rv.id);
        const x = l.slice(desde + 1).concat(l.slice(0, desde + 1)).find(q => q.estado === 'revisar' && q.id !== rv.id);
        if (x) { rv.id = x.id; rv.i = primerArchivo(x); rv.plegada = false; }
        pintarRevision(); seguirCarpeta();
        return !!x;
    }
    function resolver(x, estado) {
        decidir(x.claves.map(k => ({ k })));
        if (rv) rv.vistos.add(x.id);
        cambiarEnCola(x.id, { estado, guardados: estado === 'no' && !!x.archivos.length, quitado: estado === 'no' ? Date.now() : 0 });
        if (estado !== 'no') borrarArchivos(x).catch(() => {});      // lo no enviado se puede volver a revisar
        evento('revision', { expediente: x.exp, decision: estado, marcados: x.archivos.filter(a => a.va).map(a => a.nombre), leidos: x.archivos.filter(a => a.leer).map(a => a.nombre) });
        pintar(); if (rv) siguiente();
    }
    /* «No enviar» se pregunta antes, dentro de la ventana */
    function preguntarNoEnviar(x) {
        const m = sombra.querySelector('.modal'); if (!m || m.querySelector('.preg')) return;
        m.insertAdjacentHTML('beforeend', '<div class="preg"><div role="alertdialog" aria-modal="true" aria-labelledby="pregt"><b id="pregt">¿No enviar ' + esc(x.exp.split('/')[0]) + '?</b>' +
            '<p>No saldrá nada a la web. Podrás deshacerlo con «Volver a revisar».</p><div class="acc">' + bt('rv-no-cancelar', 'Cancelar', 'sm') + bt('rv-no-si', 'Sí, no enviar', 'p sm') + '</div></div></div>');
        m.querySelector('[data-a="rv-no-cancelar"]').focus();
    }
    function quitarPregunta() {
        const p = sombra.querySelector('.preg'); if (!p) return false;
        p.remove(); sombra.querySelector('.modal').focus(); return true;
    }
    // deshace «Quitar» o «No enviar»: vuelve a quedar por revisar, con sus archivos
    function devolver(x) {
        const r = resueltos(); x.claves.forEach(k => { delete r[k]; }); gset(K_AVISADOS, r);
        cambiarEnCola(x.id, { estado: 'revisar', guardados: false, quitado: 0 });
        evento('revision', { expediente: x.exp, decision: 'volver' });
    }
    function volverARevisar(x) {
        devolver(x);
        rv.i = primerArchivo(x); rv.mostrado = ''; rv.plegada = false;
        pintar(); pintarRevision();
    }
    async function enviarRevisado(x) {
        const van = x.archivos.filter(a => a.va);          // en el orden de la lista: así se unen en la web
        if (!van.length || (unidos(x).length && !totalLeidas(unidos(x)))) return;
        rv.ocupado = true;
        try {
            const archivos = [];
            for (const a of van) {
                const b = await leerArchivo(x.id + '|' + a.k);
                if (!b) return aviso('Falta la copia de «' + a.nombre + '»: descarga de nuevo el expediente.');
                archivos.push({ nombre: a.nombre, leer: !!a.leer, fuera: a.leer ? a.fuera || [] : [], base64: aBase64(b) });
            }
            // puede que otra pestaña ya lo haya resuelto mientras se leía
            if (!leerCola().some(q => q.id === x.id && q.estado === 'revisar')) return pintarRevision();
            if (!guardarCopias(x.num, archivos)) return aviso('No se pudo guardar la copia en Tampermonkey.');
            if (!aLaWeb(x.origen, { t: 'llegadas', filas: [filaPara(x, archivos)] })) return aviso('No se pudo dejar el envío para la web.');
            if (rv) resolver(x, 'enviado'); else { decidir(x.claves.map(k => ({ k }))); cambiarEnCola(x.id, { estado: 'enviado' }); depurarCola(); pintar(); }
        } catch (e) { aviso('No pude leer la copia guardada en este computador.'); }
        finally { if (rv) rv.ocupado = false; }
    }
    function alPulsarRevision(a, k) {
        if (a === 'rv-cerrar') return cerrarRevision();
        if (a === 'rv-mas') return escalar(rv.esc * 1.25);
        if (a === 'rv-menos') return escalar(rv.esc / 1.25);
        if (a === 'rv-ajustar') return ajustar();
        const l = enRevision();
        if (a === 'rv-carpeta') {
            const q = l.find(z => z.id === k); if (!q) return;
            if (k === rv.id) rv.plegada = !rv.plegada;          // lo que se ve a la derecha no cambia
            else { rv.id = k; rv.i = primerArchivo(q); rv.plegada = false; }
            return pintarRevision();
        }
        const x = l.find(q => q.id === rv.id); if (!x) return;
        if (a === 'rv-no-cancelar') return quitarPregunta();
        if (a === 'rv-no-si') { quitarPregunta(); if (x.estado === 'revisar') resolver(x, 'no'); return; }
        if (a === 'rv-volver') { if (x.estado === 'no') volverARevisar(x); return; }
        if (a === 'rv-luego') { if (!siguiente()) cerrarRevision(); return; }
        if (x.estado !== 'revisar' || rv.ocupado) return;
        if (a === 'rv-ver') { rv.i = Number(k); return pintarRevision(); }
        if (a === 'rv-hoja') { rv.h = Number(k); return pintarRevision(); }
        if (a === 'rv-lee') {                                  // todo el archivo: todas sus hojas o ninguna
            const i = Number(k), f = x.archivos[i]; if (!f || !unible(f)) return;
            if (!f.va) {                                       // marcar para leer también lo incluye
                if (marcadosEn(x) >= TOPE_WEB) return aviso('La web recibe hasta ' + TOPE_WEB + ' archivos.');
                f.va = true; f.leer = true;
            } else f.leer = !f.leer;
            f.fuera = [];
            limpiarLectura(x); cambiarEnCola(x.id, { archivos: x.archivos }); rv.i = i; return pintarRevision();
        }
        if (a === 'rv-hlee') {                                 // una hoja del archivo a la vista
            const j = Number(k), f = x.archivos[rv.i]; if (!f || !unible(f) || !f.hojas) return;
            if (!f.va && marcadosEn(x) >= TOPE_WEB) return aviso('La web recibe hasta ' + TOPE_WEB + ' archivos.');
            let fuera = [];
            if (f.leer) fuera = (f.fuera || []).slice(); else for (let n = 0; n < f.hojas; n++) fuera.push(n);
            fuera = fuera.indexOf(j) >= 0 ? fuera.filter(n => n !== j) : fuera.concat(j);
            f.leer = fuera.length < f.hojas; f.fuera = f.leer ? fuera : [];
            if (f.leer) f.va = true;
            limpiarLectura(x); cambiarEnCola(x.id, { archivos: x.archivos }); rv.h = j; return pintarRevision();
        }
        if (a === 'rv-subir' || a === 'rv-bajar') {
            const i = Number(k), j = a === 'rv-subir' ? i - 1 : i + 1; if (!x.archivos[i] || !x.archivos[j]) return;
            const f = x.archivos[i]; x.archivos[i] = x.archivos[j]; x.archivos[j] = f;
            cambiarEnCola(x.id, { archivos: x.archivos }); rv.i = j; return pintarRevision();
        }
        if (a === 'rv-enviar') return void enviarRevisado(x);
        if (a === 'rv-guardar') return void guardarRevisado(x);
        if (a === 'rv-elegir') return void elegirCarpeta().then(pintarRevision);
        if (a === 'rv-permiso') return void darPermisoCarpeta().then(pintarRevision);
        if (a === 'rv-no') return preguntarNoEnviar(x);
        if (a === 'rv-anotar') { if (!aLaWeb(x.origen, { t: 'llegadas', filas: [filaPara(x, [])] })) return aviso('No se pudo dejar el envío para la web.'); return resolver(x, 'anotado'); }
        if (a === 'rv-denuevo') { cerrarRevision(); descargar(x.origen, [{ k: x.exp + '|m' + nuevaClave(), exp: x.exp, num: x.num, manual: true, remitente: x.remitente, ingreso: x.ingreso, fecha: x.fecha, otras: [] }], true); }
    }
    function marcarArchivo(caja) {
        const x = rv && leerCola().find(q => q.id === rv.id); if (!x || x.estado !== 'revisar') return;
        const i = Number(caja.dataset.rvf), f = x.archivos[i]; if (!f) return;
        if (caja.checked && marcadosEn(x) >= TOPE_WEB) { aviso('La web recibe hasta ' + TOPE_WEB + ' archivos.'); return pintarRevision(); }
        f.va = caja.checked; if (!x.guardar) asegurarLectura(x);
        cambiarEnCola(x.id, { archivos: x.archivos }); rv.i = i; pintarRevision();
    }
    /* — diagnóstico: casos, lo que detectó para marcar y lo que dejó pasar — */
    let diag = null;            // vista abierta: 'casos', 'revisar' u 'omitidos'
    const porRevisar = d => Object.keys(d.revisar).filter(k => !d.revisar[k].marca && !(d.casos[d.revisar[k].caso] || {}).listo).length;
    function verDiag(vista) {
        diag = vista;
        try { W.sessionStorage.setItem('gc_diag', vista || ''); } catch (e) { /* nada */ }
        const pb = sombra.querySelector('.pb'); if (pb) pb.scrollTop = 0;
        pintar();
    }
    const nota = (tipo, k, v) => '<textarea data-nota="' + tipo + '" data-k="' + esc(k) + '" placeholder="¿Qué debió hacer?">' + esc(v) + '</textarea>';
    const btk = (a, t, cls, k) => '<button type="button" class="btn sm ' + (cls || '') + '" data-a="' + a + '" data-k="' + esc(k) + '">' + t + '</button>';
    function diagHTML() {
        const d = leerDiag(), lista = obj => Object.keys(obj).map(k => Object.assign({ k }, obj[k])).sort((a, b) => b.ts - a.ts);
        const casos = lista(d.revisar), omit = lista(d.omitidos), pend = porRevisar(d), omitN = omit.filter(x => !x.debio).length;
        const pest = (v, t, n) => '<button type="button" class="chip' + (n ? '' : ' solo') + (diag === v ? ' on' : '') + '" data-a="dg-vista" data-k="' + v + '">' + t + (n ? '<i>' + n + '</i>' : '') + '</button>';
        let h = '<div class="chips">' + pest('casos', 'Casos') + pest('revisar', 'Por revisar', pend) + pest('omitidos', 'No contó', omitN) + '</div>';
        if (diag === 'casos') {
            h += CASOS.map(c => {
                const suyos = casos.filter(x => x.caso === c[0]), bien = suyos.filter(x => x.marca === 'bien').length, mal = suyos.filter(x => x.marca === 'mal').length, listo = (d.casos[c[0]] || {}).listo;
                const estado = listo ? '<span class="est listo">' + ic('ok', 11) + 'Listo</span>' + btk('dg-probar', 'Volver a probar', 'claro', c[0])
                    : mal ? '<span class="est mal">Revisar</span>' : bien ? btk('dg-listo', ic('ok', 13) + ' Dejar listo', '', c[0]) : '<span class="est">' + (suyos.length ? 'Por marcar' : 'Por probar') + '</span>';
                return '<div class="fila caso"><div><b>' + esc(c[1]) + '</b><small>' + (suyos.length ? bien + ' bien, ' + mal + ' mal, ' + (suyos.length - bien - mal) + ' sin marcar' : 'Aún no aparece ninguno') + '</small></div>' + estado + '</div>';
            }).join('');
            const datos = leerDatos(), nFilas = Object.keys(datos.tablas).reduce((s, k) => s + Object.keys(datos.tablas[k].filas).length, 0);
            h += '<p class="nota">Recopilado: ' + nFilas + ' filas de tablas, ' + Object.keys(datos.pantallas).length + ' pantallas de expediente y ' + datos.eventos.length + ' acciones.' + (datos.descartado ? ' Se descartaron ' + datos.descartado + ' antiguos por espacio: descarga el registro más seguido.' : '') + '</p>';
        } else if (diag === 'revisar') {
            const l = casos.filter(x => !x.marca && !(d.casos[x.caso] || {}).listo).concat(casos.filter(x => x.marca)).slice(0, 30);
            h += l.length ? l.map(x => '<div class="reg ' + esc(x.marca) + '"><div class="t">' + esc(NOMBRE_CASO(x.caso) + ' · ' + x.exp) + '<span>' + esc(haceCuanto(x.ts)) + '</span></div><div class="dato">' +
                Object.keys(x.datos || {}).filter(n => x.datos[n]).map(n => '<i>' + esc(n) + '</i><b>' + esc(x.datos[n]) + '</b>').join('') + '</div><div class="hizo">Hizo: ' + esc(x.hizo) + '</div>' +
                (!x.marca ? '<div class="acc">' + btk('dg-bien', ic('ok', 13) + ' Está bien', 'p', x.k) + btk('dg-mal', ic('x', 13) + ' Está mal', '', x.k) + '</div>'
                    : '<div class="marca' + (x.marca === 'mal' ? ' no' : '') + '">' + ic(x.marca === 'mal' ? 'x' : 'ok', 13) + 'Marcado: está ' + esc(x.marca) + btk('dg-otra', 'Cambiar', '', x.k) + '</div>') +
                (x.marca === 'mal' ? nota('revisar', x.k, x.nota) : '') + '</div>').join('') : '<div class="nada">Nada por revisar. Abre la bandeja del SGD y aquí aparecerá lo que detecte.</div>';
        } else {
            h += omit.length ? omit.slice(0, 40).map(x => '<div class="reg ' + (x.debio ? 'mal' : '') + '"><div class="t">' + esc(x.exp) + '<span>' + esc(diaMes(aISO(x.ingreso))) + '</span></div><div class="dato"><i>Remitente</i><b>' + esc(x.remitente) + '</b><i>Emisor</i><b>' + esc(x.emisor) + '</b><i>No contó</i><b>' + esc(x.motivo) + '</b></div>' +
                (x.debio ? '<div class="marca no">' + ic('x', 13) + 'Marcado: debió contarlo' + btk('dg-nodebio', 'Cambiar', '', x.k) + '</div>' + nota('omitidos', x.k, x.nota) : '<div class="acc">' + btk('dg-debio', 'Debió contarlo', 'claro', x.k) + '</div>') + '</div>').join('')
                : '<div class="nada">No ha dejado pasar ningún expediente sin leer.</div>';
        }
        return h;
    }
    function alPulsarDiag(a, k) {
        if (a === 'dg-entrar') return verDiag(porRevisar(leerDiag()) ? 'revisar' : 'casos');
        if (a === 'dg-salir') return verDiag(null);
        if (a === 'dg-vista') return verDiag(k);
        if (a === 'dg-bajar') return descargarRegistro();
        const d = leerDiag(), x = d.revisar[k], o = d.omitidos[k];
        if (a === 'dg-listo') d.casos[k] = { listo: true, ts: Date.now() };
        else if (a === 'dg-probar') delete d.casos[k];
        else if (x && (a === 'dg-bien' || a === 'dg-mal' || a === 'dg-otra')) { x.marca = a === 'dg-bien' ? 'bien' : a === 'dg-mal' ? 'mal' : ''; x.marcado = Date.now(); }
        else if (o && (a === 'dg-debio' || a === 'dg-nodebio')) o.debio = a === 'dg-debio';
        gset(K_DIAG, d); pintar();
    }
    function escribirNota(caja) {
        const d = leerDiag(), x = d[caja.dataset.nota][caja.dataset.k]; if (!x) return;
        x.nota = caja.value; gset(K_DIAG, d);
    }
    /* todo lo anotado en un archivo, en la carpeta de descargas */
    function descargarRegistro() {
        try { capturar(); } catch (e) { /* nada */ }
        const { origen, e } = origenActual(), ahora = new Date(), dos = n => String(n).padStart(2, '0');
        const todo = { version: VERSION, creado: ahora.toISOString(), usuario: quien(), web: { origen, estado: e }, diagnostico: leerDiag(), datos: leerDatos(), pendientes: gget(K_NUEVOS, null), resueltos: resueltos(), descargados: leerCola() };
        // el SGD usa una librería antigua que convierte las listas en texto: se guardan como listas
        const json = JSON.stringify(todo, function (k, v) { return Array.isArray(this[k]) ? this[k] : v; }, 1);
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' })), a = document.createElement('a');
        a.href = url; a.download = 'diagnostico-gestion-' + ahora.getFullYear() + dos(ahora.getMonth() + 1) + dos(ahora.getDate()) + '-' + dos(ahora.getHours()) + dos(ahora.getMinutes()) + '.json';
        document.documentElement.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
        aviso('Registro descargado en tu carpeta de descargas.');
    }
    function cuerpoHTML() {
        const { origen, e } = origenActual(), p = leerPlan();
        if (diag) return diagHTML();
        if (rem && !(e && e.admin)) rem = null;
        if (rem) return remHTML(e);
        if (eligiendo && !(e && e.receptor && pendientes().length)) eligiendo = null;
        if (eligiendo) return elegirHTML();
        if (verQuitados) return quitadosHTML();
        let h = planHTML(p);
        if (elegirPdf) {
            const s = elegirPdf.sol;
            if (elegirPdf.falta) h += '<div class="plan error"><b>Falta configurar antes de despachar</b>Falta ' + esc(elegirPdf.falta.join(', ')) + '. Complétalo en la web.<div class="acc">' + bt('conf', 'Abrir la web', 'p sm') + bt('dejar', 'Cerrar', 'sm') + '</div></div>';
            else if (elegirPdf.otro) h += '<div class="plan espera"><b>¿Es el documento correcto?</b>El archivo «' + esc(elegirPdf.otro.nombre) + '» no dice ID' + esc(s.num) + ' en su nombre.<div class="acc">' + bt('usar', 'Sí, usar este', 'p sm') + bt('cambiar', 'Elegir otro', 'sm') + bt('dejar', 'Cancelar', 'sm') + '</div></div>';
            else h += '<div class="plan"><b>Despachar · ID ' + esc(s.num) + '</b>El PDF lo arma la web: en la ficha del ID ' + esc(s.num) + ' pulsa «Despachar con la extensión».<div class="zona">' + bt('ficha', ic('web') + ' Abrir la ficha', 'p') + '</div><div class="zona">' + bt('archivo', ic('subir') + ' Elegir un PDF a mano', 'sm') + '<input type="file" accept=".pdf,application/pdf"></div><div class="acc">' + bt('dejar', 'Cancelar', 'sm') + '</div></div>';
        }
        const on = activa(pestanas(e));
        // mientras se descarga, la tarjeta de avance reemplaza a la lista
        if (on === 'llegadas' && !hayBajada(p)) h += llegadasLista(e);
        if (!e) return h + '<p class="nada" style="margin:6px 0">Abre Gestión de cierres en la web (la Bandeja) para traer tus pendientes.</p>';
        if (on === 'despacho') h += despachoHTML(e);
        if (on === 'firma') h += firmaHTML(e);
        return h;
    }
    /* botones de lo que llega; devuelve true si el botón era de aquí */
    function alPulsarLlegadas(a, boton, origen, p) {
        const marcar_ = v => { pendientes().forEach(c => { eligiendo.no[c.k] = v(c); }); pintar(); };
        const enCola = estado => miCola().find(x => x.id === boton.dataset.id && x.estado === estado);
        const arriba = () => { const pb = sombra.querySelector('.pb'); if (pb) pb.scrollTop = 0; };
        if (a === 'descargar') descargar(origen, delPanel(pendientes()));
        else if (a === 'grupo') { const q = boton.dataset.q, g = new Set(grupos || []); if (g.has(q)) g.delete(q); else g.add(q); grupos = g.size ? g : null; delPanel(pendientes()); pintar(); }
        else if (a === 'elegir') { const van = new Set(delPanel(pendientes()).map(c => c.k)); eligiendo = { no: {} }; pendientes().forEach(c => { if (!van.has(c.k)) eligiendo.no[c.k] = true; }); pintar(); }
        else if (a === 'volver') { eligiendo = null; pintar(); }
        else if (a === 'ch-todos') marcar_(() => false);
        else if (a === 'ch-ninguno') marcar_(() => true);
        else if (a === 'ch-nombre') {
            const q = boton.dataset.q, l = pendientes(), todos = marcadosDe(l).length === l.length;
            const suyos = l.filter(c => grupo(c) === q), ya = suyos.every(c => !eligiendo.no[c.k]);
            // con todos marcados, un nombre deja solo los suyos; después cada nombre se suma o se saca
            marcar_(c => (todos ? grupo(c) !== q : grupo(c) === q ? ya : !!eligiendo.no[c.k]));
        }
        else if (a === 'descargar-sel') { const l = marcadosDe(pendientes()); eligiendo = null; descargar(origen, l); }
        else if (a === 'anotar-sel') {
            const l = marcadosDe(pendientes()).filter(c => !aMano(c));
            const q = leerPlan(); if (q && q.fase !== 'fin' && q.estado !== 'error') { aviso('Termina o cancela lo que está en curso.'); return true; }
            eligiendo = null;
            if (l.length) anotar(origen, l);
            pintar();
        }
        else if (a === 'quitar-sel') { const l = marcadosDe(pendientes()); eligiendo = null; decidir(l); pintar(); }
        else if (a === 'agregar') agregarExpediente();
        else if (a === 'pestana') { verQuitados = false; verPestana(boton.dataset.q); arriba(); pintar(); }
        else if (a === 'actualizar') empezar({ tipo: 'llegadas', modo: 'cola', origen, fase: 'recargar' });
        else if (a === 'quitar') { const x = enCola('revisar'); if (x) { if (x.guardar) sacarDeCola(x); else resolver(x, 'no'); } }
        else if (a === 'guardar-bajar') bajarParaGuardar(origen);
        else if (a === 'devolver') { const x = enCola('no'); if (x) devolver(x); pintar(); }
        else if (a === 'q-abrir') { depurarCola(); verQuitados = true; arriba(); pintar(); }
        else if (a === 'q-volver') { verQuitados = false; arriba(); pintar(); }
        else if (a === 'revisar') abrirRevision();
        else if (!p || p.tipo !== 'llegadas') return false;
        else if (a === 'detener') { cerrarPlan(); aviso('Descarga detenida. Lo descargado queda para revisar.'); }
        else return false;
        return true;
    }
    function marcado(caja) {
        if (caja.dataset.rvf !== undefined) return marcarArchivo(caja);
        if (eligiendo && caja.dataset.k !== undefined) { eligiendo.no[caja.dataset.k] = !caja.checked; return pintar(); }
    }
    function botonQuitados(e) {
        const n = activa(pestanas(e)) === 'llegadas' ? quitados().length : 0;
        return n ? bt(verQuitados ? 'q-volver' : 'q-abrir', ic('volver', 13) + ' Quitados <span class="cuenta gris">' + n + '</span>', 'sm' + (verQuitados ? ' activo' : '')) : '';
    }
    function pintar() {
        if (!sombra) return;
        if (diag && !soyAdmin()) diag = null;
        const { origen, e } = origenActual(), p = leerPlan();
        const nuevos = (e && e.receptor ? pendientes().length : 0) + porRevisarCola().length + sinDescargar().length, desp = e ? (e.porDespachar || []).length : 0, volvio = volvieron(e).length;
        const insignia = (c, v, t) => (v ? '<b class="' + c + '" title="' + t + '">' + v + '</b>' : '');
        if (verQuitados && !(activa(pestanas(e)) === 'llegadas' && quitados().length)) verQuitados = false;
        sombra.getElementById('fab').innerHTML = logo(40) + (p && p.estado === 'error' && p.pest === PEST ? insignia('x', '!', 'Algo se detuvo: abre el panel') : '') +
            insignia('n', nuevos, 'Por descargar o por revisar') + insignia('d', desp, 'Por despachar') + insignia('f', volvio, 'Esperando firma que volvieron a tu bandeja');
        const panel = sombra.getElementById('panel');
        panel.className = abierto ? 'open' : '';
        const foco = sombra.activeElement;
        if (foco && (foco.tagName === 'TEXTAREA' || (foco.tagName === 'INPUT' && foco.type === 'text'))) return;     // se está escribiendo
        try { W.sessionStorage.setItem('gc_abierto', abierto ? '1' : '0'); } catch (e) { /* nada */ }
        const lista = panel.querySelector('.lista'), arriba = [lista && lista.scrollTop, (panel.querySelector('.pb') || {}).scrollTop];
        panel.innerHTML = '<div class="ph">' + logo(24) + '<b>' + (diag ? 'Diagnóstico' : 'Gestión de cierres') + ' <small class="ver" title="Versión instalada">v' + esc(VERSION) + '</small></b>' + (e && e.admin && !diag && !eligiendo ? '<button type="button" data-a="rem-abrir" aria-label="Remitentes" title="Remitentes que traen solicitudes">' + ic('engranaje', 18) + '</button>' : '') + '<button type="button" data-a="cerrar" aria-label="Cerrar">' + ic('x', 16) + '</button></div>' +
            (diag || eligiendo || rem ? '' : pestanasHTML(e)) + cimaHTML(e, p) + '<div class="pb">' + cuerpoHTML() + '</div><div class="fijo">' + fijoHTML(e, p) + '</div>' + (diag ? '<div class="pf dos">' + bt('dg-salir', 'Volver al panel', 'sm') + bt('dg-bajar', ic('bajar') + ' Descargar registro', 'p sm') + '</div>'
                : rem ? pieRem(e) : eligiendo ? pieElegir() : '<div class="pf dos">' + (soyAdmin() ? bt('dg-entrar', ic('lupa', 13) + ' Diagnóstico' + (porRevisar(leerDiag()) ? ' <span class="cuenta">' + porRevisar(leerDiag()) + '</span>' : ''), 'sm') : '') + botonQuitados(e) + bt('conf', ic('web') + ' Abrir en la web', 'sm') + '</div>');
        const l2 = panel.querySelector('.lista'); if (l2 && arriba[0]) l2.scrollTop = arriba[0];
        if (arriba[1]) panel.querySelector('.pb').scrollTop = arriba[1];
        sombra.getElementById('tst').innerHTML = toast ? '<div class="tst">' + esc(toast) + '</div>' : '';
    }
    /* con el PDF que armó la web se despacha de inmediato; sin él, se dice de dónde sale (o se elige a mano) */
    function pedirPdfAdjunto(origen, sol, pdf) {
        const p = leerPlan();
        const mismo = p && p.tipo === 'despachar' && p.sol && p.sol.id === sol.id;
        if (p && p.fase !== 'fin' && p.estado !== 'error' && !(mismo && p.estado !== 'corriendo')) {
            aviso('Termina o cancela lo que está en curso.');
            if (!mismo) avisarDespacho(origen, sol, 'detenido', 'La extensión está con otra tarea en el SGD: termínala o cancélala allá y vuelve a enviar.');
            return;
        }
        if (p) cerrarPlan(true);
        const falta = faltaConfig(origen, sol);
        if (falta.length) avisarDespacho(origen, sol, 'detenido', 'Falta configurar: ' + falta.join(', ') + '.');
        elegirPdf = { origen, sol, falta: falta.length ? falta : null }; abierto = true; if (diag) verDiag(null); verPestana('despacho');
        if (pdf && !falta.length) usarPdf({ base64: pdf });
        pintar();
    }
    function usarPdf(a) {
        if (!gset(K_ADJ, a.base64)) { aviso('No se pudo guardar el PDF.'); return; }
        const { origen, sol } = elegirPdf; elegirPdf = null;
        anotarFallo(origen, sol, 'enviando');
        empezar({ tipo: 'despachar', origen, sol, fase: 'bandeja' });
    }
    async function archivoElegido(f) {
        if (!f || !elegirPdf) return;
        const buf = await f.arrayBuffer(), u = new Uint8Array(buf);
        if (!(u.length > 4 && String.fromCharCode(u[0], u[1], u[2], u[3]) === '%PDF')) { aviso('Ese archivo no es un PDF.'); return; }
        if (u.length > 8 * 1024 * 1024) { aviso('El PDF pesa más de 8 MB.'); return; }
        const a = { nombre: f.name, base64: aBase64(buf) };
        if (!new RegExp('ID ?' + elegirPdf.sol.num + '(?!\\d)', 'i').test(f.name)) { elegirPdf.otro = a; pintar(); return; }
        usarPdf(a);
    }
    function alPulsar(ev) {
        const t = ev.target.closest('[data-a]'); if (!t) return;
        const a = t.dataset.a, id = Number(t.dataset.id), { origen, e } = origenActual(), p = leerPlan();
        const de = lista => ((e || {})[lista] || []).find(x => x.id === id);
        if (a.indexOf('dg-') === 0) { alPulsarDiag(a, t.dataset.k); return; }
        if (a.indexOf('rem-') === 0) { alPulsarRem(a, t); return; }
        if (a.indexOf('rv-') === 0) { if (rv) { if (!/^rv-(ver|hoja|carpeta|mas|menos|ajustar)$/.test(a)) evento('boton', { boton: a }); alPulsarRevision(a, t.dataset.k); } return; }
        if (a !== 'cerrar' && a !== 'pestana') evento('boton', { boton: a, id: t.dataset.id });
        if (a === 'cerrar') { abierto = false; pintar(); }
        else if (a === 'conf') { GM_openInTab((origen || 'https://cierres-waze.vercel.app') + '/#/gc-extension', { active: true, insert: true }); }
        else if (a === 'llegadas') empezar({ tipo: 'llegadas', modo: 'cola', origen, fase: 'buscar' });
        else if (a === 'traer') traerExpediente(origen);
        else if (alPulsarLlegadas(a, t, origen, p)) return;
        else if (a === 'firmado') { const s = de('porFirma'); if (s) empezar({ tipo: 'firmado', origen, sol: s, fase: 'buscar' }); }
        else if (a === 'guardar-firmado') { const s = faltantes('firmado').find(x => x.id === id); if (s) empezar({ tipo: 'guardar', origen, sol: s, fase: 'buscar' }); }
        else if (a === 'firmados-todos') { const l = (e || {}).porFirma || []; if (l.length) empezar({ tipo: 'firmado', modo: 'todos', origen, cola: l.map(x => ({ id: x.id, num: x.num, anio: x.anio, expediente: x.expediente, exp: x.exp, nombre: x.nombre, doc: x.doc })), i: 0, res: {}, fase: 'buscar' }); }
        else if (a === 'carpeta-elegir') elegirCarpeta();
        else if (a === 'carpeta-permiso') darPermisoCarpeta();
        else if (a === 'despachar') { const s = de('porDespachar'); if (s) pedirPdfAdjunto(origen, s); }
        else if (a === 'ficha-fallo') { GM_openInTab((origen || 'https://cierres-waze.vercel.app') + '/#/gc-solicitud/' + id, { active: true, insert: true }); }
        else if (a === 'unidos') { aLaWeb(origen, { t: 'unidos', id }); quitarPendiente(origen, 'porUnir', id); aviso('Anotado. La web lo registra.'); }
        else if (a === 'ficha') { GM_openInTab(((elegirPdf && elegirPdf.origen) || origen || 'https://cierres-waze.vercel.app') + '/#/gc-solicitud/' + elegirPdf.sol.id, { active: true, insert: true }); elegirPdf = null; pintar(); }
        else if (a === 'archivo') { sombra.querySelector('input[type=file]').click(); }
        else if (a === 'usar') usarPdf(elegirPdf.otro);
        else if (a === 'cambiar') { elegirPdf.otro = null; pintar(); }
        else if (a === 'dejar') { if (elegirPdf) avisarDespacho(elegirPdf.origen, elegirPdf.sol, 'cancelado'); elegirPdf = null; pintar(); }
        else if (a === 'cancelar') cerrarPlan(false);
        else if (!p) return;
        else if (a === 'reintentar') { p.pest = PEST; p.estado = 'corriendo'; p.intentos = 0; p.recargas = 0; p.sub = 0; p.sesion = false; p.lento = false; if (p.tipo === 'llegadas') { if (p.faseError !== 'buscar' && p.cand) p.fase = 'bajar'; else p.fase = 'buscar'; } else if (p.faseError === 'ver' || p.faseError === 'crear') p.fase = p.tipo === 'despachar' ? 'bandeja' : 'buscar'; else p.fase = p.faseError || p.fase; guardarPlan(p); correr(); }
        else if (a === 'igual') { p.igual = true; p.fase = 'ver'; p.estado = 'corriendo'; guardarPlan(p); correr(); }
        else if (a === 'esa') { p.fase = 'despachar'; p.estado = 'corriendo'; guardarPlan(p); correr(); }
        else if (a === 'sidesp') despachado(p).catch(fallo);
        else if (a === 'nodesp') { p.fase = 'despachar'; p.estado = 'espera'; p.msg = 'Abre el expediente y pulsa «Despachar» cuando quieras.'; guardarPlan(p); }
    }
    function montar() {
        const host = document.createElement('div'); host.id = 'gc-sgd-host';
        sombra = host.attachShadow({ mode: 'open' });
        sombra.innerHTML = '<style>' + CSS + '</style><button id="fab" type="button" aria-label="Gestión de cierres"></button><div id="panel" role="dialog" aria-label="Gestión de cierres"></div><div id="rv"></div><div id="tst"></div>';
        document.documentElement.appendChild(host);
        sombra.getElementById('fab').addEventListener('click', () => { abierto = !abierto; pintar(); });
        sombra.addEventListener('click', alPulsar);
        sombra.addEventListener('input', ev => {
            if (ev.target.tagName === 'TEXTAREA') escribirNota(ev.target);
            else if (ev.target.dataset.traer !== undefined) traerTexto = ev.target.value;
            else if (ev.target.dataset.rem !== undefined && rem) rem.nuevo = ev.target.value;
        });
        // lo que se escribe en el panel no llega al SGD; con Enter se trae el expediente
        ['keydown', 'keypress', 'keyup'].forEach(tipo => sombra.addEventListener(tipo, ev => {
            ev.stopPropagation();
            if (tipo === 'keydown' && ev.key === 'Escape' && rv && !quitarPregunta()) cerrarRevision();
            if (tipo === 'keydown' && ev.key === 'Enter' && ev.target.dataset.rem !== undefined) { ev.preventDefault(); if (rem) { rem.nuevo = ev.target.value; ev.target.blur(); remAgregar(); const i = sombra.querySelector('[data-rem]'); if (i) i.focus(); } }
            if (tipo === 'keydown' && ev.key === 'Enter' && ev.target.dataset.traer !== undefined) { ev.preventDefault(); ev.target.blur(); traerExpediente(origenActual().origen); }
        }));
        sombra.addEventListener('change', ev => {
            if (ev.target.type === 'file') archivoElegido(ev.target.files[0]).catch(() => aviso('No pude leer el archivo.'));
            else if (ev.target.type === 'checkbox') marcado(ev.target);
        });
    }

    /* al abrir un expediente que espera firma, se mira solo (sin navegar) */
    async function mirarAlPasar() {
        if (pagina() !== 'ver' || mio()) return;
        const exp = await esperar(expedienteDePagina, 15000); if (!exp) return;
        const todos = gget(K_ESTADO, {}) || {};
        for (const o of Object.keys(todos)) {
            const s = ((todos[o] || {}).porFirma || []).find(x => mismoExp(expDe(x), exp));
            if (!s) continue;
            try { const r = await mirarFirma(o, s); if (r.r !== 'no') { aviso(r.t); } } catch (e) { /* solo se mira: si no se puede, no se dice nada */ }
        }
    }

    function listo() {
        // una elección de archivos que quedó a medias en una versión anterior se descarta: ahora se revisa en la ventana
        const viejo = gget(K_PLAN, null); if (viejo && viejo.tipo === 'llegadas' && !viejo.modo) { gdel(K_PLAN); borrarCopia('sel'); }
        montar();
        depurarCola();
        try { diag = W.sessionStorage.getItem('gc_diag') || null; } catch (e) { /* panel normal */ }
        // lo que cambia sin pedir nada al servidor (pestañas, ventanas) también se copia
        document.addEventListener('click', programarCaptura, true);
        programarCaptura();
        const p = mio();
        // el SGD recarga la página en cada paso: el panel queda como estaba (abierto o cerrado)
        try { abierto = W.sessionStorage.getItem('gc_abierto') === '1'; } catch (e) { /* queda cerrado */ }
        if (p && p.estado === 'corriendo') abierto = true;
        if (p && p.fase === 'despachar' && p.estado === 'espera' && pagina() === 'ver') esperar(botonDespachar, 10000).then(b => { if (b) marcar(b); });
        pintar();
        revisarCarpeta();
        correr();
        atenderPedido();
        mirarAlPasar();
        // la bandeja se llena después de cargar: se repinta una vez para marcar lo que volvió
        if (pagina() === 'bandeja') esperar(() => filas().length, 20000).then(() => { revisarBandeja(); programarCaptura(); pintar(); });
        if (pagina() === 'ver') esperar(documentos, 20000).then(programarCaptura);
    }
    escuchar(K_PING, v => { if (v && Date.now() - v.ts < 5000) gset(K_PONG, { n: v.n }); });
    escuchar(K_PEDIDO, v => { if (v && !v.tomado) setTimeout(atenderPedido, document.visibilityState === 'visible' ? 0 : 500); });
    escuchar(K_FOCO, v => { if (!v || v.tomado) return; const p = leerPlan(); setTimeout(() => atenderFoco(v.n), p && p.pest === PEST ? 0 : 500); });
    escuchar(K_ESTADO, () => { revisarBandeja(); pintar(); });
    escuchar(K_SALIDA, () => pintar());                 // lo pendiente de guardar en la web (remitentes) aparece o se va
    escuchar(K_NUEVOS, () => pintar()); escuchar(K_VOLVIO, () => pintar()); escuchar(K_DIAG, () => pintar());
    escuchar(K_PLAN, (v, antes, remoto) => { if (remoto) pintar(); });
    escuchar(K_COLA, (v, antes, remoto) => { if (remoto) { pintar(); pintarRevision(); } });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', listo); else listo();
}

if (ES_SGD) iniciarSGD(); else iniciarWeb();
})();
