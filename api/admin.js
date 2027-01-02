// api/admin.js
// Backend del panel admin de TRAMA.
// Toda operación sensible corre acá, con service_role, nunca en el navegador.
//
// Variables de entorno necesarias en Vercel:
//   ADMIN_PASS          → contraseña del panel (elegí una fuerte y larga)
//   SUPABASE_URL        → https://qoyekzqvjszeexdebrls.supabase.co
//   SUPABASE_SERVICE_KEY→ service_role key (Settings → API → service_role)
//   SITE_URL            → https://www.tramapunto.com (para los emails)
//
// El front manda la contraseña en el header 'x-admin-pass'. Se compara
// en el servidor con una comparación de tiempo constante propia (sin
// depender del módulo 'crypto', para que funcione en cualquier runtime).

import { presignPutUrl, presignGetUrl, buildMediaTarget } from '../lib/r2-presign.js';

const SB_URL      = process.env.SUPABASE_URL;
const SB_SERVICE  = process.env.SUPABASE_SERVICE_KEY;
const ADMIN_PASS  = process.env.ADMIN_PASS;
const SITE_URL    = process.env.SITE_URL || 'https://www.tramapunto.com';

// Comparación de contraseñas resistente a timing attacks, sin 'crypto'.
function passOk(input) {
  if (!input || !ADMIN_PASS) return false;
  const a = String(input);
  const b = String(ADMIN_PASS);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Helper para pegarle a Supabase con service_role (bypassea RLS)
async function sb(path, method = 'GET', body = null) {
  const opts = {
    method,
    headers: {
      'apikey': SB_SERVICE,
      'Authorization': `Bearer ${SB_SERVICE}`,
      'Content-Type': 'application/json',
      'Prefer': method === 'PATCH' || method === 'DELETE' ? 'return=minimal' : 'return=representation',
    },
  };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, opts);
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.message || `Supabase HTTP ${r.status}`);
  }
  return method === 'PATCH' || method === 'DELETE' ? null : r.json();
}

// Dispara un email vía la función existente de Resend (no rompe si falla)
async function enviarEmail(tipo, to, data) {
  try {
    await fetch(`${SITE_URL}/api/enviar-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo, to, data }),
    });
  } catch (_) { /* el email es best-effort, no bloquea la operación */ }
}

// Envoltura de email con el estilo de TRAMA. (para los envíos del panel)
function emailWrap({ kicker, titulo, cuerpoHtml, ctaText, ctaHref }) {
  const cta = ctaText && ctaHref ? `<a href="${ctaHref}" style="display:inline-block;background:#C8FF1A;color:#080808;padding:12px 24px;font-weight:900;font-size:13px;letter-spacing:.12em;text-transform:uppercase;border-radius:2px;text-decoration:none;margin-top:8px">${ctaText}</a>` : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>TRAMA.</title></head>
<body style="margin:0;padding:0;background:#080808;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#080808;padding:40px 20px"><tr><td align="center">
    <table width="100%" style="max-width:560px;background:#111;border:1px solid #1a1a1a;border-radius:4px;overflow:hidden">
      <tr><td style="background:#080808;padding:24px 32px;border-bottom:1px solid #1a1a1a">
        <span style="font-size:20px;font-weight:900;letter-spacing:.18em;color:#C8FF1A">TRAMA.</span>
      </td></tr>
      <tr><td style="padding:32px">
        ${kicker ? `<p style="margin:0 0 8px;font-size:13px;color:#C8FF1A;font-weight:700;letter-spacing:.1em;text-transform:uppercase">${kicker}</p>` : ''}
        ${titulo ? `<h1 style="margin:0 0 16px;font-size:24px;font-weight:900;text-transform:uppercase;letter-spacing:-.02em;color:#F4F4EF">${titulo}</h1>` : ''}
        <div style="font-size:15px;color:#bbb;line-height:1.7">${cuerpoHtml}</div>
        ${cta}
      </td></tr>
      <tr><td style="padding:20px 32px;border-top:1px solid #1a1a1a;background:#0d0d0d">
        <p style="margin:0;font-size:11px;color:#555;line-height:1.6">© TRAMA. — Buenos Aires, Argentina<br>
          <a href="${SITE_URL}" style="color:#C8FF1A;text-decoration:none">tramapunto.com</a> ·
          <a href="mailto:info.tramapunto@gmail.com" style="color:#555;text-decoration:none">info.tramapunto@gmail.com</a>
        </p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

// Envío por lotes vía Resend. htmlFn(nombre) → cuerpo del mail por destinatario.
async function enviarBatch(dests, asunto, htmlFn) {
  const RESEND = process.env.RESEND_API_KEY;
  if (!RESEND) throw new Error('Falta RESEND_API_KEY');
  let enviados = 0;
  for (let i = 0; i < dests.length; i += 100) {
    const grupo = dests.slice(i, i + 100).map(d => ({
      from: 'TRAMA. <info@tramapunto.com>',
      reply_to: 'info.tramapunto@gmail.com',
      to: [String(d.email).trim()],
      subject: asunto,
      html: htmlFn(d.nombre),
    }));
    const r = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(grupo),
    });
    if (r.ok) { const j = await r.json().catch(() => ({})); enviados += (j.data && j.data.length) || grupo.length; }
  }
  return enviados;
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Whitelist: devuelve solo las claves permitidas que vinieron definidas.
function pick(o, keys) { const r = {}; for (const k of keys) if (o && o[k] !== undefined) r[k] = o[k]; return r; }

// Fecha de hoy en ART (UTC-3) como 'YYYY-MM-DD', para marcar inicio/cierre por día.
function hoyART() { return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); }

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  // 1) Autenticación
  if (!passOk(req.headers['x-admin-pass'])) {
    return res.status(401).json({ error: 'No autorizado' });
  }

  const { action, payload = {} } = req.body || {};

  try {
    switch (action) {

      // — Listar creators (todos, para el panel) —
      case 'list_creators': {
        const data = await sb('creators?select=*&order=created_at.desc');
        return res.status(200).json({ ok: true, data });
      }

      // — Listar campañas (todas, incluidas en_revision) —
      case 'list_campanias': {
        const data = await sb('campanias_con_conteo?select=*&order=created_at.desc');
        return res.status(200).json({ ok: true, data });
      }

      // — Ver postulaciones de una campaña (con datos del creador) —
      case 'list_postulaciones': {
        const { campania_id } = payload;
        if (!campania_id) return res.status(400).json({ error: 'Falta campania_id' });
        const data = await sb(
          `postulaciones?campania_id=eq.${campania_id}&select=*,creators(nombre,apellido,email,tel,ig_user,ig_seg,niches,avatar_url)&order=created_at.desc`
        );
        return res.status(200).json({ ok: true, data });
      }

      // — Listar marcas (+ stats de compra) y separar a los creadores que compran —
      case 'list_marcas': {
        const [marcas, conexiones, creators, camps] = await Promise.all([
          sb('marcas?select=*&order=created_at.desc'),
          sb('conexiones?select=marca_email,estado,monto').catch(() => []),
          sb('creators?select=id,email,nombre,apellido').catch(() => []),
          sb('campanias_con_conteo?select=marca_email,estado,total_postulaciones').catch(() => []),
        ]);
        // Campañas por email de marca (total, activas, postulaciones acumuladas).
        const campsPorEmail = {};
        (camps || []).forEach(c => {
          const e = String(c.marca_email || '').toLowerCase(); if (!e) return;
          const o = (campsPorEmail[e] = campsPorEmail[e] || { total: 0, activas: 0, postulaciones: 0 });
          o.total++;
          if (c.estado === 'activa') o.activas++;
          o.postulaciones += Number(c.total_postulaciones || 0);
        });
        const pagadas = (conexiones || []).filter(c => (c.estado || 'pagado') === 'pagado');
        const comprasPorEmail = {};
        pagadas.forEach(c => {
          const e = String(c.marca_email || '').toLowerCase(); if (!e) return;
          (comprasPorEmail[e] = comprasPorEmail[e] || { n: 0, monto: 0 }).n++;
          comprasPorEmail[e].monto += Number(c.monto || 0);
        });
        const emailsMarca = new Set((marcas || []).map(m => String(m.email || '').toLowerCase()));
        const creatorByEmail = Object.fromEntries((creators || []).map(c => [String(c.email || '').toLowerCase(), c]));
        // Compradores que NO son marcas registradas → creadores (u otros) que compran contactos
        const compradores_no_marca = [];
        Object.keys(comprasPorEmail).forEach(e => {
          if (emailsMarca.has(e)) return;
          const cr = creatorByEmail[e];
          compradores_no_marca.push({ email: e, nombre: cr ? `${cr.nombre || ''} ${cr.apellido || ''}`.trim() : null, esCreador: !!cr, ...comprasPorEmail[e] });
        });
        compradores_no_marca.sort((a, b) => b.n - a.n);
        const data = (marcas || []).map(m => {
          const e = String(m.email || '').toLowerCase();
          return {
            ...m,
            compras: comprasPorEmail[e] || { n: 0, monto: 0 },
            campanias: campsPorEmail[e] || { total: 0, activas: 0, postulaciones: 0 },
          };
        });
        return res.status(200).json({ ok: true, data, compradores_no_marca });
      }

      // — Convertir el brief de una marca en una campaña (queda en revisión) —
      case 'campania_desde_marca': {
        const { marca_id } = payload;
        if (!marca_id) return res.status(400).json({ error: 'Falta marca_id' });
        const rows = await sb(`marcas?id=eq.${marca_id}&select=*`);
        const m = rows?.[0];
        if (!m) return res.status(404).json({ error: 'Marca no encontrada' });
        const marcaName = m.nombre_marca || m.razon_social || `${m.nombre || ''} ${m.apellido || ''}`.trim() || 'Marca';
        const tieneBrief = m.brief && String(m.brief).trim();
        // Sin brief no falla: crea un borrador con texto de ejemplo para completar.
        const descripcion = tieneBrief
          ? String(m.brief).slice(0, 4000)
          : (m.descripcion && String(m.descripcion).trim())
            ? String(m.descripcion).slice(0, 4000)
            : `(Completar) Campaña de ${marcaName}. Describí qué producto/servicio es, qué buscás y qué perfil de creador necesitás antes de activarla.`;
        const created = await sb('campanias', 'POST', {
          marca_nombre: marcaName,
          marca_email: m.email,
          marca_telefono: m.tel || null,
          titulo: (marcaName + ' busca creadores de contenido').slice(0, 120),
          descripcion,
          tipo: 'ugc',
          estado: 'en_revision',
          nota_admin: tieneBrief ? 'Generada desde el brief de registro de la marca.' : 'Borrador creado sin brief — completar antes de activar.',
        });
        return res.status(200).json({ ok: true, campania: created?.[0] || null });
      }

      // — Export de todas las postulaciones (con creador y título de campaña) —
      case 'export_postulaciones': {
        const posts = await sb('postulaciones?select=*,creators(nombre,apellido,email)&order=created_at.desc');
        const camps = await sb('campanias?select=id,titulo');
        const ct = Object.fromEntries((camps || []).map(c => [String(c.id), c.titulo]));
        const data = (posts || []).map(p => ({ ...p, campania_titulo: ct[String(p.campania_id)] || '' }));
        return res.status(200).json({ ok: true, data });
      }

      // — Cambiar estado de un creator (aprobar/rechazar) + email —
      case 'set_creator_status': {
        const { id, status, nota } = payload;
        if (!id || !status) return res.status(400).json({ error: 'Faltan id/status' });
        const body = { status };
        if (nota !== undefined) body.admin_nota = nota;
        await sb(`creators?id=eq.${id}`, 'PATCH', body);

        // Email al creador
        const rows = await sb(`creators?id=eq.${id}&select=nombre,email`);
        const c = rows?.[0];
        if (c) {
          if (status === 'aprobado') {
            await enviarEmail('creator_aprobado', c.email, { nombre: c.nombre });
            // Notificación in-app de bienvenida
            await sb('notificaciones', 'POST', {
              para_email: c.email, tipo: 'sistema', titulo: '¡Tu perfil fue aprobado! ✅',
              cuerpo: 'Ya estás visible en la bolsa de TRAMA. Completá tu perfil y entrá a la Liga para ganar visibilidad.', link: '/perfil.html',
            }).catch(() => {});
          }
          if (status === 'rechazado') {
            await sb('notificaciones', 'POST', {
              para_email: c.email, tipo: 'sistema', titulo: 'Novedades sobre tu perfil',
              cuerpo: (nota && String(nota).trim())
                ? ('Tu perfil necesita unos ajustes antes de entrar a la bolsa: ' + String(nota).trim())
                : 'Tu perfil todavía no fue aprobado. Revisá que esté completo o escribinos a info.tramapunto@gmail.com.',
              link: '/perfil.html',
            }).catch(() => {});
            await enviarEmail('creator_rechazado', c.email, { nombre: c.nombre, nota: nota || '' });
          }
        }
        return res.status(200).json({ ok: true });
      }

      // — Cambiar estado de una campaña (activar/cerrar/rechazar) + email —
      case 'set_campania_status': {
        const { id, estado, nota } = payload;
        if (!id || !estado) return res.status(400).json({ error: 'Faltan id/estado' });
        const body = { estado };
        if (nota !== undefined) body.nota_admin = nota;
        // Al publicar por primera vez se marca el inicio de la búsqueda = hoy.
        if (estado === 'activa') {
          const cur = await sb(`campanias?id=eq.${id}&select=fecha_inicio`);
          if (cur?.[0] && !cur[0].fecha_inicio) body.fecha_inicio = hoyART();
        }
        await sb(`campanias?id=eq.${id}`, 'PATCH', body);

        // Email a la marca cuando se activa
        if (estado === 'activa') {
          const rows = await sb(`campanias?id=eq.${id}&select=marca_nombre,marca_email,titulo`);
          const m = rows?.[0];
          if (m) await enviarEmail('campania_activa', m.marca_email, {
            nombre: m.marca_nombre, titulo: m.titulo,
          });
        }
        return res.status(200).json({ ok: true });
      }

      // — Fijar / quitar la fecha de cierre de la búsqueda (desde el admin) —
      case 'set_campania_fecha_limite': {
        const { id, fecha_limite } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        const f = (fecha_limite && String(fecha_limite).trim())
          ? String(fecha_limite).trim().slice(0, 10)
          : null;
        await sb(`campanias?id=eq.${id}`, 'PATCH', { fecha_limite: f });
        return res.status(200).json({ ok: true, fecha_limite: f });
      }

      case 'delete_campania': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        // FK seguras: postulaciones.campania_id = CASCADE, conexiones.campania_id = SET NULL
        await sb(`campanias?id=eq.${id}`, 'DELETE');
        return res.status(200).json({ ok: true });
      }

      // — Crear acceso (login) para una marca cargada a mano —
      // Genera la cuenta de Auth con una contraseña temporal y la devuelve
      // para que el admin se la pase a la marca. No manda emails automáticos.
      case 'dar_acceso_marca': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        const rows = await sb(`marcas?id=eq.${id}&select=email,nombre`);
        const m = rows && rows[0];
        if (!m || !m.email) return res.status(400).json({ error: 'La marca no tiene email cargado' });
        const email = String(m.email).toLowerCase();

        // Contraseña temporal legible (cumple el mínimo de 8 y mezcla tipos)
        const temp = 'Trama' + Math.random().toString(36).slice(2, 7) + Math.floor(10 + Math.random() * 89) + '!';
        const cr = await fetch(`${SB_URL}/auth/v1/admin/users`, {
          method: 'POST',
          headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: temp, email_confirm: true }),
        });
        if (!cr.ok) {
          const t = await cr.text().catch(() => '');
          if (cr.status === 422 || /already|registered|exists/i.test(t)) {
            return res.status(409).json({ error: 'Esta marca ya tiene una cuenta de acceso.' });
          }
          return res.status(500).json({ error: 'No se pudo crear el acceso', detail: t });
        }
        return res.status(200).json({ ok: true, email, password: temp, nombre: m.nombre || '' });
      }

      // — Enviar un email puntual a UNA marca —
      case 'enviar_email_marca': {
        const { id, asunto, cuerpo } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        if (!asunto || !cuerpo) return res.status(400).json({ error: 'Falta asunto o cuerpo' });
        if (!process.env.RESEND_API_KEY) return res.status(500).json({ error: 'Falta RESEND_API_KEY' });
        const rows = await sb(`marcas?id=eq.${id}&select=email,nombre`);
        const m = rows && rows[0];
        if (!m || !m.email) return res.status(400).json({ error: 'La marca no tiene email cargado' });
        const cuerpoBase = escapeHtml(cuerpo).replace(/\n/g, '<br>');
        const htmlFn = (nombre) => emailWrap({
          titulo: '',
          cuerpoHtml: `<p style="margin:0 0 16px">Hola <strong style="color:#F4F4EF">${escapeHtml(nombre) || 'equipo'}</strong>,</p>` +
                      cuerpoBase.replace(/\{nombre\}/g, escapeHtml(nombre) || 'equipo'),
          ctaText: 'Ir a TRAMA.', ctaHref: SITE_URL,
        });
        const enviados = await enviarBatch([{ nombre: m.nombre, email: m.email }], asunto, htmlFn);
        if (!enviados) return res.status(500).json({ error: 'No se pudo enviar el email' });
        return res.status(200).json({ ok: true, enviados, email: m.email });
      }

      // — Avisar a TODOS los creadores aprobados de una campaña nueva —
      case 'notificar_campania': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        const rows = await sb(`campanias?id=eq.${id}&select=titulo,descripcion,tipo`);
        const c = rows?.[0];
        if (!c) return res.status(404).json({ error: 'Campaña no encontrada' });
        const creators = await sb('creators?status=eq.aprobado&select=nombre,email');
        const dests = (creators || [])
          .filter(x => x.email && /@/.test(x.email))
          .map(x => ({ nombre: x.nombre, email: x.email }));
        if (!dests.length) return res.status(200).json({ ok: true, notificados: 0, enviados: 0, total: 0 });
        const desc = (c.descripcion || '').trim();
        const cuerpoNotif = desc
          ? desc.slice(0, 200) + (desc.length > 200 ? '…' : '')
          : 'Una marca publicó una nueva campaña. Postulate desde Oportunidades.';
        // 1) Notificación in-app (campanita del perfil) — SIEMPRE, no depende del email
        const notifRows = dests.map(d => ({
          para_email: d.email, tipo: 'sistema',
          titulo: `📋 Nueva campaña: ${c.titulo}`,
          cuerpo: cuerpoNotif,
          link: '/oportunidades.html',
        }));
        let notificados = 0;
        for (let i = 0; i < notifRows.length; i += 500) {
          const chunk = notifRows.slice(i, i + 500);
          await sb('notificaciones', 'POST', chunk);
          notificados += chunk.length;
        }
        // 2) Email opcional: solo si hay RESEND configurado (no frena la notificación in-app)
        let enviados = 0;
        if (process.env.RESEND_API_KEY) {
          const htmlFn = (nombre) => emailWrap({
            kicker: 'Nueva campaña 📋',
            titulo: c.titulo,
            cuerpoHtml:
              `<p style="margin:0 0 16px">Hola <strong style="color:#F4F4EF">${escapeHtml(nombre) || 'crack'}</strong>,</p>` +
              `<p style="margin:0 0 16px">Una marca publicó una nueva campaña en TRAMA. y ya podés postularte:</p>` +
              `<p style="margin:0 0 6px;font-size:15px;color:#F4F4EF;font-weight:700">${escapeHtml(c.titulo)}</p>` +
              `<p style="margin:0 0 16px;color:#999;line-height:1.6">${escapeHtml(desc.slice(0, 260))}${desc.length > 260 ? '…' : ''}</p>`,
            ctaText: 'Ver y postularme →',
            ctaHref: `${SITE_URL}/oportunidades.html`,
          });
          enviados = await enviarBatch(dests, `Nueva campaña en TRAMA.: ${c.titulo}`, htmlFn);
        }
        return res.status(200).json({ ok: true, notificados, enviados, total: dests.length });
      }

      // — Guardar nota interna de un creator —
      case 'set_creator_nota': {
        const { id, nota } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        await sb(`creators?id=eq.${id}`, 'PATCH', { admin_nota: nota || null });
        return res.status(200).json({ ok: true });
      }

      // — Leer la configuración (precios) —
      case 'get_config': {
        const data = await sb('config?select=*&order=clave');
        return res.status(200).json({ ok: true, data });
      }

      // — Firmar subida de imagen de la landing a R2 (admin) —
      // El navegador del admin pide una URL temporal y sube la imagen DIRECTO a R2.
      // El Secret de R2 nunca sale del server. Gateado por x-admin-pass (ya validado arriba).
      case 'landing_presign': {
        const need = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_BASE'];
        if (need.some(k => !process.env[k])) {
          return res.status(503).json({ error: 'Almacenamiento no configurado' });
        }
        const ct = String(payload.content_type || '');
        const slot = String(payload.scope || 'hero').replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'hero';
        const target = buildMediaTarget({
          scope: `landing/${slot}`, family: 'image', ownerId: 'admin',
          contentType: ct, publicBase: process.env.R2_PUBLIC_BASE,
        });
        if (!target) return res.status(400).json({ error: 'Tipo de archivo no permitido (solo imagen)' });
        const putUrl = presignPutUrl({
          accountId: process.env.R2_ACCOUNT_ID,
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
          bucket: process.env.R2_BUCKET, key: target.key, expiresIn: 900,
        });
        return res.status(200).json({ ok: true, putUrl, publicUrl: target.publicUrl });
      }

      // — Limpiar cuentas de Auth sin perfil (huérfanas) —
      case 'limpiar_huerfanas': {
        // Ejecutivos y gente sumada a sus campañas (equipo, marca) tienen cuenta sin fila en
        // creators/marcas: no son huérfanas.
        const [creators, marcas, ejecutivos, miembros] = await Promise.all([
          sb('creators?select=email').catch(() => []),
          sb('marcas?select=email').catch(() => []),
          sb('ejecutivos?select=email').catch(() => []),
          sb('ej_miembros?select=email').catch(() => []),
        ]);
        const conPerfil = new Set([...(creators || []), ...(marcas || []), ...(ejecutivos || []), ...(miembros || [])].map(x => String(x.email || '').toLowerCase()).filter(Boolean));
        const borrados = [];
        let page = 1, revisados = 0;
        while (page <= 30) {
          const r = await fetch(`${SB_URL}/auth/v1/admin/users?page=${page}&per_page=100`, {
            headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
          });
          if (!r.ok) break;
          const j = await r.json().catch(() => ({}));
          const users = j.users || [];
          if (!users.length) break;
          revisados += users.length;
          for (const u of users) {
            const em = String(u.email || '').toLowerCase();
            if (!em || conPerfil.has(em)) continue;
            const dr = await fetch(`${SB_URL}/auth/v1/admin/users/${u.id}`, {
              method: 'DELETE',
              headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}` },
            });
            if (dr.ok) borrados.push(u.email);
          }
          if (users.length < 100) break;
          page++;
        }
        return res.status(200).json({ ok: true, borrados, revisados });
      }

      // — Guardar un valor de configuración —
      case 'set_config': {
        const { clave, valor } = payload;
        if (!clave || valor === undefined) {
          return res.status(400).json({ error: 'Faltan clave/valor' });
        }
        if (clave.startsWith('precio_')) {
          const n = Number(valor);
          if (!Number.isFinite(n) || n < 0 || n > 10000000) {
            return res.status(400).json({ error: 'Precio inválido' });
          }
        }
        // Upsert manual: PATCH si la clave existe, INSERT si no.
        // (Antes un PATCH sobre una clave inexistente devolvía OK sin
        //  cambiar nada → el precio quedaba "pegado" en el fallback.)
        const existe = await sb(`config?clave=eq.${encodeURIComponent(clave)}&select=clave`);
        if (existe && existe.length) {
          await sb(`config?clave=eq.${encodeURIComponent(clave)}`, 'PATCH', { valor: String(valor) });
        } else {
          await sb('config', 'POST', { clave, valor: String(valor) });
        }
        return res.status(200).json({ ok: true });
      }

      // — Eliminar un creator DEFINITIVAMENTE (fila + cuenta de Auth) —
      case 'delete_creator': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        let email = null;
        try {
          const rows = await sb(`creators?id=eq.${id}&select=email`);
          email = rows?.[0]?.email || null;
        } catch (_) { /* seguimos igual */ }
        // Las conexiones (ventas) tienen FK sin cascade: hay que borrarlas antes.
        // El resto (reseñas, vistas, postulaciones, favoritos) cae solo por ON DELETE CASCADE.
        try { await sb(`conexiones?creator_id=eq.${id}`, 'DELETE'); } catch (_) { /* sin ventas */ }
        await sb(`creators?id=eq.${id}`, 'DELETE');
        if (email) {
          try {
            const u = await fetch(
              `${SB_URL}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
              { headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` } }
            ).then(r => r.ok ? r.json() : null);
            const authId = u?.users?.[0]?.id || u?.[0]?.id || null;
            if (authId) {
              await fetch(`${SB_URL}/auth/v1/admin/users/${authId}`, {
                method: 'DELETE',
                headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` },
              });
            }
          } catch (_) { /* best-effort */ }
        }
        return res.status(200).json({ ok: true });
      }

      // — Eliminar una marca DEFINITIVAMENTE (fila + cuenta de Auth) —
      case 'delete_marca': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        let email = null;
        try {
          const rows = await sb(`marcas?id=eq.${id}&select=email`);
          email = rows?.[0]?.email || null;
        } catch (_) { /* seguimos igual */ }
        await sb(`marcas?id=eq.${id}`, 'DELETE');
        if (email) {
          try {
            const u = await fetch(
              `${SB_URL}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
              { headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` } }
            ).then(r => r.ok ? r.json() : null);
            const authId = u?.users?.[0]?.id || u?.[0]?.id || null;
            if (authId) {
              await fetch(`${SB_URL}/auth/v1/admin/users/${authId}`, {
                method: 'DELETE',
                headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` },
              });
            }
          } catch (_) { /* best-effort */ }
        }
        return res.status(200).json({ ok: true });
      }

      // — Crear cuentas de acceso para creators que no la tienen (backfill) —
      case 'backfill_cuentas': {
        const LOTE = Math.min(Number(payload.limit) || 20, 40);
        const creators = await sb('creators?select=email');
        const emailsCreators = [...new Set(
          (creators || []).map(c => (c.email || '').trim().toLowerCase()).filter(Boolean)
        )];
        const authEmails = new Set();
        let page = 1;
        for (;;) {
          const r = await fetch(`${SB_URL}/auth/v1/admin/users?page=${page}&per_page=1000`, {
            headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` },
          });
          if (!r.ok) break;
          const j = await r.json();
          const list = j.users || j.data || (Array.isArray(j) ? j : []);
          list.forEach(u => u.email && authEmails.add(u.email.trim().toLowerCase()));
          if (!list.length || list.length < 1000) break;
          page++;
          if (page > 20) break;
        }
        const faltantes = emailsCreators.filter(e => !authEmails.has(e));
        const aProcesar = faltantes.slice(0, LOTE);
        let creadas = 0, mails = 0;
        const errores = [];
        for (const email of aProcesar) {
          try {
            const cr = await fetch(`${SB_URL}/auth/v1/admin/users`, {
              method: 'POST',
              headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, email_confirm: true }),
            });
            if (!cr.ok) { const e = await cr.json().catch(() => ({})); throw new Error(e.msg || e.message || `HTTP ${cr.status}`); }
            creadas++;
            const rec = await fetch(`${SB_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(`${SITE_URL}/reset.html`)}`, {
              method: 'POST',
              headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ email }),
            });
            if (rec.ok) mails++;
          } catch (e) {
            errores.push({ email, error: e.message });
          }
        }
        return res.status(200).json({
          ok: true,
          total_faltantes: faltantes.length,
          creadas, mails,
          restantes: faltantes.length - aProcesar.length,
          errores,
        });
      }

      // — Definir una contraseña nueva para un creator (desde el admin) —
      case 'set_creator_password': {
        const { email, password } = payload;
        if (!email || !password) return res.status(400).json({ error: 'Faltan email/password' });
        if (String(password).length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
        const u = await fetch(
          `${SB_URL}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
          { headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` } }
        ).then(r => r.ok ? r.json() : null);
        const authId = u?.users?.[0]?.id || u?.[0]?.id || null;
        if (!authId) return res.status(404).json({ error: 'Ese creator no tiene cuenta de acceso' });
        const up = await fetch(`${SB_URL}/auth/v1/admin/users/${authId}`, {
          method: 'PUT',
          headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: String(password) }),
        });
        if (!up.ok) { const e = await up.json().catch(() => ({})); throw new Error(e.msg || e.message || `HTTP ${up.status}`); }
        return res.status(200).json({ ok: true });
      }

      // — Mandarle a un creator el email de reseteo de contraseña —
      case 'send_reset': {
        const { email } = payload;
        if (!email) return res.status(400).json({ error: 'Falta email' });
        const rr = await fetch(`${SB_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(`${SITE_URL}/reset.html`)}`, {
          method: 'POST',
          headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        if (!rr.ok) { const e = await rr.json().catch(() => ({})); throw new Error(e.msg || e.message || `HTTP ${rr.status}`); }
        return res.status(200).json({ ok: true });
      }

      // — Recordatorio de portfolio a los creadores que no lo cargaron —
      case 'recordar_portfolio': {
        const RESEND = process.env.RESEND_API_KEY;
        if (!RESEND) return res.status(500).json({ error: 'Falta RESEND_API_KEY' });

        const creators = await sb('creators?select=nombre,email,links,status');
        const faltan = (creators || []).filter(c => {
          const sinLink = !c.links || (Array.isArray(c.links) && c.links.filter(Boolean).length === 0);
          return c.email && /@/.test(c.email) && c.status !== 'rechazado' && sinLink;
        });
        if (!faltan.length) {
          return res.status(200).json({ ok: true, enviados: 0, total: 0, msg: 'Todos ya tienen portfolio cargado' });
        }

        const html = (nombre) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>TRAMA.</title></head>
<body style="margin:0;padding:0;background:#080808;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#080808;padding:40px 20px"><tr><td align="center">
    <table width="100%" style="max-width:560px;background:#111;border:1px solid #1a1a1a;border-radius:4px;overflow:hidden">
      <tr><td style="background:#080808;padding:24px 32px;border-bottom:1px solid #1a1a1a">
        <span style="font-size:20px;font-weight:900;letter-spacing:.18em;color:#C8FF1A">TRAMA.</span>
      </td></tr>
      <tr><td style="padding:32px">
        <p style="margin:0 0 8px;font-size:13px;color:#C8FF1A;font-weight:700;letter-spacing:.1em;text-transform:uppercase">Sumá tu portfolio 📎</p>
        <h1 style="margin:0 0 16px;font-size:24px;font-weight:900;text-transform:uppercase;letter-spacing:-.02em;color:#F4F4EF">Mostrá tu trabajo, ${nombre || 'crack'}</h1>
        <p style="margin:0 0 16px;font-size:15px;color:#999;line-height:1.7">
          Las marcas ahora pueden ver una <strong style="color:#F4F4EF">preview de tu portfolio</strong> antes de contactarte.
          Cargá el link a tu mejor contenido en tu perfil y aumentá tus chances de que te elijan.
        </p>
        <a href="${SITE_URL}/perfil.html" style="display:inline-block;background:#C8FF1A;color:#080808;padding:12px 24px;font-weight:900;font-size:13px;letter-spacing:.12em;text-transform:uppercase;border-radius:2px;text-decoration:none">Cargar mi portfolio →</a>
        <p style="margin:24px 0 0;font-size:12px;color:#555;line-height:1.6">Entrá a tu perfil, andá a "Editar" y pegá el link en el campo de Portfolio.</p>
      </td></tr>
      <tr><td style="padding:20px 32px;border-top:1px solid #1a1a1a;background:#0d0d0d">
        <p style="margin:0;font-size:11px;color:#555;line-height:1.6">© TRAMA. — Buenos Aires, Argentina<br>
          <a href="${SITE_URL}" style="color:#C8FF1A;text-decoration:none">tramapunto.com</a> ·
          <a href="mailto:info.tramapunto@gmail.com" style="color:#555;text-decoration:none">info.tramapunto@gmail.com</a>
        </p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;

        let enviados = 0;
        for (let i = 0; i < faltan.length; i += 100) {
          const grupo = faltan.slice(i, i + 100).map(c => ({
            from: 'TRAMA. <info@tramapunto.com>',
            reply_to: 'info.tramapunto@gmail.com',
            to: [c.email.trim()],
            subject: 'Cargá tu portfolio en TRAMA. 📎',
            html: html(c.nombre),
          }));
          const r = await fetch('https://api.resend.com/emails/batch', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(grupo),
          });
          if (r.ok) { const j = await r.json().catch(() => ({})); enviados += (j.data && j.data.length) || grupo.length; }
        }
        return res.status(200).json({ ok: true, enviados, total: faltan.length });
      }

      // — Eliminar una foto de muestra de un creador (moderación) —
      case 'remove_creator_foto': {
        const { id, url } = payload;
        if (!id || !url) return res.status(400).json({ error: 'Faltan id/url' });
        const rows = await sb(`creators?id=eq.${id}&select=fotos`);
        const actuales = Array.isArray(rows?.[0]?.fotos) ? rows[0].fotos : [];
        const fotos = actuales.filter(f => f !== url);
        await sb(`creators?id=eq.${id}`, 'PATCH', { fotos });
        // Borrar el archivo del Storage (best-effort)
        try {
          const marker = '/storage/v1/object/public/creator-fotos/';
          const i = url.indexOf(marker);
          if (i >= 0) {
            const path = url.slice(i + marker.length);
            await fetch(`${SB_URL}/storage/v1/object/creator-fotos/${path}`, {
              method: 'DELETE',
              headers: { 'apikey': SB_SERVICE, 'Authorization': `Bearer ${SB_SERVICE}` },
            });
          }
        } catch (_) { /* no bloquea */ }
        return res.status(200).json({ ok: true, fotos });
      }

      // — Métricas del negocio para el dashboard —
      case 'metrics': {
        const [conexiones, creators, campanias, marcas, resenas, postulaciones, vistas, reelSubs] = await Promise.all([
          sb('conexiones?select=monto,origen,estado,creator_id,created_at,marca_email').catch(() => []),
          sb('creators?select=id,nombre,status,racha,es_campeon,ig_user,puntos,reel_boost,rating_prom,rating_count').catch(() => []),
          sb('campanias?select=estado').catch(() => []),
          sb('marcas?select=email').catch(() => []),
          sb('resenas?select=rating,oculta,created_at').catch(() => []),
          sb('postulaciones?select=estado').catch(() => []),
          sb('vistas_perfil?select=id').catch(() => []),
          sb('reel_submissions?select=creator_id,estado,tipo').catch(() => []),
        ]);
        const num = v => Number(v || 0);
        const pagadas = (conexiones || []).filter(c => (c.estado || 'pagado') === 'pagado');
        const ym = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
        const esDelMes = c => (c.created_at || '').slice(0, 7) === ym;

        const ingresos = pagadas.reduce((a, c) => a + num(c.monto), 0);
        const delMes = pagadas.filter(esDelMes);
        const origen = {
          bolsa: pagadas.filter(c => c.origen !== 'campania').length,
          campania: pagadas.filter(c => c.origen === 'campania').length,
        };

        const byId = Object.fromEntries((creators || []).map(c => [String(c.id), c.nombre]));
        const porCreador = {};
        pagadas.forEach(c => {
          const k = String(c.creator_id);
          if (!k || k === 'null') return;
          (porCreador[k] = porCreador[k] || { ventas: 0, monto: 0 }).ventas++;
          porCreador[k].monto += num(c.monto);
        });
        const top = Object.entries(porCreador)
          .map(([id, v]) => ({ nombre: byId[id] || '—', ventas: v.ventas, monto: v.monto }))
          .sort((a, b) => b.ventas - a.ventas).slice(0, 5);

        const ultimas = [...pagadas]
          .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).slice(0, 6)
          .map(c => ({ nombre: byId[String(c.creator_id)] || '—', monto: num(c.monto), origen: c.origen || 'bolsa', fecha: c.created_at }));

        // Devoluciones / contracargos
        const devueltas = (conexiones || []).filter(c => c.estado === 'devuelto');
        const devoluciones = {
          n: devueltas.length,
          monto: devueltas.reduce((a, c) => a + num(c.monto), 0),
          list: [...devueltas]
            .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).slice(0, 8)
            .map(c => ({ nombre: byId[String(c.creator_id)] || '—', monto: num(c.monto), origen: c.origen || 'bolsa', fecha: c.created_at })),
        };

        const cr = creators || [];
        const creadores = {
          total: cr.length,
          aprobados: cr.filter(c => c.status === 'aprobado').length,
          pendientes: cr.filter(c => c.status === 'pendiente' || !c.status).length,
          rechazados: cr.filter(c => c.status === 'rechazado').length,
          jugando: cr.filter(c => num(c.racha) > 0).length,
        };
        const champ = cr.find(c => c.es_campeon);
        const cp = campanias || [];

        // Métricas nuevas
        const vistasTotal = (vistas || []).length;
        const conversion = vistasTotal ? Math.round((pagadas.length / vistasTotal) * 100) : 0;
        const ticket = pagadas.length ? Math.round(ingresos / pagadas.length) : 0;
        const compradoras = new Set(pagadas.map(c => String(c.marca_email || '').toLowerCase()).filter(Boolean)).size;
        const resVis = (resenas || []).filter(r => !r.oculta);
        const hace7 = Date.now() - 7 * 86400000;
        const resenasRecientes = resVis.filter(r => r.created_at && new Date(r.created_at).getTime() >= hace7).length;
        const resenasStat = { total: resVis.length, prom: resVis.length ? (resVis.reduce((a, r) => a + num(r.rating), 0) / resVis.length) : 0, recientes: resenasRecientes };
        const marcasStat = { total: (marcas || []).length, compradoras };
        const postStat = { total: (postulaciones || []).length };
        // Ventas por día, últimos 30 (UTC) — el panel permite ver 7/14/30
        const ventasPorDia = [];
        for (let i = 29; i >= 0; i--) ventasPorDia.push({ dia: new Date(Date.now() - i * 86400000).toISOString().slice(0, 10), n: 0, monto: 0 });
        const didx = Object.fromEntries(ventasPorDia.map((d, i) => [d.dia, i]));
        pagadas.forEach(c => { const k = (c.created_at || '').slice(0, 10); if (k in didx) { ventasPorDia[didx[k]].n++; ventasPorDia[didx[k]].monto += num(c.monto); } });

        // Fuentes de registro (fetch aparte: si la columna no existe aún, no rompe el resto)
        let fuentes = null;
        try {
          const [cf, mf] = await Promise.all([
            sb('creators?select=fuente'),
            sb('marcas?select=fuente').catch(() => []),
          ]);
          const map = {};
          [...(cf || []), ...(mf || [])].forEach(x => {
            const k = (x.fuente && String(x.fuente).trim()) || 'directo';
            map[k] = (map[k] || 0) + 1;
          });
          fuentes = Object.entries(map).map(([fuente, n]) => ({ fuente, n })).sort((a, b) => b.n - a.n).slice(0, 10);
        } catch (_) { fuentes = null; }  // columna 'fuente' aún no creada

        // Reels / seguidores pendientes de verificar
        const reelsPend = (reelSubs || []).filter(s => (s.estado || 'pendiente') === 'pendiente').length;

        // Chequeo de integridad: puntos/boost que no tengan un reporte aprobado detrás
        const aprobadoPorCreador = new Set(
          (reelSubs || []).filter(s => s.estado === 'aprobado').map(s => String(s.creator_id))
        );
        const anomalias = [];
        for (const c of (cr || [])) {
          const idc = String(c.id);
          const tienePuntos = num(c.puntos) > 0;
          const tieneBoost = c.reel_boost === true;
          if ((tienePuntos || tieneBoost) && !aprobadoPorCreador.has(idc)) {
            anomalias.push({
              nombre: c.ig_user || c.nombre || '—',
              motivo: tieneBoost ? 'destacado sin reel aprobado' : `${num(c.puntos)} pts sin reporte aprobado`,
            });
          }
        }

        return res.status(200).json({
          ok: true,
          data: {
            ingresos, ventas: pagadas.length,
            ventasMes: delMes.length, ingresosMes: delMes.reduce((a, c) => a + num(c.monto), 0),
            origen, creadores, top, ultimas, fuentes,
            vistas: vistasTotal, conversion, ticket,
            resenas: resenasStat, marcas: marcasStat, postulaciones: postStat, ventasPorDia,
            reelsPend, anomalias: anomalias.slice(0, 12), anomaliasTotal: anomalias.length,
            devoluciones,
            campeon: champ ? (champ.ig_user || champ.nombre) : null,
            campanias: { total: cp.length, activas: cp.filter(c => c.estado === 'activa').length, en_revision: cp.filter(c => c.estado === 'en_revision').length },
          },
        });
      }

      // — Exportar conexiones/ventas (filas crudas para armar el CSV en el panel) —
      case 'export_conexiones': {
        const cx = await sb('conexiones?select=*&order=created_at.desc');
        return res.status(200).json({ ok: true, data: cx || [] });
      }

      // — Envío masivo de emails a un segmento —
      case 'envio_masivo': {
        const { asunto, cuerpo, segmento } = payload;
        if (!asunto || !cuerpo) return res.status(400).json({ error: 'Falta asunto o cuerpo' });
        if (!process.env.RESEND_API_KEY) return res.status(500).json({ error: 'Falta RESEND_API_KEY' });

        let dests = [];
        const quiereCreators = segmento === 'creators_aprobados' || segmento === 'creators_todos' || segmento === 'todos';
        const quiereMarcas = segmento === 'marcas' || segmento === 'todos';

        if (quiereCreators) {
          const c = await sb('creators?select=nombre,email,status');
          let list = (c || []).filter(x => x.status !== 'rechazado');
          if (segmento === 'creators_aprobados') list = list.filter(x => x.status === 'aprobado');
          dests = dests.concat(list.map(x => ({ nombre: x.nombre, email: x.email })));
        }
        if (quiereMarcas) {
          const m = await sb('marcas?select=nombre,email');
          dests = dests.concat((m || []).map(x => ({ nombre: x.nombre, email: x.email })));
        }

        // Limpiar + deduplicar por email
        const seen = new Set();
        dests = dests.filter(d => {
          if (!d.email || !/@/.test(d.email)) return false;
          const e = d.email.trim().toLowerCase();
          if (seen.has(e)) return false;
          seen.add(e); return true;
        });
        if (!dests.length) return res.status(200).json({ ok: true, enviados: 0, total: 0, msg: 'Sin destinatarios' });

        const cuerpoBase = escapeHtml(cuerpo).replace(/\n/g, '<br>');
        const htmlFn = (nombre) => emailWrap({
          titulo: '',
          cuerpoHtml: `<p style="margin:0 0 16px">Hola <strong style="color:#F4F4EF">${escapeHtml(nombre) || 'crack'}</strong>,</p>` +
                      cuerpoBase.replace(/\{nombre\}/g, escapeHtml(nombre) || 'crack'),
          ctaText: 'Ir a TRAMA.', ctaHref: SITE_URL,
        });

        const enviados = await enviarBatch(dests, asunto, htmlFn);
        return res.status(200).json({ ok: true, enviados, total: dests.length });
      }

      // — Notificación in-app masiva a un segmento (sin límite de emails) —
      case 'notif_masiva': {
        const { titulo, cuerpo, segmento, link } = payload;
        if (!titulo) return res.status(400).json({ error: 'Falta el título' });
        let emails = [];
        const quiereCreators = segmento === 'creators_aprobados' || segmento === 'creators_todos' || segmento === 'todos';
        const quiereMarcas = segmento === 'marcas' || segmento === 'todos';
        if (quiereCreators) {
          const c = await sb('creators?select=email,status');
          let list = (c || []).filter(x => x.status !== 'rechazado');
          if (segmento === 'creators_aprobados') list = list.filter(x => x.status === 'aprobado');
          emails = emails.concat(list.map(x => x.email));
        }
        if (quiereMarcas) {
          const m = await sb('marcas?select=email');
          emails = emails.concat((m || []).map(x => x.email));
        }
        const seen = new Set();
        emails = emails.filter(e => {
          if (!e || !/@/.test(e)) return false;
          const k = String(e).trim().toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k); return true;
        });
        if (!emails.length) return res.status(200).json({ ok: true, enviados: 0, total: 0 });
        const rows = emails.map(e => ({ para_email: e, tipo: 'sistema', titulo, cuerpo: cuerpo || null, link: link || '/perfil.html' }));
        let enviados = 0;
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500);
          await sb('notificaciones', 'POST', chunk);
          enviados += chunk.length;
        }
        return res.status(200).json({ ok: true, enviados, total: emails.length });
      }

      // — Notificación in-app a UN creador puntual (p. ej. aviso de contacto en campos públicos) —
      case 'notif_creator': {
        const { id, titulo, cuerpo, link } = payload;
        if (!id || !titulo) return res.status(400).json({ error: 'Faltan id/titulo' });
        const rows = await sb(`creators?id=eq.${id}&select=email`);
        const c = rows && rows[0];
        if (!c || !c.email) return res.status(400).json({ error: 'Creador sin email' });
        await sb('notificaciones', 'POST', {
          para_email: c.email, tipo: 'sistema', titulo,
          cuerpo: cuerpo || null, link: link || '/perfil.html',
        });
        return res.status(200).json({ ok: true });
      }

      // — Destacar un creador por hacer el reel etiquetando a TRAMA (ranking en postulaciones) —
      case 'set_reel_boost': {
        const { id, on } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        const body = on
          ? { reel_boost: true, reel_boost_at: new Date().toISOString() }
          : { reel_boost: false, reel_boost_at: null };
        await sb(`creators?id=eq.${id}`, 'PATCH', body);
        if (on) {
          const rows = await sb(`creators?id=eq.${id}&select=email`);
          const c = rows && rows[0];
          if (c && c.email) {
            await sb('notificaciones', 'POST', {
              para_email: c.email, tipo: 'sistema',
              titulo: '⭐ ¡Quedaste destacado en TRAMA.!',
              cuerpo: 'Gracias por tu reel etiquetando a TRAMA. A partir de ahora tus postulaciones aparecen primero para las marcas.',
              link: '/perfil.html',
            }).catch(() => {});
          }
        }
        return res.status(200).json({ ok: true });
      }

      // — Reels / seguidores auto-reportados por creadores (a verificar) —
      case 'list_reel_submissions': {
        const subs = await sb('reel_submissions?select=*&order=created_at.desc&limit=200');
        const ids = [...new Set((subs || []).map(s => s.creator_id).filter(Boolean))];
        let byId = {};
        if (ids.length) {
          const cre = await sb(`creators?id=in.(${ids.map(encodeURIComponent).join(',')})&select=id,nombre,apellido,email,ig_user,puntos,reel_boost`);
          byId = Object.fromEntries((cre || []).map(c => [String(c.id), c]));
        }
        const data = (subs || []).map(s => ({ ...s, creator: byId[String(s.creator_id)] || null }));
        return res.status(200).json({ ok: true, data, pendientes: data.filter(s => s.estado === 'pendiente').length });
      }

      case 'moderar_reel_submission': {
        const { id, accion } = payload;
        if (!id || !['aprobar', 'rechazar'].includes(accion)) return res.status(400).json({ error: 'Faltan datos' });
        const rows = await sb(`reel_submissions?id=eq.${id}&select=*`);
        const s = rows && rows[0];
        if (!s) return res.status(404).json({ error: 'No encontrada' });
        if (s.estado !== 'pendiente') return res.status(409).json({ error: 'Ya fue moderada' });

        if (accion === 'rechazar') {
          await sb(`reel_submissions?id=eq.${id}`, 'PATCH', { estado: 'rechazado' });
          return res.status(200).json({ ok: true });
        }
        // aprobar → suma puntos (reel 100 / follow 50) y destaca si es reel
        const pts = s.tipo === 'follow' ? 50 : 100;
        const cre = (await sb(`creators?id=eq.${s.creator_id}&select=id,email,nombre,puntos`))?.[0];
        await sb(`reel_submissions?id=eq.${id}`, 'PATCH', { estado: 'aprobado', puntos: pts });
        if (cre) {
          const body = { puntos: (Number(cre.puntos) || 0) + pts };
          if (s.tipo === 'reel') { body.reel_boost = true; body.reel_boost_at = new Date().toISOString(); }
          await sb(`creators?id=eq.${s.creator_id}`, 'PATCH', body);
          if (cre.email) {
            await sb('notificaciones', 'POST', {
              para_email: cre.email, tipo: 'sistema',
              titulo: s.tipo === 'follow' ? '⭐ +50 puntos por seguirnos' : '⭐ +100 puntos por tu reel',
              cuerpo: s.tipo === 'follow'
                ? '¡Gracias por seguir a @tramapunto! Sumaste 50 puntos para destacar.'
                : '¡Gracias por tu reel etiquetando a TRAMA! Sumaste 100 puntos y tus postulaciones aparecen primero.',
              link: '/perfil.html',
            }).catch(() => {});
          }
        }
        return res.status(200).json({ ok: true, puntos: pts });
      }

      case 'list_notif': {
        const data = await sb('notificaciones?para_admin=is.true&select=*&order=created_at.desc&limit=50');
        const noLeidas = (data || []).filter(n => !n.leida).length;
        return res.status(200).json({ ok: true, notif: data || [], noLeidas });
      }

      case 'notif_leidas': {
        await sb('notificaciones?para_admin=is.true&leida=is.false', 'PATCH', { leida: true });
        return res.status(200).json({ ok: true });
      }

      case 'list_resenas': {
        const r = await sb('resenas?select=*&order=created_at.desc');
        const ids = [...new Set((r || []).map(x => x.creator_id).filter(Boolean))];
        let names = {};
        if (ids.length) {
          const cs = await sb(`creators?id=in.(${ids.join(',')})&select=id,nombre,apellido`);
          names = Object.fromEntries((cs || []).map(c => [c.id, `${c.nombre || ''} ${c.apellido || ''}`.trim()]));
        }
        return res.status(200).json({ ok: true, resenas: (r || []).map(x => ({ ...x, creador: names[x.creator_id] || '—' })) });
      }

      case 'moderar_resena': {
        const { id, oculta } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        await sb(`resenas?id=eq.${id}`, 'PATCH', { oculta: !!oculta });
        return res.status(200).json({ ok: true });
      }

      case 'responder_resena': {
        const { id, respuesta } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        await sb(`resenas?id=eq.${id}`, 'PATCH', { respuesta: (respuesta || '').trim() || null, respuesta_at: new Date().toISOString() });
        return res.status(200).json({ ok: true });
      }

      case 'delete_resena': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        await sb(`resenas?id=eq.${id}`, 'DELETE');
        return res.status(200).json({ ok: true });
      }

      case 'programar_envio': {
        const { asunto, cuerpo, segmento, enviar_at } = payload;
        if (!asunto || !cuerpo || !enviar_at) return res.status(400).json({ error: 'Faltan datos (asunto, cuerpo o fecha)' });
        if (new Date(enviar_at).getTime() <= Date.now()) return res.status(400).json({ error: 'La fecha debe ser futura' });
        await sb('emails_programados', 'POST', { asunto, cuerpo, segmento: segmento || 'todos', enviar_at, estado: 'pendiente' });
        return res.status(200).json({ ok: true });
      }

      case 'list_programados': {
        const r = await sb('emails_programados?select=*&order=enviar_at.desc');
        return res.status(200).json({ ok: true, programados: r || [] });
      }

      case 'cancelar_programado': {
        const { id } = payload;
        if (!id) return res.status(400).json({ error: 'Falta id' });
        await sb(`emails_programados?id=eq.${id}&estado=eq.pendiente`, 'PATCH', { estado: 'cancelado' });
        return res.status(200).json({ ok: true });
      }

      // ═══════════════════════ TRAMA. LABS ═══════════════════════
      case 'labs_list': {
        const [cursos, categorias, anuncios] = await Promise.all([
          sb('cursos?select=*,categorias(nombre)&order=orden.asc'),
          sb('categorias?select=*&order=tipo.asc,orden.asc'),
          sb('anuncios?select=*&order=created_at.desc'),
        ]);
        return res.status(200).json({ ok: true, cursos: cursos || [], categorias: categorias || [], anuncios: anuncios || [] });
      }

      // — Ejecutivos de cuentas (módulo de campañas): listar y dar de alta/baja —
      case 'ej_list': {
        const [ejs, camps] = await Promise.all([
          sb('ejecutivos?select=*&order=created_at.desc'),
          sb('ej_campanias?select=ejecutivo_id,estado'),
        ]);
        const cuenta = {};
        for (const c of camps || []) cuenta[c.ejecutivo_id] = (cuenta[c.ejecutivo_id] || 0) + 1;
        return res.status(200).json({ ok: true, data: (ejs || []).map((e) => ({ ...e, campanias: cuenta[e.id] || 0 })) });
      }
      case 'ej_set': {
        const email = String(payload.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Mail no válido' });
        const row = { email, activo: payload.activo !== false };
        if (payload.nombre !== undefined) row.nombre = String(payload.nombre || '').slice(0, 120) || null;
        if (payload.agencia !== undefined) row.agencia = String(payload.agencia || '').slice(0, 120) || null;
        const ya = await sb(`ejecutivos?email=eq.${encodeURIComponent(email)}&select=id`);
        if (ya && ya[0]) await sb(`ejecutivos?id=eq.${ya[0].id}`, 'PATCH', row);
        else await sb('ejecutivos', 'POST', row);
        return res.status(200).json({ ok: true });
      }

      // — Desbloqueos aparte de LABS (pago único): listar compras y dar/quitar cortesía —
      // Las compras pagas las escribe el webhook de MercadoPago; acá solo se
      // agregan o quitan cortesías (estado 'cortesia'), nunca se toca una paga.
      case 'labs_compras': {
        const data = await sb('labs_compras?select=email,producto,monto,moneda,estado,mp_payment_id,created_at&order=created_at.desc').catch(() => null);
        return res.status(200).json({ ok: true, data: data || [], tabla: data !== null });
      }
      case 'labs_compra_cortesia': {
        const email = String(payload.email || '').trim().toLowerCase();
        const producto = String(payload.producto || '');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Mail no válido' });
        if (!/^[a-z0-9_-]{2,40}$/.test(producto)) return res.status(400).json({ error: 'Producto inválido' });
        if (payload.activo === false) {
          await sb(`labs_compras?email=eq.${encodeURIComponent(email)}&producto=eq.${encodeURIComponent(producto)}&estado=eq.cortesia`, 'DELETE');
        } else {
          const ya = await sb(`labs_compras?email=eq.${encodeURIComponent(email)}&producto=eq.${encodeURIComponent(producto)}&estado=in.(pagado,cortesia)&select=id`);
          if (!(ya && ya[0])) await sb('labs_compras', 'POST', { email, producto, estado: 'cortesia', monto: 0 });
        }
        return res.status(200).json({ ok: true });
      }

      // — Accesos a LABS dados a mano (cortesía): listar, dar y quitar —
      // Se guardan en `suscripciones` con procesador 'admin' y plan 'cortesia'.
      // Nunca se toca una suscripción paga (MercadoPago, Gumroad, etc.).
      case 'labs_accesos': {
        const data = await sb('suscripciones?select=email,plan,estado,procesador,vigencia_hasta,created_at,updated_at&order=updated_at.desc.nullslast');
        return res.status(200).json({ ok: true, data: data || [] });
      }
      case 'labs_acceso_set': {
        const email = String(payload.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Mail no válido' });
        const activo = payload.activo !== false;
        let hasta = null;
        if (payload.vigencia_hasta) {
          const d = new Date(String(payload.vigencia_hasta) + (String(payload.vigencia_hasta).length === 10 ? 'T23:59:59-03:00' : ''));
          if (isNaN(d.getTime())) return res.status(400).json({ error: 'Fecha no válida' });
          hasta = d.toISOString();
        }
        const ya = (await sb(`suscripciones?email=eq.${encodeURIComponent(email)}&select=email,estado,procesador`)) || [];
        const fila = ya[0];
        const esPaga = fila && fila.procesador && fila.procesador !== 'admin';
        const ahora = new Date().toISOString();
        if (activo) {
          if (esPaga && fila.estado === 'activa') return res.status(409).json({ error: 'Esa persona ya tiene una suscripción paga activa.' });
          const row = { estado: 'activa', plan: 'cortesia', procesador: 'admin', vigencia_hasta: hasta, updated_at: ahora };
          if (fila) await sb(`suscripciones?email=eq.${encodeURIComponent(email)}`, 'PATCH', row);
          else await sb('suscripciones', 'POST', { email, ...row });
        } else {
          if (!fila) return res.status(404).json({ error: 'Esa persona no tiene acceso.' });
          if (esPaga) return res.status(409).json({ error: 'Es una suscripción paga: se cancela desde el medio de pago, no desde acá.' });
          await sb(`suscripciones?email=eq.${encodeURIComponent(email)}`, 'PATCH', { estado: 'cancelada', updated_at: ahora });
        }
        return res.status(200).json({ ok: true });
      }

      // — Lista de espera / interesados de LABS (para el reporte) —
      case 'labs_interesados': {
        const data = await sb('labs_interesados?select=email,fuente,created_at&order=created_at.desc');
        return res.status(200).json({ ok: true, data: data || [] });
      }

      // — Importación (una vez) de los interesados viejos que quedaron en R2 —
      case 'labs_importar_waitlist': {
        const need = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'];
        if (need.some((k) => !process.env[k])) return res.status(503).json({ error: 'R2 no configurado' });
        const creds = {
          accountId: process.env.R2_ACCOUNT_ID,
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
          bucket: process.env.R2_BUCKET,
        };
        // 1) Listar todas las keys bajo waitlist/ (con paginación)
        const keys = [];
        let tok;
        do {
          const q = { 'list-type': '2', prefix: 'waitlist/' };
          if (tok) q['continuation-token'] = tok;
          const url = presignGetUrl({ ...creds, key: '', query: q, expiresIn: 120 });
          const r = await fetch(url);
          if (!r.ok) { const t = await r.text().catch(() => ''); return res.status(502).json({ error: 'R2 list ' + r.status, detalle: t.slice(0, 160) }); }
          const xml = await r.text();
          for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) { if (m[1].endsWith('.json')) keys.push(m[1]); }
          const trunc = /<IsTruncated>true<\/IsTruncated>/.test(xml);
          const nt = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
          tok = trunc && nt ? nt[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'") : null;
        } while (tok);

        // 2) Leer cada objeto (en lotes paralelos) y juntar emails únicos
        const porEmail = new Map();
        for (let i = 0; i < keys.length; i += 20) {
          const textos = await Promise.all(keys.slice(i, i + 20).map(async (k) => {
            try { const u = presignGetUrl({ ...creds, key: k, expiresIn: 120 }); const r = await fetch(u); return r.ok ? await r.text() : null; }
            catch { return null; }
          }));
          for (const txt of textos) {
            if (!txt) continue;
            try {
              const j = JSON.parse(txt);
              const email = String(j.email || '').trim().toLowerCase();
              if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
              if (!porEmail.has(email)) porEmail.set(email, { email, fuente: j.fuente || 'labs-hub', ...(j.ts ? { created_at: j.ts } : {}) });
            } catch { /* objeto no-JSON: se ignora */ }
          }
        }
        const rows = [...porEmail.values()];

        // 3) Upsert en labs_interesados (ignora duplicados por email)
        let importados = 0;
        for (let i = 0; i < rows.length; i += 500) {
          const lote = rows.slice(i, i + 500);
          const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/labs_interesados?on_conflict=email`, {
            method: 'POST',
            headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: JSON.stringify(lote),
          });
          if (!r.ok) { const t = await r.text().catch(() => ''); return res.status(502).json({ error: 'DB ' + r.status, detalle: t.slice(0, 160) }); }
          importados += lote.length;
        }
        return res.status(200).json({ ok: true, encontrados: keys.length, emails: rows.length, importados });
      }

      case 'labs_save_curso': {
        const d = pick(payload, ['slug', 'titulo', 'subtitulo', 'descripcion', 'nivel', 'instructor', 'categoria_id', 'portada_url', 'duracion_min', 'orden', 'gratis', 'proteger_contenido', 'publicado']);
        if (!d.slug || !d.titulo) return res.status(400).json({ error: 'Faltan slug y título' });
        if (payload.id) { await sb(`cursos?id=eq.${payload.id}`, 'PATCH', d); return res.status(200).json({ ok: true, id: payload.id }); }
        const r = await sb('cursos', 'POST', d); return res.status(200).json({ ok: true, curso: r && r[0] });
      }
      case 'labs_delete_curso': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        await sb(`cursos?id=eq.${payload.id}`, 'DELETE'); return res.status(200).json({ ok: true });
      }

      case 'labs_list_lecciones': {
        if (!payload.curso_id) return res.status(400).json({ error: 'Falta curso_id' });
        const r = await sb(`lecciones?curso_id=eq.${payload.curso_id}&select=*&order=orden.asc`);
        return res.status(200).json({ ok: true, lecciones: r || [] });
      }
      case 'labs_save_leccion': {
        const d = pick(payload, ['curso_id', 'orden', 'titulo', 'descripcion', 'contenido', 'video_url', 'duracion_seg', 'recursos', 'es_preview']);
        if (!d.curso_id || !d.titulo) return res.status(400).json({ error: 'Faltan curso_id y título' });
        if (payload.id) { await sb(`lecciones?id=eq.${payload.id}`, 'PATCH', d); return res.status(200).json({ ok: true, id: payload.id }); }
        const r = await sb('lecciones', 'POST', d); return res.status(200).json({ ok: true, leccion: r && r[0] });
      }
      case 'labs_set_video': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        const v = payload.video_url ? String(payload.video_url).trim() : null;
        if (v && !/^https:\/\/player\.vimeo\.com\/video\/\d+(\?h=[0-9a-f]+)?$/i.test(v)) return res.status(400).json({ error: 'El link no es de Vimeo' });
        await sb(`lecciones?id=eq.${encodeURIComponent(payload.id)}`, 'PATCH', { video_url: v });
        return res.status(200).json({ ok: true });
      }
      case 'labs_delete_leccion': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        await sb(`lecciones?id=eq.${payload.id}`, 'DELETE'); return res.status(200).json({ ok: true });
      }

      case 'labs_list_prompts': {
        const r = await sb('prompts?select=*&order=orden.asc');
        return res.status(200).json({ ok: true, prompts: r || [] });
      }
      case 'labs_save_prompt': {
        const d = pick(payload, ['categoria_id', 'grupo', 'titulo', 'etiqueta', 'prompt', 'imagen_url', 'orden', 'publicado']);
        if (!d.titulo) return res.status(400).json({ error: 'Falta título' });
        if (payload.id) { await sb(`prompts?id=eq.${payload.id}`, 'PATCH', d); return res.status(200).json({ ok: true, id: payload.id }); }
        const r = await sb('prompts', 'POST', d); return res.status(200).json({ ok: true, prompt: r && r[0] });
      }
      case 'labs_delete_prompt': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        await sb(`prompts?id=eq.${payload.id}`, 'DELETE'); return res.status(200).json({ ok: true });
      }

      case 'labs_list_recursos': {
        const r = await sb('recursos_banco?select=*&order=orden.asc');
        return res.status(200).json({ ok: true, recursos: r || [] });
      }
      case 'labs_save_recurso': {
        const d = pick(payload, ['categoria_id', 'titulo', 'slug', 'descripcion', 'archivo_url', 'tipo', 'orden', 'publicado']);
        if (!d.titulo) return res.status(400).json({ error: 'Falta título' });
        if (payload.id) { await sb(`recursos_banco?id=eq.${payload.id}`, 'PATCH', d); return res.status(200).json({ ok: true, id: payload.id }); }
        const r = await sb('recursos_banco', 'POST', d); return res.status(200).json({ ok: true, recurso: r && r[0] });
      }
      case 'labs_delete_recurso': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        await sb(`recursos_banco?id=eq.${payload.id}`, 'DELETE'); return res.status(200).json({ ok: true });
      }

      case 'labs_save_categoria': {
        const d = pick(payload, ['tipo', 'nombre', 'slug', 'orden']);
        if (!d.tipo || !d.nombre || !d.slug) return res.status(400).json({ error: 'Faltan tipo, nombre y slug' });
        if (payload.id) { await sb(`categorias?id=eq.${payload.id}`, 'PATCH', d); return res.status(200).json({ ok: true, id: payload.id }); }
        const r = await sb('categorias', 'POST', d); return res.status(200).json({ ok: true, categoria: r && r[0] });
      }
      case 'labs_delete_categoria': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        await sb(`categorias?id=eq.${payload.id}`, 'DELETE'); return res.status(200).json({ ok: true });
      }

      case 'labs_save_anuncio': {
        const d = pick(payload, ['tipo', 'titulo', 'cuerpo', 'categoria_id', 'fecha_estimada', 'etiqueta', 'link', 'mostrar_en_hub', 'activo']);
        if (!d.titulo) return res.status(400).json({ error: 'Falta título' });
        let id = payload.id;
        if (id) { await sb(`anuncios?id=eq.${id}`, 'PATCH', d); }
        else { const r = await sb('anuncios', 'POST', d); id = r && r[0] && r[0].id; }
        // Notificación interna a los alumnos con suscripción activa (sin mail).
        let notificados = 0;
        if (payload.notificar) {
          const subs = await sb('suscripciones?estado=eq.activa&select=email');
          const emails = [...new Set((subs || []).map((s) => s.email).filter(Boolean))];
          const titulo = `📣 ${d.titulo}`;
          const cuerpo = d.cuerpo || (d.fecha_estimada ? `Nuevo curso ${d.fecha_estimada}.` : 'Novedad en TRAMA. LABS.');
          for (let i = 0; i < emails.length; i += 100) {
            const chunk = emails.slice(i, i + 100).map((para_email) => ({ para_email, tipo: 'sistema', titulo, cuerpo, link: d.link || '/app.html' }));
            await sb('notificaciones', 'POST', chunk).catch(() => {});
          }
          notificados = emails.length;
        }
        return res.status(200).json({ ok: true, id, notificados });
      }
      case 'labs_delete_anuncio': {
        if (!payload.id) return res.status(400).json({ error: 'Falta id' });
        await sb(`anuncios?id=eq.${payload.id}`, 'DELETE'); return res.status(200).json({ ok: true });
      }

      case 'labs_presign': {
        const need = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_BASE'];
        if (need.some((k) => !process.env[k])) return res.status(503).json({ error: 'Almacenamiento no configurado' });
        const fam = payload.family === 'pdf' ? 'pdf' : 'image';
        const target = buildMediaTarget({ scope: fam === 'pdf' ? 'labs/recursos' : 'labs', family: fam, ownerId: 'admin', contentType: String(payload.content_type || ''), publicBase: process.env.R2_PUBLIC_BASE });
        if (!target) return res.status(400).json({ error: 'Tipo de archivo no permitido' });
        const putUrl = presignPutUrl({ accountId: process.env.R2_ACCOUNT_ID, accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY, bucket: process.env.R2_BUCKET, key: target.key, expiresIn: 900 });
        return res.status(200).json({ ok: true, putUrl, publicUrl: target.publicUrl });
      }

      default:
        return res.status(400).json({ error: `Acción desconocida: ${action}` });
    }
  } catch (err) {
    console.error('Admin API error:', err);
    return res.status(500).json({ error: err.message });
  }
}
