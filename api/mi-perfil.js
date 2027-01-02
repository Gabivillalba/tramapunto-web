// api/mi-perfil.js
// 1) POST  -> devuelve el perfil propio del usuario logueado (creator o marca).
// 2) GET ?mp_oauth=start    -> arranca la conexión de MercadoPago del creador (OAuth).
// 3) GET ?mp_oauth=callback -> MercadoPago redirige acá; guardamos los tokens del creador.
//
// El contacto de los creadores dejó de ser legible con la clave pública, así que
// el propio perfil se busca por email acá, en el servidor (service_role + JWT).
// El OAuth vive acá (y no en un archivo nuevo) para no pasar el límite de 12 funciones.
import { encrypt } from '../lib/mp-crypto.js';
import { presignPutUrl, buildMediaTarget } from '../lib/r2-presign.js';
import BIBLIOTECA from './_data/biblioteca.js';
import { handleEjecutivo, restDb } from '../lib/ejecutivo.js';
import { LABS_PRODUCTOS, productoDeCurso, productoDeRecurso, preciosProductos, comprasDe } from '../lib/labs-productos.js';

const SB_URL     = process.env.SUPABASE_URL;
const SB_SERVICE = process.env.SUPABASE_SERVICE_KEY;
const SB_ANON    = process.env.SUPABASE_ANON_KEY
  || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFveWVrenF2anN6ZWV4ZGVicmxzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ2Mjg5MTcsImV4cCI6MjExMDIwNDkxN30.sJDk9mJ-yWXwRv-OAFllZcn_Qc0DpL97jrK6Td9isbw';

// Redirect URI del OAuth de MercadoPago (coincide con la registrada en la app de MP).
const MP_REDIRECT = `${process.env.SITE_URL}/mp/callback`;

async function emailDelToken(token) {
  if (!token) return null;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, {
      headers: { apikey: SB_ANON, Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return (u && u.email) ? String(u.email) : null;
  } catch { return null; }
}

// Igual que emailDelToken pero devuelve también el rol guardado en el registro
// (raw_user_meta_data.rol). Una sola llamada a /auth/v1/user.
async function userDelToken(token) {
  if (!token) return { email: null, rol: null };
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, {
      headers: { apikey: SB_ANON, Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return { email: null, rol: null };
    const u = await r.json();
    const email = (u && u.email) ? String(u.email) : null;
    const rol = (u && u.user_metadata && u.user_metadata.rol) ? String(u.user_metadata.rol) : null;
    return { email, rol };
  } catch { return { email: null, rol: null }; }
}

async function sbGet(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
  });
  if (!r.ok) throw new Error('Supabase ' + r.status);
  return r.json();
}

async function sbPatch(path, body) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: 'PATCH',
    headers: {
      apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`,
      'Content-Type': 'application/json', Prefer: 'return=minimal',
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('Supabase PATCH ' + r.status + ' ' + (await r.text().catch(() => '')));
}

// ── TRAMA. LABS: helpers ──
const LABS_PTS_LECCION = 20;   // puntos de Liga por lección completada
const LABS_PTS_CURSO   = 100;  // bonus al terminar un curso entero

async function sbPost(path, body, prefer = 'return=representation') {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method: 'POST',
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json', Prefer: prefer },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('Supabase POST ' + r.status + ' ' + (await r.text().catch(() => '')));
  return prefer.includes('minimal') ? null : r.json().catch(() => null);
}

// ¿El email tiene suscripción de LABS activa y vigente? (encEmail ya viene encodeURIComponent)
async function labsSubActiva(encEmail) {
  const rows = await sbGet(`suscripciones?email=eq.${encEmail}&estado=eq.activa&select=vigencia_hasta&limit=1`);
  if (!rows || !rows[0]) return false;
  const v = rows[0].vigencia_hasta;
  return !v || new Date(v).getTime() > Date.now();
}

// Desbloqueo aparte (pago único): si el curso o recurso pertenece a un producto
// extra, además de la suscripción hace falta haberlo comprado. Devuelve null si
// no hay bloqueo extra, o { producto, titulo, precio } si falta comprarlo.
async function labsBloqueoExtra(producto, email, cache) {
  if (!producto) return null;
  if (!cache.compras) cache.compras = await comprasDe(email);
  if (cache.compras.has(producto)) return null;
  if (!cache.precios) cache.precios = await preciosProductos();
  return { producto, titulo: LABS_PRODUCTOS[producto].titulo, precio: cache.precios[producto] };
}

function labsCodigoCert() {
  const s = (globalThis.crypto?.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `TL-${s.slice(0, 4)}-${s.slice(4, 8)}`;
}

// Alta de quien suman a una campaña del ejecutivo: si no tiene cuenta en TRAMA. se la
// creamos y le llega el mail para elegir contraseña; siempre le avisamos por mail.
async function invitarEj({ email, rol, campania, ejecutivo }) {
  const H = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' };
  const site = process.env.SITE_URL || 'https://www.tramapunto.com';
  let nueva = false;
  const pass = 'Trama' + Math.random().toString(36).slice(2, 10) + Math.floor(10 + Math.random() * 89) + '!';
  const cr = await fetch(`${SB_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ email, password: pass, email_confirm: true, user_metadata: { rol: rol === 'marca' ? 'marca' : 'equipo' } }),
  });
  if (cr.ok) {
    nueva = true;
    await fetch(`${SB_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(`${site}/reset.html`)}`, {
      method: 'POST', headers: H, body: JSON.stringify({ email }),
    }).catch(() => {});
  }
  if (!process.env.RESEND_API_KEY) return;
  const esc = (x) => String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const que = rol === 'marca' ? 'aprobar el brief y las piezas' : 'subir y seguir las piezas';
  const html = `<div style="font-family:Arial,sans-serif;background:#080808;color:#F4F4EF;padding:32px">`
    + `<div style="font-weight:900;letter-spacing:.18em;color:#C8FF1A;font-size:18px">TRAMA.</div>`
    + `<h1 style="font-size:22px;margin:20px 0 8px">Te sumaron a “${esc(campania)}”</h1>`
    + `<p style="font-size:15px;line-height:1.5">${esc(ejecutivo)} te invitó a la campaña para ${que}.</p>`
    + (nueva ? `<p style="font-size:15px;line-height:1.5">Te creamos una cuenta con este mail. En otro mail te llega el link para elegir tu contraseña.</p>` : '')
    + `<p style="margin:24px 0"><a href="${site}/ejecutivo" style="background:#C8FF1A;color:#080808;padding:12px 18px;text-decoration:none;font-weight:800;border-radius:3px">Abrir la campaña</a></p>`
    + `</div>`;
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'TRAMA. <info@tramapunto.com>', reply_to: 'info.tramapunto@gmail.com', to: [email], subject: `Te sumaron a la campaña “${campania}” en TRAMA.`, html }),
  }).catch(() => {});
}

// Aviso corto de Gestión de cuentas: algo quedó esperando a esta persona.
async function avisarEj({ to, asunto, texto, campania, campania_id }) {
  if (!process.env.RESEND_API_KEY) return;
  const site = process.env.SITE_URL || 'https://www.tramapunto.com';
  const esc = (x) => String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const link = `${site}/ejecutivo#${String(campania_id || '').replace(/[^a-zA-Z0-9-]/g, '')}`;
  const html = `<div style="font-family:Arial,sans-serif;background:#080808;color:#F4F4EF;padding:32px">`
    + `<div style="font-weight:900;letter-spacing:.18em;color:#C8FF1A;font-size:18px">TRAMA.</div>`
    + `<p style="font-size:13px;color:#a3a39c;margin:20px 0 4px">${esc(campania)}</p>`
    + `<h1 style="font-size:21px;margin:0 0 10px;line-height:1.3">${esc(asunto)}</h1>`
    + (texto ? `<p style="font-size:15px;line-height:1.5;white-space:pre-line">${esc(texto)}</p>` : '')
    + `<p style="margin:24px 0"><a href="${link}" style="background:#C8FF1A;color:#080808;padding:12px 18px;text-decoration:none;font-weight:800;border-radius:3px">Abrir la campaña</a></p>`
    + `<p style="font-size:12px;color:#77776f">Te llega porque participás de esta campaña en TRAMA.</p></div>`;
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'TRAMA. <info@tramapunto.com>', reply_to: 'info.tramapunto@gmail.com', to: [to], subject: asunto, html }),
  }).catch(() => {});
}

export default async function handler(req, res) {
  const mpOauth = req.query && req.query.mp_oauth;

  // ══ OAuth MercadoPago: INICIO ══ (el creador logueado arranca la conexión)
  if (req.method === 'GET' && mpOauth === 'start') {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const email = await emailDelToken(token);
    if (!email) return res.status(401).json({ error: 'Sesión no válida' });
    if (!process.env.MP_CLIENT_ID) {
      return res.status(200).json({ mensaje: 'La conexión con MercadoPago todavía no está configurada. En breve queda lista.' });
    }
    try {
      const cre = await sbGet(`creators?email=ilike.${encodeURIComponent(email)}&limit=1&select=id`);
      if (!cre || !cre[0]) return res.status(404).json({ error: 'Perfil de creador no encontrado' });
      const state = (globalThis.crypto?.randomUUID?.() || String(Math.random()).slice(2) + Date.now());
      await sbPatch(`creators?id=eq.${encodeURIComponent(cre[0].id)}`, { mp_oauth_state: state });
      const url = `https://auth.mercadopago.com.ar/authorization`
        + `?client_id=${encodeURIComponent(process.env.MP_CLIENT_ID)}`
        + `&response_type=code&platform_id=mp`
        + `&state=${encodeURIComponent(state)}`
        + `&redirect_uri=${encodeURIComponent(MP_REDIRECT)}`;
      return res.status(200).json({ url });
    } catch (err) {
      console.error('mp start error:', err);
      return res.status(500).json({ error: 'No se pudo iniciar la conexión' });
    }
  }

  // ══ OAuth MercadoPago: CALLBACK ══ (MercadoPago nos manda code + state)
  if (req.method === 'GET' && mpOauth === 'callback') {
    const { code, state } = req.query || {};
    const back = (q) => { res.writeHead(302, { Location: `${process.env.SITE_URL}/perfil.html?mp=${q}` }); res.end(); };
    if (!code || !state) return back('err');
    try {
      const cre = await sbGet(`creators?mp_oauth_state=eq.${encodeURIComponent(state)}&limit=1&select=id`);
      if (!cre || !cre[0]) return back('err');

      const tok = await fetch('https://api.mercadopago.com/oauth/token', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: process.env.MP_CLIENT_ID,
          client_secret: process.env.MP_CLIENT_SECRET,
          grant_type: 'authorization_code',
          code, redirect_uri: MP_REDIRECT,
        }),
      });
      const t = await tok.json();
      if (!tok.ok || !t.access_token) { console.error('mp token error:', t); return back('err'); }

      const expira = t.expires_in ? new Date(Date.now() + Number(t.expires_in) * 1000).toISOString() : null;
      await sbPatch(`creators?id=eq.${encodeURIComponent(cre[0].id)}`, {
        mp_user_id: t.user_id ? String(t.user_id) : null,
        mp_access_token: encrypt(t.access_token),
        mp_refresh_token: encrypt(t.refresh_token || null),
        mp_token_expira: expira,
        mp_conectado: true,
        mp_oauth_state: null,
      });
      return back('ok');
    } catch (err) {
      console.error('mp callback error:', err);
      return back('err');
    }
  }

  // ══ Perfil propio ══
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const { email, rol } = await userDelToken(token);
  if (!email) return res.status(401).json({ error: 'Sesión no válida' });

  const enc = encodeURIComponent(email);

  // ══ Auto-borrado de la propia cuenta (creator o marca): libera el email para re-registro ══
  if (req.body && req.body.eliminar === true) {
    const H = { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` };
    const del = (path) => fetch(`${SB_URL}/rest/v1/${path}`, { method: 'DELETE', headers: H });
    try {
      // Match exacto (eq), NO ilike: el '_' es comodín en SQL y borraría la cuenta equivocada.
      const cre = await sbGet(`creators?email=eq.${enc}&limit=1&select=id`);
      const mar = (cre && cre[0]) ? null : await sbGet(`marcas?email=eq.${enc}&limit=1&select=id`);
      if (cre && cre[0]) {
        await del(`conexiones?creator_id=eq.${encodeURIComponent(cre[0].id)}`).catch(() => {});
        await del(`creators?id=eq.${encodeURIComponent(cre[0].id)}`);
      } else if (mar && mar[0]) {
        await del(`marcas?id=eq.${encodeURIComponent(mar[0].id)}`);
      }
      // Borrar la cuenta de Auth (lo que libera el email)
      const u = await fetch(`${SB_URL}/auth/v1/admin/users?email=${encodeURIComponent(email)}`, { headers: H }).then(r => r.ok ? r.json() : null).catch(() => null);
      const authId = u?.users?.[0]?.id || u?.[0]?.id || null;
      if (authId) await fetch(`${SB_URL}/auth/v1/admin/users/${authId}`, { method: 'DELETE', headers: H }).catch(() => {});
      return res.status(200).json({ ok: true, eliminado: true });
    } catch (err) {
      console.error('eliminar perfil error:', err);
      return res.status(500).json({ error: 'No se pudo eliminar la cuenta' });
    }
  }

  // ══ Bonus por seguir a @tramapunto: +50 puntos, una sola vez ══
  if (req.body && req.body.accion === 'follow_bonus') {
    try {
      const cre = await sbGet(`creators?email=eq.${enc}&limit=1&select=id,puntos,ig_follow_at`);
      if (!cre || !cre[0]) return res.status(404).json({ error: 'Perfil de creador no encontrado' });
      const c = cre[0];
      if (c.ig_follow_at) return res.status(200).json({ ok: true, yaReclamado: true, puntos: c.puntos });
      const nuevos = (Number(c.puntos) || 0) + 50;
      await sbPatch(`creators?id=eq.${encodeURIComponent(c.id)}`, { puntos: nuevos, ig_follow_at: new Date().toISOString() });
      return res.status(200).json({ ok: true, puntos: nuevos, sumado: 50 });
    } catch (err) {
      console.error('follow_bonus error:', err);
      return res.status(500).json({ error: 'No se pudo sumar los puntos' });
    }
  }

  // ══ Módulo de campañas del ejecutivo de cuentas ══
  // Vive acá (y no en un archivo nuevo) por el tope de 12 funciones. La lógica y los
  // permisos por rol están en lib/ejecutivo.js; las tablas ej_* no tienen acceso público.
  if (req.body && typeof req.body.ejec === 'string') {
    const db = restDb({ url: SB_URL, key: SB_SERVICE });
    const r = await handleEjecutivo({ email, op: req.body.ejec, data: req.body.data, db, svc: { invitar: invitarEj, avisar: avisarEj } });
    if (r.status === 500 && /Supabase 404|PGRST205|does not exist/i.test(String(r.body.detalle || ''))) {
      return res.status(503).json({ error: 'El módulo de campañas todavía no está activado en la base.', sinTablas: true });
    }
    if (r.status === 500) console.error('ejecutivo error:', req.body.ejec, r.body.detalle);
    return res.status(r.status).json(r.status === 500 ? { error: r.body.error } : r.body);
  }

  // ══ Firma de subida a Cloudflare R2 (presigned PUT): video o imagen ══
  // El navegador pide acá una URL temporal y sube el archivo DIRECTO a R2.
  // Gated por el JWT válido (ya verificado arriba). El Secret de R2 nunca sale del server.
  if (req.body && (req.body.accion === 'presign_upload' || req.body.accion === 'presign_video')) {
    const need = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_BASE'];
    if (need.some((k) => !process.env[k])) {
      return res.status(503).json({ error: 'El almacenamiento todavía no está configurado.' });
    }
    const contentType = String((req.body && req.body.content_type) || '');
    // scope decide carpeta y familia de archivo permitida.
    const scopeMap = {
      video: { folder: 'videos', family: 'video' },
      reel: { folder: 'reels', family: 'video' },
      foto: { folder: 'fotos', family: 'image' },
      pieza: { folder: 'piezas', family: 'pieza' },
    };
    const cfg = scopeMap[(req.body && req.body.scope)] || scopeMap.video;
    // Piezas para aprobar: livianas (las imágenes se achican en el navegador); el original va como link.
    if (cfg.family === 'pieza' && Number(req.body.size) > 25 * 1024 * 1024) {
      return res.status(413).json({ error: 'El archivo pesa más de 25 MB. Subí una versión liviana para aprobar y pegá el original como link.' });
    }
    const target = buildMediaTarget({
      scope: cfg.folder,
      family: cfg.family,
      ownerId: email.replace(/[@.]/g, '_'),
      contentType,
      publicBase: process.env.R2_PUBLIC_BASE,
    });
    if (!target) return res.status(400).json({ error: 'Tipo de archivo no permitido.' });
    try {
      const putUrl = presignPutUrl({
        accountId: process.env.R2_ACCOUNT_ID,
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        bucket: process.env.R2_BUCKET,
        key: target.key,
        expiresIn: 900,
      });
      return res.status(200).json({ putUrl, publicUrl: target.publicUrl });
    } catch (err) {
      console.error('presign_video error:', err);
      return res.status(500).json({ error: 'No se pudo preparar la subida.' });
    }
  }

  // ══════════════════════ TRAMA. LABS ══════════════════════
  // Contenido pago servido SOLO tras verificar suscripción activa. El cliente
  // nunca lee las tablas de cursos/lecciones/prompts directo.
  if (req.body && typeof req.body.labs === 'string') {
    try {
      const op = req.body.labs;
      const xc = {};   // cache de compras/precios de productos extra para este request

      // Estado de suscripción + progreso de un curso (para armar el player)
      if (op === 'estado') {
        const activa = await labsSubActiva(enc);
        let completadas = [];
        const rows = await sbGet(`progreso_lecciones?email=eq.${enc}&completado=is.true&select=leccion_id`);
        completadas = (rows || []).map((r) => r.leccion_id);
        return res.status(200).json({ ok: true, suscripcion: activa ? 'activa' : 'inactiva', completadas, alumno: email });
      }

      // Panel LABS del perfil del creador: suscripción + cursos con progreso + certificados.
      // Los títulos de curso son info pública (marketing); el progreso es del alumno.
      if (op === 'panel') {
        const activa = await labsSubActiva(enc);
        const sub = (await sbGet(`suscripciones?email=eq.${enc}&select=estado,vigencia_hasta,plan&limit=1`))[0] || null;
        const cursos = (await sbGet(`cursos?publicado=is.true&select=id,slug,titulo,subtitulo,nivel,portada_url,duracion_min,gratis,orden&order=orden.asc`)) || [];
        const lecs   = (await sbGet(`lecciones?select=id,curso_id,video_url`)) || [];
        const hechas = (await sbGet(`progreso_lecciones?email=eq.${enc}&completado=is.true&select=leccion_id`)) || [];
        const certs  = (await sbGet(`certificados?email=eq.${enc}&select=curso_id,codigo,emitido_at`)) || [];
        const hechasSet = new Set(hechas.map((h) => h.leccion_id));
        const certBy = {}; certs.forEach((c) => { certBy[c.curso_id] = c.codigo; });
        const cnt = {}; lecs.forEach((l) => { if (!cnt[l.curso_id]) cnt[l.curso_id] = { t: 0, h: 0, v: 0 }; cnt[l.curso_id].t++; if (l.video_url) cnt[l.curso_id].v++; if (hechasSet.has(l.id)) cnt[l.curso_id].h++; });
        const out = [];
        for (const c of cursos) {
          const k = cnt[c.id] || { t: 0, h: 0, v: 0 };
          const extra = await labsBloqueoExtra(productoDeCurso(c.slug), email, xc);
          out.push({ id: c.id, slug: c.slug, titulo: c.titulo, subtitulo: c.subtitulo, nivel: c.nivel, portada_url: c.portada_url, duracion_min: c.duracion_min, gratis: c.gratis, lecciones: k.t, completadas: k.h, pct: k.t ? Math.round((k.h * 100) / k.t) : 0, certificado: certBy[c.id] || null, pendiente: !k.v, bloqueo_extra: extra });
        }
        return res.status(200).json({ ok: true, suscripcion: activa ? 'activa' : 'inactiva', vigencia_hasta: sub ? sub.vigencia_hasta : null, cursos: out, certificados: certs });
      }

      // Contenido gated de una lección (video + texto + recursos) + temario del curso.
      // Acepta leccion_id, o curso_slug para abrir la primera lección pendiente
      // (si no hay suscripción, la primera lección de muestra del curso).
      if (op === 'leccion') {
        let id = String(req.body.leccion_id || '');
        const slug = String(req.body.curso_slug || '');
        let cur = null;
        if (!id && slug) {
          cur = (await sbGet(`cursos?slug=eq.${encodeURIComponent(slug)}&publicado=is.true&limit=1&select=id,slug,titulo,gratis`))[0];
          if (!cur) return res.status(404).json({ error: 'Curso no encontrado' });
        }
        const activa = await labsSubActiva(enc);
        let lec = id ? (await sbGet(`lecciones?id=eq.${encodeURIComponent(id)}&limit=1&select=*`))[0] : null;
        if (id && !lec) return res.status(404).json({ error: 'Lección no encontrada' });
        if (!cur) cur = (await sbGet(`cursos?id=eq.${encodeURIComponent(lec.curso_id)}&limit=1&select=id,slug,titulo,gratis`))[0];
        const temario = (await sbGet(`lecciones?curso_id=eq.${encodeURIComponent(cur.id)}&select=id,orden,titulo,duracion_seg,es_preview&order=orden.asc`)) || [];
        const hechas = new Set(((await sbGet(`progreso_lecciones?email=eq.${enc}&completado=is.true&select=leccion_id`)) || []).map((h) => h.leccion_id));
        // Curso con desbloqueo aparte: hace falta la suscripción Y la compra.
        const extra = await labsBloqueoExtra(productoDeCurso(cur.slug), email, xc);
        const puede = (l) => (activa && !extra) || (cur && cur.gratis) || l.es_preview;
        const noPuede = () => (activa && extra)
          ? res.status(402).json({ error: `Este curso se desbloquea aparte de la suscripción`, necesitaCompra: true, producto: extra.producto, precio: extra.precio, titulo: extra.titulo, curso_slug: cur.slug })
          : res.status(402).json({ error: 'Necesitás la suscripción de TRAMA. LABS', necesitaSuscripcion: true, ...(extra ? { producto: extra.producto, precio: extra.precio } : {}) });
        if (!lec) {
          const elegida = temario.find((l) => puede(l) && !hechas.has(l.id)) || temario.find((l) => puede(l));
          if (!elegida) return noPuede();
          lec = (await sbGet(`lecciones?id=eq.${encodeURIComponent(elegida.id)}&limit=1&select=*`))[0];
        }
        if (!puede(lec)) return noPuede();
        // Recursos: la lección guarda slugs; se resuelven contra el banco (solo título + id)
        const slugs = (Array.isArray(lec.recursos) ? lec.recursos : []).map((r) => (r && r.slug) || r).filter(Boolean);
        let recursos = [];
        if (slugs.length) {
          const banco = (await sbGet(`recursos_banco?select=*`)) || [];
          recursos = slugs.map((s) => {
            const b = banco.find((x) => x.slug === s);
            return b ? { id: b.id, titulo: b.titulo, descripcion: b.descripcion || '', disponible: !!(b.publicado && b.archivo_url) }
                     : { id: null, titulo: s, descripcion: '', disponible: false };
          });
        }
        // Nombre del alumno para el encabezado y la marca de agua (creador, marca o el mail).
        let nombreAlumno = email.split('@')[0];
        try {
          const per = (await sbGet(`creators?email=eq.${enc}&limit=1&select=nombre,apellido`))[0]
                   || (await sbGet(`marcas?email=eq.${enc}&limit=1&select=nombre,apellido`))[0];
          const nm = per ? [per.nombre, per.apellido].filter(Boolean).join(' ').trim() : '';
          if (nm) nombreAlumno = nm;
        } catch (_) { /* queda el mail */ }
        return res.status(200).json({
          ok: true,
          suscripcion: activa ? 'activa' : 'inactiva',
          curso: { id: cur.id, slug: cur.slug, titulo: cur.titulo },
          bloqueo_extra: extra,
          temario: temario.map((l) => ({ id: l.id, orden: l.orden, titulo: l.titulo, duracion_seg: l.duracion_seg, completada: hechas.has(l.id), bloqueada: !puede(l) })),
          leccion: { id: lec.id, titulo: lec.titulo, descripcion: lec.descripcion, contenido: lec.contenido || '', video_url: lec.video_url, duracion_seg: lec.duracion_seg, recursos, completada: hechas.has(lec.id) },
          alumno: { nombre: nombreAlumno },
          marca_agua: `${nombreAlumno !== email.split('@')[0] ? nombreAlumno + ' · ' : ''}${email}`,
        });
      }

      // Marcar lección completada → progreso + puntos de Liga + certificado al terminar
      if (op === 'completar') {
        const id = String(req.body.leccion_id || '');
        if (!id) return res.status(400).json({ error: 'Falta la lección' });
        const lec = (await sbGet(`lecciones?id=eq.${encodeURIComponent(id)}&limit=1&select=id,curso_id,es_preview`))[0];
        if (!lec) return res.status(404).json({ error: 'Lección no encontrada' });
        const cur = (await sbGet(`cursos?id=eq.${encodeURIComponent(lec.curso_id)}&limit=1&select=id,slug,titulo,gratis`))[0];
        const abierta = lec.es_preview || (cur && cur.gratis);
        if (!abierta && !(await labsSubActiva(enc))) {
          return res.status(402).json({ error: 'Necesitás la suscripción', necesitaSuscripcion: true });
        }
        if (!abierta) {
          const extra = await labsBloqueoExtra(productoDeCurso(cur && cur.slug), email, xc);
          if (extra) return res.status(402).json({ error: 'Este curso se desbloquea aparte de la suscripción', necesitaCompra: true, producto: extra.producto, precio: extra.precio });
        }

        // ¿Ya estaba completada? (para no re-sumar puntos)
        const ya = (await sbGet(`progreso_lecciones?email=eq.${enc}&leccion_id=eq.${encodeURIComponent(id)}&select=leccion_id&limit=1`))[0];
        let sumado = 0;
        if (!ya) {
          await sbPost('progreso_lecciones', { email, leccion_id: id, completado: true, completado_at: new Date().toISOString() }, 'return=minimal,resolution=ignore-duplicates');
          const cre = (await sbGet(`creators?email=eq.${enc}&limit=1&select=id,nombre,puntos`))[0];
          if (cre) { await sbPatch(`creators?id=eq.${encodeURIComponent(cre.id)}`, { puntos: (Number(cre.puntos) || 0) + LABS_PTS_LECCION }); sumado = LABS_PTS_LECCION; }
        }

        // ¿Completó TODAS las lecciones del curso? → certificado + bonus + aviso interno
        let curso_completo = false, certificado = null;
        const total = (await sbGet(`lecciones?curso_id=eq.${encodeURIComponent(lec.curso_id)}&select=id`)) || [];
        const hechas = (await sbGet(`progreso_lecciones?email=eq.${enc}&completado=is.true&select=leccion_id`)) || [];
        const hechasSet = new Set(hechas.map((h) => h.leccion_id));
        if (total.length && total.every((l) => hechasSet.has(l.id))) {
          curso_completo = true;
          const existe = (await sbGet(`certificados?email=eq.${enc}&curso_id=eq.${encodeURIComponent(lec.curso_id)}&select=codigo&limit=1`))[0];
          if (existe) { certificado = existe.codigo; }
          else {
            const codigo = labsCodigoCert();
            const cre = (await sbGet(`creators?email=eq.${enc}&limit=1&select=id,nombre,puntos`))[0];
            await sbPost('certificados', { email, curso_id: lec.curso_id, codigo, nombre_mostrado: (cre && cre.nombre) || email }, 'return=minimal,resolution=ignore-duplicates');
            certificado = codigo;
            if (cre) await sbPatch(`creators?id=eq.${encodeURIComponent(cre.id)}`, { puntos: (Number(cre.puntos) || 0) + LABS_PTS_CURSO });
            await sbPost('notificaciones', { para_email: email, tipo: 'sistema', titulo: '🎓 ¡Completaste un curso!', cuerpo: `Terminaste "${(cur && cur.titulo) || 'un curso'}" en TRAMA. LABS. Tu certificado ya está disponible.`, link: '/app.html' }, 'return=minimal').catch(() => {});
          }
        }
        return res.status(200).json({ ok: true, sumado, curso_completo, certificado });
      }

      // Biblioteca de prompts (texto gated) — requiere suscripción
      if (op === 'prompts') {
        if (!(await labsSubActiva(enc))) return res.status(402).json({ error: 'Necesitás la suscripción', necesitaSuscripcion: true });
        const rows = await sbGet(`prompts?publicado=is.true&select=id,grupo,titulo,etiqueta,prompt,imagen_url,orden,categoria_id&order=orden.asc`);
        // La página arma el índice con `doc` (capítulos → grupos → tarjetas).
        return res.status(200).json({ ok: true, doc: BIBLIOTECA, prompts: rows || [] });
      }

      // Banco de recursos: lista (solo títulos y a qué curso pertenecen). El archivo
      // se sigue pidiendo con op 'recurso', que exige suscripción.
      if (op === 'recursos') {
        const activa = await labsSubActiva(enc);
        const banco = (await sbGet(`recursos_banco?select=id,slug,titulo,descripcion,tipo,orden,publicado,archivo_url&order=orden.asc`)) || [];
        const cursos = (await sbGet(`cursos?publicado=is.true&select=id,titulo,orden&order=orden.asc`)) || [];
        const lecs = (await sbGet(`lecciones?select=curso_id,recursos`)) || [];
        const curTit = {}; const curOrd = {}; cursos.forEach((c) => { curTit[c.id] = c.titulo; curOrd[c.id] = c.orden; });
        const deSlug = {};
        lecs.forEach((l) => {
          if (!curTit[l.curso_id]) return;
          (Array.isArray(l.recursos) ? l.recursos : []).forEach((r) => {
            const s = (r && r.slug) || r; if (!s || typeof s !== 'string') return;
            if (!deSlug[s]) deSlug[s] = [];
            if (!deSlug[s].includes(l.curso_id)) deSlug[s].push(l.curso_id);
          });
        });
        const recursos = [];
        for (const b of banco) {
          const ids = (deSlug[b.slug] || []).sort((a, z) => (curOrd[a] || 0) - (curOrd[z] || 0));
          const extra = await labsBloqueoExtra(productoDeRecurso(b.slug), email, xc);
          recursos.push({ id: b.id, titulo: b.titulo, descripcion: b.descripcion || '', tipo: b.tipo || '', disponible: !!(b.publicado && b.archivo_url), cursos: ids.map((i) => curTit[i]), bloqueo_extra: extra });
        }
        return res.status(200).json({ ok: true, suscripcion: activa ? 'activa' : 'inactiva', recursos });
      }

      // Recurso del banco (archivo gated, view-only)
      if (op === 'recurso') {
        if (!(await labsSubActiva(enc))) return res.status(402).json({ error: 'Necesitás la suscripción', necesitaSuscripcion: true });
        const id = String(req.body.recurso_id || '');
        const r = (await sbGet(`recursos_banco?id=eq.${encodeURIComponent(id)}&publicado=is.true&limit=1&select=slug,titulo,archivo_url,tipo`))[0];
        if (!r) return res.status(404).json({ error: 'Recurso no encontrado' });
        const extra = await labsBloqueoExtra(productoDeRecurso(r.slug), email, xc);
        if (extra) return res.status(402).json({ error: 'Este recurso se desbloquea aparte de la suscripción', necesitaCompra: true, producto: extra.producto, precio: extra.precio, titulo: extra.titulo });
        delete r.slug;
        return res.status(200).json({ ok: true, recurso: r, marca_agua: `${email} · Propiedad de TRAMA.` });
      }

      return res.status(400).json({ error: 'Operación LABS desconocida' });
    } catch (err) {
      console.error('labs error:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  try {
    const como = String((req.query && req.query.como) || '').toLowerCase();
    const cre = await sbGet(`creators?email=ilike.${enc}&limit=1&select=*`);
    const mar = await sbGet(`marcas?email=ilike.${enc}&limit=1&select=*`);
    const hasC = cre && cre[0], hasM = mar && mar[0];
    // Prioridad: override explícito del switch de modo (?como=) > rol del registro
    // (metadata.rol) > creator primero (compat para cuentas viejas sin rol).
    let pick = null;
    if (como === 'marca' && hasM) pick = 'marca';
    else if (como === 'creator' && hasC) pick = 'creator';
    else if (rol === 'marca' && hasM) pick = 'marca';
    else if (rol === 'creator' && hasC) pick = 'creator';
    else if (hasC) pick = 'creator';
    else if (hasM) pick = 'marca';
    // Si el mismo email tiene perfil en la otra tabla, avisamos para el switch de modo.
    const otro = (pick === 'creator' && hasM) ? 'marca' : (pick === 'marca' && hasC) ? 'creator' : null;

    // ¿Tiene panel de campañas? (ejecutivo activo o sumado a alguna campaña). No frena el perfil.
    let panel = false;
    try {
      const [ej, mb] = await Promise.all([
        sbGet(`ejecutivos?email=eq.${enc}&activo=is.true&select=id&limit=1`),
        sbGet(`ej_miembros?email=eq.${enc}&select=id&limit=1`),
      ]);
      panel = !!((ej && ej[0]) || (mb && mb[0]));
    } catch (_) { panel = false; }

    if (pick === 'creator') {
      const prof = cre[0];
      // Nunca mandar los tokens de MercadoPago al navegador (solo si está conectado)
      delete prof.mp_access_token;
      delete prof.mp_refresh_token;
      delete prof.mp_oauth_state;
      return res.status(200).json({ type: 'creator', profile: prof, otro, panel_campanias: panel });
    }
    if (pick === 'marca') return res.status(200).json({ type: 'marca', profile: mar[0], otro, panel_campanias: panel });

    return res.status(200).json({ type: null });
  } catch (err) {
    console.error('mi-perfil error:', err);
    return res.status(500).json({ error: err.message });
  }
}
