// lib/ejecutivo.js
// Módulo de campañas para el perfil "ejecutivo de cuentas".
//
// Toda la lógica vive acá, separada del acceso a datos:
//   - En el servidor (api/mi-perfil.js) se usa con un adaptador REST de Supabase (service_role).
//   - En el navegador (ejecutivo.html?demo=1) se usa con un adaptador en memoria, para
//     mostrar el módulo sin tocar la base.
// Las tablas ej_* tienen RLS sin políticas: solo el servidor las lee y escribe.
//
// Roles por campaña: 'ejecutivo' (dueño), 'equipo' (diseñador, editor…), 'marca', 'creador'.
// Etapas: 0 Brief · 1 Aprobación del brief · 2 Key visual · 3 Desarrollo de piezas ·
//         4 Pauta y publicación · 5 Cierre.

export const ETAPAS = ['Brief', 'Aprobación del brief', 'Key visual', 'Desarrollo de piezas', 'Pauta y publicación', 'Cierre'];

export const MODULOS = {
  brief:         { nombre: 'Brief', fijo: true, grupo: 'Base' },
  creatividades: { nombre: 'Key visual y piezas', fijo: true, grupo: 'Base' },
  investigacion: { nombre: 'Investigación e insights', grupo: 'Estrategia' },
  comunicacion:  { nombre: 'Comunicación', grupo: 'Estrategia' },
  canales:       { nombre: 'Comunicación por canal', grupo: 'Estrategia' },
  produccion:    { nombre: 'Producción (rodaje y fotos)', grupo: 'Creatividad y producción' },
  influencers:   { nombre: 'Influencers y creadores', grupo: 'Creatividad y producción' },
  pauta:         { nombre: 'Pauta digital', grupo: 'Medios' },
  medios:        { nombre: 'Medios tradicionales (TV, radio, vía pública)', grupo: 'Medios' },
  calendario:    { nombre: 'Calendario de publicación', grupo: 'Medios' },
  prensa:        { nombre: 'Prensa y PR', grupo: 'Activación' },
  eventos:       { nombre: 'Eventos y activaciones', grupo: 'Activación' },
  pdv:           { nombre: 'Paquete de punto de venta', grupo: 'Activación' },
  logistica:     { nombre: 'Envíos y canjes', grupo: 'Activación' },
  web:           { nombre: 'Web y landing', grupo: 'Canales propios' },
  crm:           { nombre: 'Email y CRM', grupo: 'Canales propios' },
  presupuesto:   { nombre: 'Presupuesto', grupo: 'Gestión' },
  legales:       { nombre: 'Legales y permisos', grupo: 'Gestión' },
  reporte:       { nombre: 'Reporte de resultados', grupo: 'Gestión' },
};

export const BASES = {
  ugc:       { nombre: 'UGC con creadores', modulos: ['comunicacion', 'presupuesto', 'pauta'], usa_kv: true },
  lanzamiento: { nombre: 'Lanzamiento', modulos: ['comunicacion', 'presupuesto', 'pauta', 'reporte'], usa_kv: true },
  always:    { nombre: 'Always ON', modulos: ['comunicacion', 'calendario', 'reporte'], usa_kv: true },
  canje:     { nombre: 'Canje', modulos: ['comunicacion', 'logistica'], usa_kv: false },
  c360:      { nombre: 'Campaña 360', modulos: [], usa_kv: true },
};

// Qué módulos ve cada rol (además de Resumen). Lo que tiene plata (presupuesto,
// pauta, medios, fees de influencers) lo ve solo el ejecutivo.
const SOLO_EJ = ['presupuesto', 'pauta', 'medios', 'influencers'];
const VE = {
  ejecutivo: Object.keys(MODULOS),
  equipo:    ['brief', 'creatividades', 'investigacion', 'comunicacion', 'canales', 'produccion', 'calendario', 'prensa', 'eventos', 'pdv', 'web', 'crm'],
  creador:   ['brief', 'creatividades', 'comunicacion', 'canales', 'produccion', 'calendario', 'eventos'],
  marca:     Object.keys(MODULOS).filter((m) => !SOLO_EJ.includes(m)),
};
// Módulos de ítems (filas) y qué campos aceptan.
const ITEM_CAMPOS = {
  investigacion: ['insight', 'fuente', 'estado'],
  canales:     ['canal', 'mensaje', 'formatos', 'piezas', 'fecha', 'estado'],
  produccion:  ['tarea', 'responsable', 'fecha', 'estado'],
  influencers: ['perfil', 'red', 'entregables', 'fee', 'estado'],
  presupuesto: ['partida', 'tipo', 'monto', 'estado'],
  pauta:       ['pieza', 'canal', 'desde', 'hasta', 'inversion', 'resultado'],
  medios:      ['medio', 'soporte', 'desde', 'hasta', 'inversion', 'estado'],
  calendario:  ['pieza', 'red', 'fecha', 'estado'],
  prensa:      ['accion', 'medio', 'fecha', 'estado', 'resultado'],
  eventos:     ['accion', 'lugar', 'fecha', 'responsable', 'estado'],
  pdv:         ['pieza', 'medida', 'cantidad', 'locales', 'entrega', 'estado'],
  logistica:   ['destinatario', 'producto', 'fecha', 'estado'],
  web:         ['entregable', 'link', 'fecha', 'estado'],
  crm:         ['envio', 'segmento', 'fecha', 'estado', 'resultado'],
  legales:     ['documento', 'responsable', 'vence', 'estado'],
};
const BRIEF_CAMPOS = ['objetivo', 'publico', 'mensaje', 'tono', 'fechas', 'entregables', 'referencias'];
const REPORTE_CAMPOS = ['alcance', 'interacciones', 'clics', 'ventas', 'nota'];
const ROLES_MIEMBRO = ['equipo', 'marca', 'creador'];

class ErrEj extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new ErrEj(status, msg); };

const txt = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));
const lower = (e) => String(e || '').trim().toLowerCase();
const fechaOk = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(String(f || '')) ? String(f) : null);
const urlOk = (u) => { const s = txt(u, 1000); return /^https:\/\/[^\s]+$/i.test(s) ? s : ''; };
const nombreDe = (email) => String(email || '').split('@')[0];
// Nombre para mostrar: el creativo y, si tiene, su adaptación.
const np = (p) => (p.specs && p.specs.adaptacion) ? `${p.titulo} · ${p.specs.adaptacion}` : p.titulo;
const archivosOk = (lista) => (Array.isArray(lista) ? lista : []).map((u) => urlOk(u)).filter(Boolean).slice(0, 20);

function limpiar(obj, campos, max = 2000) {
  const r = {};
  for (const k of campos) if (obj && obj[k] != null) r[k] = txt(obj[k], max);
  return r;
}

// ── Acceso ──────────────────────────────────────────────────────────────
async function ejecutivoDe(db, email) {
  const rows = await db.query('ejecutivos', { email: lower(email), activo: true });
  return rows[0] || null;
}

// Devuelve { camp, rol, miembro } o falla con 404 si el email no tiene acceso.
async function acceso(db, email, campId) {
  if (!campId) fail(400, 'Falta la campaña');
  const camps = await db.query('ej_campanias', { id: campId });
  const camp = camps[0];
  if (!camp) fail(404, 'Campaña no encontrada');
  const ej = await ejecutivoDe(db, email);
  if (ej && ej.id === camp.ejecutivo_id) return { camp, rol: 'ejecutivo', ej };
  const m = await db.query('ej_miembros', { campania_id: campId, email: lower(email) });
  if (!m[0]) fail(404, 'Campaña no encontrada');
  return { camp, rol: m[0].rol, miembro: m[0] };
}
const soloEj = (a) => { if (a.rol !== 'ejecutivo') fail(403, 'Solo el ejecutivo de la campaña puede hacer esto'); };
const veModulo = (rol, camp, mod) => (camp.modulos || []).includes(mod) && VE[rol].includes(mod);

async function evento(db, camp, autor, texto) {
  await db.insert('ej_mensajes', {
    campania_id: camp.id, autor_email: autor.email, autor_nombre: autor.nombre,
    autor_rol: autor.rol, tipo: 'evento', texto: txt(texto, 500),
  });
}
async function tocar(db, camp, patch = {}) {
  return db.update('ej_campanias', camp.id, Object.assign({}, patch, { updated_at: new Date().toISOString() }));
}

async function quien(db, email, a) {
  let nombre = nombreDe(email);
  if (a.rol === 'ejecutivo') nombre = (a.ej && a.ej.nombre) || nombre;
  else if (a.miembro && a.miembro.nombre) nombre = a.miembro.nombre;
  return { email: lower(email), nombre, rol: a.rol };
}

// ── Invitaciones ────────────────────────────────────────────────────────
async function sumarMiembro(db, svc, camp, ejNombre, m) {
  const email = lower(m.email);
  if (!emailOk(email)) fail(400, 'Mail no válido: ' + (m.email || ''));
  const rol = ROLES_MIEMBRO.includes(m.rol) ? m.rol : 'equipo';
  const ya = await db.query('ej_miembros', { campania_id: camp.id, email });
  if (ya[0]) return ya[0];
  const row = await db.insert('ej_miembros', {
    campania_id: camp.id, email, rol,
    nombre: txt(m.nombre, 120) || nombreDe(email),
    puesto: txt(m.puesto, 60) || (rol === 'equipo' ? 'Equipo' : rol === 'marca' ? 'Marca' : 'Creador'),
  });
  // Cuenta de acceso + aviso por mail (si el servidor lo tiene configurado).
  try { if (svc && svc.invitar) await svc.invitar({ email, rol, campania: camp.nombre, ejecutivo: ejNombre }); }
  catch (e) { /* la invitación no frena el alta del miembro */ }
  return row;
}

// ── Lectura ─────────────────────────────────────────────────────────────
function etapaEfectiva(camp) {
  let e = Number(camp.etapa) || 0;
  if (!camp.usa_kv && e === 2) e = 3;
  return e;
}

async function resumenCampania(db, camp, rol) {
  const piezas = await db.query('ej_piezas', { campania_id: camp.id });
  const kv = piezas.find((p) => p.es_kv) || null;
  const rest = piezas.filter((p) => !p.es_kv);
  return {
    id: camp.id, nombre: camp.nombre, tipo: camp.tipo, etapa: etapaEfectiva(camp), estado: camp.estado,
    cliente_nombre: camp.cliente_nombre || '', mi_rol: rol, fecha_inicio: camp.fecha_inicio, fecha_fin: camp.fecha_fin,
    piezas_total: rest.length, piezas_ok: rest.filter((p) => p.estado === 'aprobada').length,
    kv_estado: kv ? kv.estado : null, updated_at: camp.updated_at,
  };
}

async function opInit(db, email) {
  const ej = await ejecutivoDe(db, email);
  const out = { email: lower(email), ejecutivo: ej ? { id: ej.id, nombre: ej.nombre || nombreDe(email), agencia: ej.agencia || '' } : null, campanias: [], clientes: [] };
  const lista = [];
  if (ej) {
    const propias = await db.query('ej_campanias', { ejecutivo_id: ej.id }, { order: 'updated_at.desc' });
    for (const c of propias) lista.push([c, 'ejecutivo']);
    out.clientes = (await db.query('ej_clientes', { ejecutivo_id: ej.id }, { order: 'nombre.asc' })).map((c) => ({ id: c.id, nombre: c.nombre, email: c.email || '' }));
  }
  const ms = await db.query('ej_miembros', { email: lower(email) });
  if (ms.length) {
    const ids = [...new Set(ms.map((m) => m.campania_id))];
    const otras = await db.query('ej_campanias', { id: { in: ids } }, { order: 'updated_at.desc' });
    for (const c of otras) if (!lista.find(([x]) => x.id === c.id)) lista.push([c, (ms.find((m) => m.campania_id === c.id) || {}).rol]);
  }
  const clientes = ej ? out.clientes : [];
  for (const [c, rol] of lista) {
    if (!c.cliente_nombre && c.cliente_id) {
      const cl = clientes.find((x) => x.id === c.cliente_id) || (await db.query('ej_clientes', { id: c.cliente_id }))[0];
      c.cliente_nombre = cl ? cl.nombre : '';
    }
    out.campanias.push(await resumenCampania(db, c, rol));
  }
  return out;
}

async function opCampania(db, email, d) {
  const a = await acceso(db, email, d.id);
  const { camp, rol } = a;
  const cl = camp.cliente_id ? (await db.query('ej_clientes', { id: camp.cliente_id }))[0] : null;
  const miembros = await db.query('ej_miembros', { campania_id: camp.id }, { order: 'created_at.asc' });
  const ejRow = (await db.query('ejecutivos', { id: camp.ejecutivo_id }))[0] || {};
  let piezas = await db.query('ej_piezas', { campania_id: camp.id }, { order: 'created_at.asc' });
  // La marca ve el KV y las piezas recién cuando ya pasaron por el ejecutivo.
  if (rol === 'marca') piezas = piezas.filter((p) => ['revision_marca', 'aprobada'].includes(p.estado) || (p.estado === 'cambios' && p.cambios_de === 'marca'));
  const pIds = piezas.map((p) => p.id);
  const versiones = pIds.length ? await db.query('ej_versiones', { pieza_id: { in: pIds } }, { order: 'version.desc' }) : [];
  const mensajes = await db.query('ej_mensajes', { campania_id: camp.id }, { order: 'created_at.desc', limit: 200 });
  const items = {};
  for (const mod of Object.keys(ITEM_CAMPOS)) if (veModulo(rol, camp, mod)) items[mod] = [];
  if (Object.keys(items).length) {
    const rows = await db.query('ej_items', { campania_id: camp.id }, { order: 'created_at.asc' });
    for (const r of rows) if (items[r.modulo]) items[r.modulo].push({ id: r.id, ...(r.data || {}) });
  }
  const modulos = ['resumen', ...(camp.modulos || []).filter((m) => VE[rol].includes(m))];
  return {
    mi_rol: rol,
    campania: {
      id: camp.id, nombre: camp.nombre, tipo: camp.tipo, etapa: etapaEfectiva(camp), estado: camp.estado,
      usa_kv: !!camp.usa_kv, marca_aprueba: !!camp.marca_aprueba, fecha_inicio: camp.fecha_inicio, fecha_fin: camp.fecha_fin,
      modulos_activos: camp.modulos || [], modulos, cliente: cl ? { id: cl.id, nombre: cl.nombre } : null,
      brief: camp.brief || {}, brief_version: camp.brief_version || 1, brief_estado: camp.brief_estado || 'borrador', brief_nota: camp.brief_nota || '',
      reporte: veModulo(rol, camp, 'reporte') ? (camp.reporte || {}) : null,
      ejecutivo: { nombre: ejRow.nombre || nombreDe(ejRow.email), email: rol === 'ejecutivo' ? ejRow.email : undefined },
    },
    miembros: miembros.map((m) => ({ id: m.id, nombre: m.nombre, rol: m.rol, puesto: m.puesto, email: rol === 'ejecutivo' ? m.email : undefined })),
    piezas: piezas.map((p) => ({
      id: p.id, es_kv: !!p.es_kv, titulo: p.titulo, formato: p.formato, origen: p.origen, estado: p.estado,
      version: p.version, url: p.url, nota: p.nota || '', autor_nombre: p.autor_nombre, autor_rol: p.autor_rol,
      autor_email: rol === 'ejecutivo' ? (p.autor_email || '') : undefined,
      necesidad: p.necesidad || '', specs: p.specs || {}, grupo: (p.specs && p.specs.grupo) || '',
      creativo: (p.specs && p.specs.creativo) || p.id, adaptacion: (p.specs && p.specs.adaptacion) || '',
      archivos: Array.isArray(p.archivos) && p.archivos.length ? p.archivos : (p.url ? [p.url] : []), fecha_entrega: p.fecha_entrega || null, original_url: p.original_url || '',
      mia: lower(p.autor_email) === lower(email), updated_at: p.updated_at,
      versiones: versiones.filter((v) => v.pieza_id === p.id).map((v) => ({ version: v.version, url: v.url, archivos: Array.isArray(v.archivos) && v.archivos.length ? v.archivos : (v.url ? [v.url] : []), original_url: v.original_url || '', comentario: v.comentario || '', created_at: v.created_at })),
    })),
    mensajes: mensajes.map((m) => ({ id: m.id, autor_nombre: m.autor_nombre, autor_rol: m.autor_rol, tipo: m.tipo, texto: m.texto, created_at: m.created_at })),
    items,
  };
}

// ── Escritura ───────────────────────────────────────────────────────────
async function opCrear(db, svc, email, d) {
  const ej = await ejecutivoDe(db, email);
  if (!ej) fail(403, 'Tu cuenta todavía no tiene el panel de ejecutivo activado');
  const nombre = txt(d.nombre, 120);
  if (!nombre) fail(400, 'Poné un nombre a la campaña');
  const base = BASES[d.tipo] ? d.tipo : 'ugc';
  let clienteId = null;
  if (d.cliente_id) {
    const cl = (await db.query('ej_clientes', { id: d.cliente_id, ejecutivo_id: ej.id }))[0];
    if (!cl) fail(400, 'Marca cliente no encontrada');
    clienteId = cl.id;
  } else if (d.cliente_nuevo && txt(d.cliente_nuevo.nombre)) {
    const em = lower(d.cliente_nuevo.email);
    const cl = await db.insert('ej_clientes', { ejecutivo_id: ej.id, nombre: txt(d.cliente_nuevo.nombre, 120), email: emailOk(em) ? em : null });
    clienteId = cl.id;
  } else fail(400, 'Elegí o cargá la marca cliente');
  const pedidos = Array.isArray(d.modulos) ? d.modulos.filter((m) => MODULOS[m]) : BASES[base].modulos;
  const modulos = ['brief', 'creatividades', ...pedidos.filter((m) => !MODULOS[m].fijo)];
  const camp = await db.insert('ej_campanias', {
    ejecutivo_id: ej.id, cliente_id: clienteId, nombre, tipo: base, etapa: 0, estado: 'activa',
    modulos: [...new Set(modulos)], usa_kv: d.usa_kv == null ? BASES[base].usa_kv : !!d.usa_kv,
    marca_aprueba: !!d.marca_aprueba, fecha_inicio: fechaOk(d.fecha_inicio), fecha_fin: fechaOk(d.fecha_fin),
    brief: {}, brief_version: 1, brief_estado: 'borrador', reporte: {},
  });
  const ejNombre = ej.nombre || nombreDe(email);
  const autor = { email: lower(email), nombre: ejNombre, rol: 'ejecutivo' };
  await evento(db, camp, autor, `Creó la campaña “${nombre}”`);
  if (d.marca_aprueba) {
    const cl = (await db.query('ej_clientes', { id: clienteId }))[0];
    if (cl && cl.email) await sumarMiembro(db, svc, camp, ejNombre, { email: cl.email, nombre: cl.nombre, rol: 'marca', puesto: 'Marca' });
  }
  for (const m of (Array.isArray(d.equipo) ? d.equipo.slice(0, 20) : [])) {
    if (m && emailOk(lower(m.email))) await sumarMiembro(db, svc, camp, ejNombre, m);
  }
  return { ok: true, id: camp.id };
}

async function opGuardarBrief(db, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const brief = limpiar(d.brief || {}, BRIEF_CAMPOS);
  const patch = { brief };
  // Editar un brief aprobado o con cambios abre una versión nueva en borrador.
  if (['aprobado', 'cambios', 'enviado'].includes(a.camp.brief_estado)) {
    patch.brief_version = (a.camp.brief_version || 1) + 1;
    patch.brief_estado = 'borrador';
    if (a.camp.etapa > 0 && a.camp.brief_estado !== 'aprobado') patch.etapa = 0;
  }
  await tocar(db, a.camp, patch);
  if (patch.brief_version) await evento(db, a.camp, await quien(db, email, a), `Editó el brief (versión ${patch.brief_version})`);
  return { ok: true };
}


// ── Avisos por mail ──
// Cada acción que deja algo esperando a otra persona le manda un mail corto con
// el link a la campaña. Nunca frena la acción si el mail falla, y no le avisa
// a quien hizo la acción.
async function avisar(svc, camp, quien, lista) {
  if (!svc || typeof svc.avisar !== 'function') return;
  const vistos = new Set();
  const envios = [];
  for (const x of lista) {
    const to = lower(x.to || '');
    if (!emailOk(to) || to === lower(quien || '')) continue;
    const k = to + '|' + x.asunto;
    if (vistos.has(k)) continue;
    vistos.add(k);
    envios.push(Promise.resolve(svc.avisar({ to, asunto: x.asunto, texto: x.texto, campania: camp.nombre, campania_id: camp.id })).catch(() => {}));
  }
  try { await Promise.all(envios); } catch (_) { /* los avisos nunca frenan la acción */ }
}
async function mailEjecutivo(db, camp) {
  const e = (await db.query('ejecutivos', { id: camp.ejecutivo_id }))[0];
  return e ? e.email : '';
}
async function mailsRol(db, camp, roles) {
  return (await db.query('ej_miembros', { campania_id: camp.id })).filter((m) => roles.includes(m.rol)).map((m) => m.email);
}

async function opEnviarBrief(db, email, d, svc) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const b = a.camp.brief || {};
  if (!txt(b.objetivo) || !txt(b.entregables)) fail(400, 'Completá al menos el objetivo y los entregables');
  const yo = await quien(db, email, a);
  const marca = (await db.query('ej_miembros', { campania_id: a.camp.id, rol: 'marca' }))[0];
  if (a.camp.marca_aprueba && marca) {
    await tocar(db, a.camp, { brief_estado: 'enviado', brief_nota: '', etapa: Math.max(1, Number(a.camp.etapa) || 0) });
    await evento(db, a.camp, yo, `Mandó el brief v${a.camp.brief_version || 1} a la marca para aprobar`);
    await avisar(svc, a.camp, email, [{ to: marca.email, asunto: `Tenés el brief de “${a.camp.nombre}” para aprobar`, texto: `${yo.nombre} te mandó el brief para que lo apruebes o pidas cambios.` }]);
    return { ok: true, enviado: true };
  }
  // Sin marca que apruebe: el ejecutivo lo da por aprobado.
  await tocar(db, a.camp, { brief_estado: 'aprobado', brief_nota: '', etapa: Math.max(a.camp.usa_kv ? 2 : 3, Number(a.camp.etapa) || 0) });
  await evento(db, a.camp, yo, `Aprobó el brief v${a.camp.brief_version || 1}`);
  await avisarBriefOk(db, svc, a.camp, email);
  return { ok: true, aprobado: true };
}

async function avisarBriefOk(db, svc, camp, quien) {
  const equipo = await mailsRol(db, camp, camp.usa_kv ? ['equipo'] : ['equipo', 'creador']);
  await avisar(svc, camp, quien, equipo.map((to) => ({ to, asunto: `El brief de “${camp.nombre}” está aprobado`,
    texto: camp.usa_kv ? 'Ya se puede arrancar con el key visual.' : 'Ya se pueden arrancar las piezas.' })));
}
async function opDecidirBrief(db, email, d, svc) {
  const a = await acceso(db, email, d.id);
  if (a.rol !== 'marca') fail(403, 'Solo la marca aprueba el brief');
  if (a.camp.brief_estado !== 'enviado') fail(409, 'El brief no está esperando aprobación');
  const yo = await quien(db, email, a);
  if (d.aprobar) {
    await tocar(db, a.camp, { brief_estado: 'aprobado', brief_nota: '', etapa: Math.max(a.camp.usa_kv ? 2 : 3, Number(a.camp.etapa) || 0) });
    await evento(db, a.camp, yo, `Aprobó el brief v${a.camp.brief_version || 1}`);
    await avisar(svc, a.camp, email, [{ to: await mailEjecutivo(db, a.camp), asunto: `La marca aprobó el brief de “${a.camp.nombre}”`, texto: 'Ya podés seguir con la campaña.' }]);
    await avisarBriefOk(db, svc, a.camp, email);
  } else {
    const nota = txt(d.nota, 1000);
    if (!nota) fail(400, 'Contá qué cambios necesitás');
    await tocar(db, a.camp, { brief_estado: 'cambios', brief_nota: nota, etapa: 0 });
    await evento(db, a.camp, yo, `Pidió cambios en el brief: ${nota}`);
    await avisar(svc, a.camp, email, [{ to: await mailEjecutivo(db, a.camp), asunto: `La marca pidió cambios en el brief de “${a.camp.nombre}”`, texto: nota }]);
  }
  return { ok: true };
}

async function opEtapa(db, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  let e = Math.max(0, Math.min(5, Number(d.etapa)));
  if (Number.isNaN(e)) fail(400, 'Etapa no válida');
  if (!a.camp.usa_kv && e === 2) e = Number(a.camp.etapa) > 2 ? 1 : 3;
  const patch = { etapa: e, estado: e === 5 ? 'cerrada' : 'activa' };
  await tocar(db, a.camp, patch);
  await evento(db, a.camp, await quien(db, email, a), e === 5 ? 'Cerró la campaña' : `Pasó la campaña a “${ETAPAS[e]}”`);
  return { ok: true };
}

async function opModulos(db, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const pedidos = Array.isArray(d.modulos) ? d.modulos.filter((m) => MODULOS[m]) : [];
  const modulos = [...new Set(['brief', 'creatividades', ...pedidos])];
  const patch = { modulos };
  if (d.usa_kv != null) patch.usa_kv = !!d.usa_kv;
  if (d.marca_aprueba != null) patch.marca_aprueba = !!d.marca_aprueba;
  await tocar(db, a.camp, patch);
  return { ok: true };
}

async function opInvitar(db, svc, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const yo = await quien(db, email, a);
  const m = await sumarMiembro(db, svc, a.camp, yo.nombre, { email: d.email, nombre: d.nombre, rol: d.rol, puesto: d.puesto });
  await evento(db, a.camp, yo, `Sumó a ${m.nombre} (${m.puesto})`);
  return { ok: true, id: m.id };
}

async function opQuitar(db, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const m = (await db.query('ej_miembros', { id: d.miembro_id, campania_id: a.camp.id }))[0];
  if (!m) fail(404, 'No está en la campaña');
  await db.remove('ej_miembros', m.id);
  await evento(db, a.camp, await quien(db, email, a), `Sacó a ${m.nombre} de la campaña`);
  return { ok: true };
}

async function opSubirPieza(db, email, d, svc) {
  const a = await acceso(db, email, d.id);
  if (a.rol === 'marca') fail(403, 'La marca no sube piezas');
  const original = urlOk(d.original) || '';
  const archivos = archivosOk(d.archivos);
  const url = urlOk(d.url) || archivos[0] || original;
  const arch = archivos.length ? archivos : (url ? [url] : []);
  if (!url) fail(400, 'Subí un archivo o pegá un link https');
  const yo = await quien(db, email, a);
  const comentario = txt(d.comentario, 1000);
  const piezas = await db.query('ej_piezas', { campania_id: a.camp.id });

  if (d.pieza_id) { // primera entrega de una pieza del listado, o nueva versión
    const p = piezas.find((x) => x.id === d.pieza_id);
    if (!p) fail(404, 'Pieza no encontrada');
    if (p.estado === 'por_subir') {
      if (a.rol !== 'ejecutivo' && lower(p.autor_email) !== lower(email)) fail(403, 'Esta pieza está asignada a otra persona');
      if (a.camp.usa_kv && !p.es_kv) {
        const kv = piezas.find((x) => x.es_kv);
        if (!kv || kv.estado !== 'aprobada') fail(409, 'Las piezas se habilitan cuando el key visual está aprobado');
      }
      await db.update('ej_piezas', p.id, { url, archivos: arch, original_url: original, version: 1, estado: 'pendiente', nota: '', cambios_de: null, updated_at: new Date().toISOString() });
      await db.insert('ej_versiones', { pieza_id: p.id, version: 1, url, archivos: arch, original_url: original, comentario, subida_por: yo.email });
      if ((Number(a.camp.etapa) || 0) < 3) await tocar(db, a.camp, { etapa: 3 }); else await tocar(db, a.camp);
      await evento(db, a.camp, yo, `Subió “${np(p)}”`);
      await avisar(svc, a.camp, email, [{ to: await mailEjecutivo(db, a.camp), asunto: `${yo.nombre} subió “${np(p)}” para revisar`, texto: `Es una pieza de “${a.camp.nombre}”. Podés aprobarla o pedir cambios.` }]);
      return { ok: true, id: p.id };
    }
    if (a.rol !== 'ejecutivo' && lower(p.autor_email) !== lower(email)) fail(403, 'Solo quien subió la pieza o el ejecutivo suben otra versión');
    if (p.estado === 'aprobada' && a.rol !== 'ejecutivo') fail(409, 'La pieza ya está aprobada');
    const version = (Number(p.version) || 1) + 1;
    await db.update('ej_piezas', p.id, { url, archivos: arch, original_url: original || p.original_url || '', version, estado: 'pendiente', nota: '', cambios_de: null, updated_at: new Date().toISOString() });
    await db.insert('ej_versiones', { pieza_id: p.id, version, url, archivos: arch, original_url: original, comentario, subida_por: yo.email });
    await tocar(db, a.camp);
    await evento(db, a.camp, yo, `Subió la v${version} de “${np(p)}”`);
    await avisar(svc, a.camp, email, [{ to: await mailEjecutivo(db, a.camp), asunto: `${yo.nombre} subió la v${version} de “${np(p)}”`, texto: comentario || 'Está lista para que la revises.' }]);
    return { ok: true, id: p.id };
  }

  const esKv = !!d.es_kv;
  const titulo = txt(d.titulo, 140);
  if (!titulo) fail(400, 'Poné un título a la pieza');
  if (esKv) {
    if (!a.camp.usa_kv) fail(409, 'Esta campaña no usa key visual');
    if (a.rol === 'creador') fail(403, 'El key visual lo sube el ejecutivo o su equipo');
    if (piezas.find((p) => p.es_kv)) fail(409, 'Ya hay un key visual: subí una versión nueva sobre él');
  } else if (a.camp.usa_kv) {
    const kv = piezas.find((p) => p.es_kv);
    if (!kv || kv.estado !== 'aprobada') fail(409, 'Las piezas se habilitan cuando el key visual está aprobado');
  }
  const origen = esKv ? 'Key visual'
    : a.rol === 'creador' ? (a.camp.usa_kv ? 'UGC sobre el brief y el KV' : 'UGC sobre el brief')
    : (a.camp.usa_kv ? 'Adaptación del KV' : 'Pieza del equipo');
  const p = await db.insert('ej_piezas', {
    campania_id: a.camp.id, es_kv: esKv, titulo, formato: txt(d.formato, 40) || '—', origen,
    autor_email: yo.email, autor_nombre: yo.nombre, autor_rol: a.rol,
    estado: 'pendiente', version: 1, url, archivos: arch, original_url: original, nota: '', specs: txt(d.grupo, 80) ? { grupo: txt(d.grupo, 80) } : {},
  });
  await db.insert('ej_versiones', { pieza_id: p.id, version: 1, url, archivos: arch, original_url: original, comentario, subida_por: yo.email });
  // Subir el KV mueve la campaña a "Key visual"; la primera pieza, a "Desarrollo de piezas".
  const e = Number(a.camp.etapa) || 0;
  if (esKv && e < 2) await tocar(db, a.camp, { etapa: 2 });
  else if (!esKv && e < 3) await tocar(db, a.camp, { etapa: 3 });
  else await tocar(db, a.camp);
  await evento(db, a.camp, yo, esKv ? `Subió el key visual “${titulo}”` : `Subió “${titulo}”`);
  await avisar(svc, a.camp, email, [{ to: await mailEjecutivo(db, a.camp), asunto: esKv ? `${yo.nombre} subió el key visual de “${a.camp.nombre}”` : `${yo.nombre} subió “${titulo}” para revisar`, texto: 'Está lista para que la revises.' }]);
  return { ok: true, id: p.id };
}


// Listado de piezas: el ejecutivo arma qué piezas hacen falta, con su necesidad,
// specs y a quién se asignan. Cada asignado sube su original por separado.
const SPEC_CAMPOS = ['medida', 'duracion', 'canal', 'peso', 'notas'];
async function opPlanificar(db, email, d, svc) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const piezas = await db.query('ej_piezas', { campania_id: a.camp.id });
  const yo = await quien(db, email, a);
  if (Array.isArray(d.adaptaciones)) return planificarCreativo(db, email, d, svc, a, piezas, yo);
  if (d.borrar) {
    const p = piezas.find((x) => x.id === d.pieza_id);
    if (!p) fail(404, 'Pieza no encontrada');
    if (p.estado !== 'por_subir') fail(409, 'Solo se borran piezas que todavía no se subieron');
    await db.remove('ej_piezas', p.id);
    await tocar(db, a.camp);
    await evento(db, a.camp, yo, `Sacó “${p.titulo}” del listado de piezas`);
    return { ok: true };
  }
  const titulo = txt(d.titulo, 140);
  if (!titulo) fail(400, 'Poné el nombre de la pieza');
  // Asignado: alguien del equipo o un creador de la campaña; vacío = el ejecutivo.
  let asig = { email: lower(email), nombre: yo.nombre, rol: 'ejecutivo' };
  const pedido = lower(d.asignado || '');
  if (pedido && pedido !== lower(email)) {
    const m = (await db.query('ej_miembros', { campania_id: a.camp.id })).find((x) => lower(x.email) === pedido);
    if (!m || m.rol === 'marca') fail(400, 'Asigná la pieza a alguien del equipo o a un creador de la campaña');
    asig = { email: lower(m.email), nombre: m.nombre || nombreDe(m.email), rol: m.rol };
  }
  const specs = limpiar(d.specs || {}, SPEC_CAMPOS, 300);
  const grupo = txt(d.grupo, 80); if (grupo) specs.grupo = grupo;
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha_entrega || '')) ? d.fecha_entrega : null;
  const campos = {
    titulo, formato: txt(d.formato, 40) || '—', necesidad: txt(d.necesidad, 500), specs, fecha_entrega: fecha,
    autor_email: asig.email, autor_nombre: asig.nombre, autor_rol: asig.rol,
    origen: asig.rol === 'creador' ? (a.camp.usa_kv ? 'UGC sobre el brief y el KV' : 'UGC sobre el brief') : (a.camp.usa_kv ? 'Adaptación del KV' : 'Pieza del equipo'),
  };
  if (d.pieza_id) {
    const p = piezas.find((x) => x.id === d.pieza_id);
    if (!p) fail(404, 'Pieza no encontrada');
    if (p.es_kv) { delete campos.origen; }
    await db.update('ej_piezas', p.id, { ...campos, updated_at: new Date().toISOString() });
    await tocar(db, a.camp);
    if (lower(p.autor_email) !== asig.email) await avisarAsignada(db, svc, a.camp, email, asig.email, titulo, campos);
    return { ok: true, id: p.id };
  }
  const p = await db.insert('ej_piezas', { campania_id: a.camp.id, es_kv: false, estado: 'por_subir', version: 0, url: null, nota: '', ...campos });
  await tocar(db, a.camp);
  await evento(db, a.camp, yo, `Sumó “${titulo}” al listado de piezas, para ${asig.nombre}`);
  await avisarAsignada(db, svc, a.camp, email, asig.email, titulo, campos);
  return { ok: true, id: p.id };
}
// Un creativo (una idea) con sus adaptaciones: cada adaptación es una fila con su
// entrega y su aprobación, y todas comparten specs.creativo.
const ADA_CAMPOS = ['medida', 'duracion', 'canal', 'peso'];
const delCreativo = (piezas, cid) => piezas.filter((p) => !p.es_kv && ((p.specs && p.specs.creativo) || p.id) === cid);
const nuevoId = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : 'cr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
async function planificarCreativo(db, email, d, svc, a, piezas, yo) {
  const cid = txt(d.creativo_id, 80);
  const actuales = cid ? delCreativo(piezas, cid) : [];
  if (cid && !actuales.length) fail(404, 'Creativo no encontrado');
  if (d.borrar) {
    if (actuales.some((p) => p.estado !== 'por_subir')) fail(409, 'Solo se saca un creativo si ninguna adaptación se subió todavía');
    for (const p of actuales) await db.remove('ej_piezas', p.id);
    await tocar(db, a.camp);
    await evento(db, a.camp, yo, `Sacó “${actuales[0].titulo}” del listado de piezas`);
    return { ok: true };
  }
  const titulo = txt(d.titulo, 140);
  if (!titulo) fail(400, 'Poné el nombre de la pieza');
  const adas = d.adaptaciones.slice(0, 12).map((x) => ({
    pieza_id: txt(x.pieza_id, 80), nombre: txt(x.nombre, 60), formato: txt(x.formato, 40) || '—',
    specs: limpiar(x, ADA_CAMPOS, 300),
  }));
  if (!adas.length) fail(400, 'Sumá al menos una adaptación');
  let asig = { email: lower(email), nombre: yo.nombre, rol: 'ejecutivo' };
  const pedido = lower(d.asignado || '');
  if (pedido && pedido !== lower(email)) {
    const m = (await db.query('ej_miembros', { campania_id: a.camp.id })).find((x) => lower(x.email) === pedido);
    if (!m || m.rol === 'marca') fail(400, 'Asigná la pieza a alguien del equipo o a un creador de la campaña');
    asig = { email: lower(m.email), nombre: m.nombre || nombreDe(m.email), rol: m.rol };
  }
  const creativo = cid || nuevoId();
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha_entrega || '')) ? d.fecha_entrega : null;
  const comunes = { titulo, necesidad: txt(d.necesidad, 500), fecha_entrega: fecha, autor_email: asig.email, autor_nombre: asig.nombre, autor_rol: asig.rol,
    origen: asig.rol === 'creador' ? (a.camp.usa_kv ? 'UGC sobre el brief y el KV' : 'UGC sobre el brief') : (a.camp.usa_kv ? 'Adaptación del KV' : 'Pieza del equipo') };
  const base = { creativo };
  const grupo = txt(d.grupo, 80); if (grupo) base.grupo = grupo;
  const notas = txt(d.notas, 300); if (notas) base.notas = notas;
  const antes = actuales.length ? lower(actuales[0].autor_email) : '';
  const quedan = new Set();
  for (const x of adas) {
    const specs = { ...base, ...x.specs }; if (x.nombre) specs.adaptacion = x.nombre;
    const fila = { ...comunes, formato: x.formato, specs };
    const p = x.pieza_id && actuales.find((y) => y.id === x.pieza_id);
    if (p) { await db.update('ej_piezas', p.id, { ...fila, updated_at: new Date().toISOString() }); quedan.add(p.id); }
    else await db.insert('ej_piezas', { campania_id: a.camp.id, es_kv: false, estado: 'por_subir', version: 0, url: null, nota: '', ...fila });
  }
  // Las adaptaciones que se sacaron: se borran si todavía no se subieron.
  let guardadas = 0;
  for (const p of actuales) {
    if (quedan.has(p.id)) continue;
    if (p.estado === 'por_subir') await db.remove('ej_piezas', p.id); else guardadas++;
  }
  await tocar(db, a.camp);
  if (!cid) await evento(db, a.camp, yo, `Sumó “${titulo}” al listado de piezas (${adas.length} adaptacion${adas.length > 1 ? 'es' : ''}), para ${asig.nombre}`);
  if (!cid || antes !== asig.email) {
    const det = adas.map((x) => x.nombre || x.formato).filter(Boolean).join(', ');
    await avisarAsignada(db, svc, a.camp, email, asig.email, titulo, { ...comunes, formato: '—', specs: {}, necesidad: [comunes.necesidad, det ? `Adaptaciones: ${det}` : ''].filter(Boolean).join('. ') });
  }
  return { ok: true, creativo, guardadas };
}
async function avisarAsignada(db, svc, camp, quien, to, titulo, campos) {
  const sp = campos.specs || {};
  const det = [campos.formato && campos.formato !== '—' ? campos.formato : '', sp.medida, sp.duracion, sp.canal, campos.fecha_entrega ? 'entrega ' + campos.fecha_entrega.split('-').reverse().join('/') : ''].filter(Boolean).join(' · ');
  const kv = camp.usa_kv ? (await db.query('ej_piezas', { campania_id: camp.id })).find((p) => p.es_kv) : null;
  const espera = camp.usa_kv && !(kv && kv.estado === 'aprobada') ? ' La vas a poder subir cuando el key visual esté aprobado.' : '';
  await avisar(svc, camp, quien, [{ to, asunto: `Te asignaron “${titulo}” en “${camp.nombre}”`, texto: [campos.necesidad, det].filter(Boolean).join('. ') + '.' + espera }]);
}

async function opDecidirPieza(db, email, d, silencio = false, svc = null) {
  const a = await acceso(db, email, d.id);
  const p = (await db.query('ej_piezas', { id: d.pieza_id, campania_id: a.camp.id }))[0];
  if (!p) fail(404, 'Pieza no encontrada');
  const yo = await quien(db, email, a);
  const nota = txt(d.nota, 1000);
  if (!d.aprobar && !nota) fail(400, 'Contá qué cambios hacen falta');
  let estado;
  if (a.rol === 'ejecutivo') {
    if (!['pendiente', 'revision_marca'].includes(p.estado)) fail(409, 'La pieza no está esperando revisión');
    const marca = (await db.query('ej_miembros', { campania_id: a.camp.id, rol: 'marca' }))[0];
    estado = d.aprobar ? ((a.camp.marca_aprueba && marca && p.estado === 'pendiente') ? 'revision_marca' : 'aprobada') : 'cambios';
  } else if (a.rol === 'marca') {
    if (p.estado !== 'revision_marca') fail(409, 'La pieza no está esperando tu aprobación');
    estado = d.aprobar ? 'aprobada' : 'cambios';
  } else fail(403, 'Solo el ejecutivo y la marca aprueban piezas');
  await db.update('ej_piezas', p.id, { estado, nota: estado === 'cambios' ? nota : '', cambios_de: estado === 'cambios' ? a.rol : null, updated_at: new Date().toISOString() });
  await tocar(db, a.camp);
  const que = estado === 'aprobada' ? `Aprobó “${np(p)}”`
    : estado === 'revision_marca' ? `Aprobó “${np(p)}” y la pasó a la marca`
    : `Pidió cambios en “${np(p)}”: ${nota}`;
  if (!silencio) {
    await evento(db, a.camp, yo, que);
    await avisar(svc, a.camp, email, await avisosDecision(db, a, yo, [{ ...p, estado }], estado, nota));
  }
  return { ok: true, estado, pieza: { ...p, estado } };
}
// Arma los avisos de una decisión sobre una o varias piezas (mismo resultado).
async function avisosDecision(db, a, yo, piezas, estado, nota, grupo) {
  const camp = a.camp, out = [];
  const nombre = grupo ? `“${grupo}”` : `“${np(piezas[0])}”`;
  if (estado === 'revision_marca') {
    for (const to of await mailsRol(db, camp, ['marca'])) out.push({ to, asunto: `Tenés ${piezas.length > 1 ? piezas.length + ' piezas' : 'una pieza'} de “${camp.nombre}” para aprobar`, texto: `${yo.nombre} aprobó ${nombre} y te ${piezas.length > 1 ? 'las' : 'la'} pasó para que des el ok o pidas cambios.` });
  }
  const autores = [...new Set(piezas.map((p) => lower(p.autor_email)).filter(Boolean))];
  for (const to of autores) {
    const mias = piezas.filter((p) => lower(p.autor_email) === to);
    const que = mias.length > 1 ? `${mias.length} piezas` : `“${np(mias[0])}”`;
    if (estado === 'cambios') out.push({ to, asunto: `Piden cambios en ${que} de “${camp.nombre}”`, texto: nota });
    if (estado === 'aprobada') out.push({ to, asunto: `Aprobaron ${que} de “${camp.nombre}”`, texto: mias.some((p) => p.es_kv) ? 'Con el key visual aprobado ya se pueden subir las piezas.' : 'No hace falta que hagas nada más con ' + (mias.length > 1 ? 'ellas' : 'ella') + '.' });
  }
  if (a.rol === 'marca') out.push({ to: await mailEjecutivo(db, camp), asunto: estado === 'aprobada' ? `La marca aprobó ${nombre}` : `La marca pidió cambios en ${nombre}`, texto: estado === 'aprobada' ? `Es de “${camp.nombre}”.` : nota });
  // KV aprobado: el equipo y los creadores ya pueden subir sus piezas.
  if (estado === 'aprobada' && piezas.some((p) => p.es_kv)) {
    for (const to of (await mailsRol(db, camp, ['equipo', 'creador'])).filter((e) => !autores.includes(lower(e)))) out.push({ to, asunto: `El key visual de “${camp.nombre}” está aprobado`, texto: 'Ya podés subir tus piezas.' });
  }
  return out;
}

// Validar un grupo entero (por ejemplo, un post con su historia): aprueba o pide
// cambios en todas las piezas del grupo que esperan la revisión de quien decide.
async function opDecidirGrupo(db, email, d, svc) {
  const a = await acceso(db, email, d.id);
  if (!['ejecutivo', 'marca'].includes(a.rol)) fail(403, 'Solo el ejecutivo y la marca aprueban piezas');
  const cid = txt(d.creativo, 80);
  const todas = await db.query('ej_piezas', { campania_id: a.camp.id });
  const grupo = cid ? ((delCreativo(todas, cid)[0] || {}).titulo || '') : txt(d.grupo, 80);
  if (!grupo) fail(400, 'Falta el grupo');
  if (!d.aprobar && !txt(d.nota, 1000)) fail(400, 'Contá qué cambios hacen falta');
  const espera = a.rol === 'ejecutivo' ? ['pendiente'] : ['revision_marca'];
  const piezas = (cid ? delCreativo(todas, cid) : todas.filter((p) => (p.specs && p.specs.grupo) === grupo))
    .filter((p) => espera.includes(p.estado));
  if (!piezas.length) fail(409, cid ? 'No hay adaptaciones de este creativo esperando tu revisión' : 'No hay piezas de este grupo esperando tu revisión');
  const res = [];
  for (const p of piezas) res.push(await opDecidirPieza(db, email, { id: d.id, pieza_id: p.id, aprobar: !!d.aprobar, nota: d.nota }, true));
  const yo = await quien(db, email, a);
  const porEstado = {};
  for (const r of res) (porEstado[r.estado] = porEstado[r.estado] || []).push(r.pieza);
  const lista = [];
  for (const [est, ps] of Object.entries(porEstado)) lista.push(...await avisosDecision(db, a, yo, ps, est, txt(d.nota, 1000), grupo));
  await avisar(svc, a.camp, email, lista);
  const quees = cid ? `“${grupo}”` : `el grupo “${grupo}”`, cuantas = `${piezas.length} ${cid ? 'adaptaci' + (piezas.length > 1 ? 'ones' : 'ón') : 'pieza' + (piezas.length > 1 ? 's' : '')}`;
  await evento(db, a.camp, yo, d.aprobar ? `Aprobó ${quees} (${cuantas})` : `Pidió cambios en ${quees}: ${txt(d.nota, 1000)}`);
  return { ok: true, n: piezas.length };
}

async function opMensaje(db, email, d) {
  const a = await acceso(db, email, d.id);
  const texto = txt(d.texto, 2000);
  if (!texto) fail(400, 'Escribí un mensaje');
  const yo = await quien(db, email, a);
  await db.insert('ej_mensajes', { campania_id: a.camp.id, autor_email: yo.email, autor_nombre: yo.nombre, autor_rol: a.rol, tipo: 'msg', texto });
  await tocar(db, a.camp);
  return { ok: true };
}

async function opItem(db, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  const campos = ITEM_CAMPOS[d.modulo];
  if (!campos) fail(400, 'Módulo no válido');
  if (d.borrar) {
    const r = (await db.query('ej_items', { id: d.item_id, campania_id: a.camp.id }))[0];
    if (r) await db.remove('ej_items', r.id);
    return { ok: true };
  }
  const data = limpiar(d.data || {}, campos, 300);
  if (!Object.values(data).some(Boolean)) fail(400, 'Completá al menos un campo');
  if (d.item_id) {
    const r = (await db.query('ej_items', { id: d.item_id, campania_id: a.camp.id }))[0];
    if (!r) fail(404, 'Fila no encontrada');
    await db.update('ej_items', r.id, { data });
  } else {
    await db.insert('ej_items', { campania_id: a.camp.id, modulo: d.modulo, data });
  }
  await tocar(db, a.camp);
  return { ok: true };
}

async function opReporte(db, email, d) {
  const a = await acceso(db, email, d.id); soloEj(a);
  await tocar(db, a.camp, { reporte: limpiar(d.reporte || {}, REPORTE_CAMPOS, 300) });
  await evento(db, a.camp, await quien(db, email, a), 'Actualizó el reporte de resultados');
  return { ok: true };
}

// ── Entrada ─────────────────────────────────────────────────────────────
const OPS = {
  init: (db, svc, email) => opInit(db, email),
  campania: (db, svc, email, d) => opCampania(db, email, d),
  crear: (db, svc, email, d) => opCrear(db, svc, email, d),
  guardar_brief: (db, svc, email, d) => opGuardarBrief(db, email, d),
  enviar_brief: (db, svc, email, d) => opEnviarBrief(db, email, d, svc),
  decidir_brief: (db, svc, email, d) => opDecidirBrief(db, email, d, svc),
  etapa: (db, svc, email, d) => opEtapa(db, email, d),
  modulos: (db, svc, email, d) => opModulos(db, email, d),
  invitar: (db, svc, email, d) => opInvitar(db, svc, email, d),
  quitar: (db, svc, email, d) => opQuitar(db, email, d),
  subir_pieza: (db, svc, email, d) => opSubirPieza(db, email, d, svc),
  planificar: (db, svc, email, d) => opPlanificar(db, email, d, svc),
  decidir_grupo: (db, svc, email, d) => opDecidirGrupo(db, email, d, svc),
  decidir_pieza: (db, svc, email, d) => opDecidirPieza(db, email, d, false, svc),
  mensaje: (db, svc, email, d) => opMensaje(db, email, d),
  item: (db, svc, email, d) => opItem(db, email, d),
  reporte: (db, svc, email, d) => opReporte(db, email, d),
};

// Devuelve { status, body }. Nunca tira: los errores vuelven como { error }.
export async function handleEjecutivo({ email, op, data, db, svc }) {
  if (!email) return { status: 401, body: { error: 'Sesión no válida' } };
  const fn = OPS[op];
  if (!fn) return { status: 400, body: { error: 'Operación no válida' } };
  try {
    const body = await fn(db, svc, email, data || {});
    return { status: 200, body };
  } catch (e) {
    if (e instanceof ErrEj) return { status: e.status, body: { error: e.message } };
    return { status: 500, body: { error: 'No se pudo completar la operación', detalle: String(e && e.message || e) } };
  }
}

// ── Adaptadores ─────────────────────────────────────────────────────────
// Supabase REST (service_role). Solo en el servidor.
export function restDb({ url, key, fetchImpl = fetch }) {
  const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const q = (v) => encodeURIComponent(String(v));
  const filtros = (f) => Object.entries(f || {}).map(([k, v]) => {
    if (v && typeof v === 'object' && Array.isArray(v.in)) return `${k}=in.(${v.in.map((x) => q(String(x).replace(/[(),"]/g, ''))).join(',')})`;
    if (v === true || v === false) return `${k}=is.${v}`;
    if (v === null) return `${k}=is.null`;
    return `${k}=eq.${q(v)}`;
  });
  const call = async (path, opts) => {
    const r = await fetchImpl(`${url}/rest/v1/${path}`, opts);
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      const err = new Error(`Supabase ${r.status} ${t.slice(0, 200)}`);
      if (r.status === 404 || /does not exist|relation .* not exist|PGRST205/i.test(t)) err.sinTablas = true;
      throw err;
    }
    return r.status === 204 ? null : r.json().catch(() => null);
  };
  return {
    async query(table, f, o = {}) {
      const parts = filtros(f);
      parts.push('select=*');
      if (o.order) parts.push(`order=${o.order}`);
      if (o.limit) parts.push(`limit=${o.limit}`);
      return (await call(`${table}?${parts.join('&')}`, { headers: H })) || [];
    },
    async insert(table, row) {
      const r = await call(table, { method: 'POST', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify(row) });
      return Array.isArray(r) ? r[0] : r;
    },
    async update(table, id, patch) {
      const r = await call(`${table}?id=eq.${q(id)}`, { method: 'PATCH', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify(patch) });
      return Array.isArray(r) ? r[0] : r;
    },
    async remove(table, id) {
      await call(`${table}?id=eq.${q(id)}`, { method: 'DELETE', headers: H });
    },
  };
}

// En memoria (demo del navegador y pruebas).
export function memoryDb(seed = {}) {
  const t = JSON.parse(JSON.stringify(seed));
  let n = 0;
  const uid = () => 'm' + Date.now().toString(36) + (n++).toString(36);
  const match = (row, f) => Object.entries(f || {}).every(([k, v]) => {
    if (v && typeof v === 'object' && Array.isArray(v.in)) return v.in.includes(row[k]);
    return row[k] === v || (v === null && row[k] == null);
  });
  const sortBy = (rows, order) => {
    if (!order) return rows;
    const [col, dir] = order.split('.');
    return rows.slice().sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  return {
    tables: t,
    async query(table, f, o = {}) {
      let rows = sortBy((t[table] || []).filter((r) => match(r, f)), o.order);
      if (o.limit) rows = rows.slice(0, o.limit);
      return clone(rows);
    },
    async insert(table, row) {
      const now = new Date(Date.now() + (n * 10)).toISOString();
      const r = Object.assign({ id: uid(), created_at: now, updated_at: now }, clone(row));
      (t[table] = t[table] || []).push(r);
      return clone(r);
    },
    async update(table, id, patch) {
      const r = (t[table] || []).find((x) => x.id === id);
      if (r) Object.assign(r, clone(patch));
      return r ? clone(r) : null;
    },
    async remove(table, id) {
      t[table] = (t[table] || []).filter((x) => x.id !== id);
    },
  };
}
