// lib/labs-productos.js
// TRAMA. LABS: contenidos que se desbloquean con un pago único APARTE de la
// suscripción. Para verlos hacen falta las dos cosas: suscripción activa y la
// compra del producto. El precio se edita desde admin-labs (tabla config).
//
// Compras: tabla `labs_compras` (una fila por pago aprobado de MercadoPago).
// Si la tabla todavía no existe, nadie figura como comprador (queda bloqueado).

export const LABS_PRODUCTOS = {
  animados: {
    titulo: 'Creativos Animados + agente Reels animados',
    cursos: ['creativos-animados'],          // slugs de `cursos`
    recursos: ['agente-reels-animados'],     // slugs de `recursos_banco`
    clave_precio: 'precio_animados',         // clave en `config`
    precio_default: 30000,                   // ARS, si config no tiene la clave
  },
};

export function productoDeCurso(slug) {
  if (!slug) return null;
  return Object.keys(LABS_PRODUCTOS).find((k) => LABS_PRODUCTOS[k].cursos.includes(slug)) || null;
}

export function productoDeRecurso(slug) {
  if (!slug) return null;
  return Object.keys(LABS_PRODUCTOS).find((k) => LABS_PRODUCTOS[k].recursos.includes(slug)) || null;
}

function sbHeaders() {
  const k = process.env.SUPABASE_SERVICE_KEY;
  return { apikey: k, Authorization: `Bearer ${k}` };
}

// Precio vigente de cada producto (desde config, con fallback).
export async function preciosProductos() {
  const out = {};
  for (const [k, p] of Object.entries(LABS_PRODUCTOS)) out[k] = p.precio_default;
  try {
    const claves = Object.values(LABS_PRODUCTOS).map((p) => p.clave_precio);
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/config?clave=in.(${claves.join(',')})&select=clave,valor`, { headers: sbHeaders() });
    if (r.ok) {
      const rows = await r.json();
      for (const [k, p] of Object.entries(LABS_PRODUCTOS)) {
        const f = rows.find((x) => x.clave === p.clave_precio);
        const n = f ? Number(f.valor) : NaN;
        if (Number.isFinite(n) && n > 0) out[k] = n;
      }
    }
  } catch (_) { /* queda el default */ }
  return out;
}

// Productos que el email ya compró (pago aprobado y no devuelto).
export async function comprasDe(email) {
  const set = new Set();
  if (!email) return set;
  try {
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/labs_compras?email=eq.${encodeURIComponent(String(email).toLowerCase())}&estado=in.(pagado,cortesia)&select=producto`, { headers: sbHeaders() });
    if (r.ok) (await r.json()).forEach((x) => set.add(x.producto));
  } catch (_) { /* sin tabla o sin red: nada comprado */ }
  return set;
}
