// TRAMA. LABS — menú del perfil dentro de LABS (hub, lección, biblioteca y recursos).
// Si la persona inició sesión, suma en el encabezado un botón "Menú" con las
// mismas secciones de su perfil, que abren /perfil.html en esa sección.
(function(){
  let token=null; try{ token=localStorage.getItem('sb_token'); }catch(e){}
  if(!token) return;
  const nav=document.querySelector('header .nav'); if(!nav) return;
  const ls=k=>{ try{ return localStorage.getItem(k); }catch(e){ return null; } };
  const tipo=ls('trama_tipo') || (ls('trama_creator')?'creator':(ls('trama_marca')?'marca':'creator'));
  const panel=ls('trama_panel_camp')==='1';
  let items = tipo==='marca'
    ? [['👤 Mi cuenta',0],['🔗 Contactos comprados',2],['📋 Mis campañas',4],['🧵 LABS',-1],['☆ Favoritos',1],['✏️ Editar',3]]
    : [['👤 Mi perfil',0],['💼 Me compraron',5],['📋 Campañas',7],['📊 Resultados',8],['🛒 Mis compras',6],['🔥 Liga',1],['🧵 LABS',-1],['🔗 Mis redes',2],['✏️ Editar',4]];
  if(panel) items.splice(1,0,['🗂️ Gestión de cuentas',20]);
  // Accesos de LABS: el hub, la biblioteca de prompts y el banco de recursos.
  const labsIdx=items.findIndex(x=>x[1]===-1);
  items.splice(labsIdx+1,0,['🧠 Biblioteca de prompts',-2],['📎 Recursos',-3]);
  const LABS_HREF={'-1':'/tramalabs.html','-2':'/biblioteca.html','-3':'/recursos.html'};
  const href=i=> i<0 ? LABS_HREF[i] : '/perfil.html?seccion='+i;
  const aqui=location.pathname.replace(/\/$/,'');
  const actual=i=> i<0 && LABS_HREF[i]===aqui;

  const css=document.createElement('style');
  css.textContent='.pm-wrap{position:relative;flex:none}'
    +'.pm-btn{display:inline-flex;align-items:center;gap:7px;background:transparent;color:#F2F2F0;border:1px solid #2A2A28;border-radius:999px;padding:8px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}'
    +'.pm-btn:hover{border-color:#8E8E88}'
    +'.pm-list{display:none;position:absolute;right:0;top:calc(100% + 8px);min-width:230px;background:#141414;border:1px solid #2A2A28;border-radius:12px;padding:6px;z-index:60;box-shadow:0 18px 50px rgba(0,0,0,.5)}'
    +'.pm-wrap.open .pm-list{display:block}'
    +'.pm-list a{display:block;padding:10px 12px;border-radius:8px;color:#F2F2F0;text-decoration:none;font-size:14px;font-weight:600}'
    +'.pm-list a:hover{background:#1B1B1B}'
    +'.pm-list a.on{color:#C8FF1A}'
    +'@media (max-width:640px){header .nav .who > span:first-child{display:none}header .nav .back{max-width:38vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pm-btn{padding:7px 11px}}';
  document.head.appendChild(css);

  const w=document.createElement('div'); w.className='pm-wrap';
  w.innerHTML='<button class="pm-btn" type="button" aria-haspopup="true" aria-expanded="false">☰ Menú</button><div class="pm-list" role="menu">'
    +items.map(([l,i])=>'<a role="menuitem" href="'+href(i)+'"'+(actual(i)?' class="on"':'')+'>'+l+'</a>').join('')+'</div>';
  const btn=w.querySelector('.pm-btn');
  btn.addEventListener('click',e=>{ e.stopPropagation(); const o=w.classList.toggle('open'); btn.setAttribute('aria-expanded',o?'true':'false'); });
  document.addEventListener('click',e=>{ if(!w.contains(e.target)){ w.classList.remove('open'); btn.setAttribute('aria-expanded','false'); } });

  // Dónde va: en el hub reemplaza "Ingresar"; en la lección va después del nombre; si no, al final.
  const ingresar=nav.querySelector('a[href="/perfil.html"]');
  if(ingresar){ ingresar.replaceWith(w); }
  else { const who=nav.querySelector('.who'); if(who) who.after(w); else nav.appendChild(w); }
})();
