// TRAMA. — menú único de la plataforma.
// Reemplaza el encabezado propio de cada página por la misma banda en todo el sitio:
// TRAMA. (una sola vez), Creadores (la Bolsa), Campañas, LABS y Gestión de cuentas,
// y la cuenta: "Ingresar / Registrate" sin sesión, "Mi cuenta" con sesión.
// La banda ocupa el lugar del encabezado de cada página (mantiene si era fijo o pegajoso).
// Lo que había adentro queda oculto, no se borra, para que los scripts de cada página sigan andando.
(function(){
  if(window.__tramaNav) return; window.__tramaNav=1;
  var ls=function(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } };
  function payload(t){
    try{ var p=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'); while(p.length%4) p+='=';
      return JSON.parse(decodeURIComponent(escape(atob(p)))); }catch(e){ return null; }
  }
  var tok=ls('sb_token'), refresh=ls('sb_refresh'), pl=tok?payload(tok):null;
  // Con sesión: token vigente, o vencido pero con refresh (las páginas lo renuevan al usarlo).
  var logged=!!tok && (!!refresh || !!(pl && pl.exp && pl.exp*1000>Date.now()));
  // Solo en las vistas previas de Vercel: ?tn_preview=creator|marca muestra la sesión de ejemplo.
  var tnPrev=/\.vercel\.app$/.test(location.hostname) ? new URLSearchParams(location.search).get('tn_preview') : null;
  if(tnPrev==='creator'||tnPrev==='marca'){ logged=true; pl={email:'ejemplo@tramapunto.com',user_metadata:{rol:tnPrev}}; }

  var path=location.pathname.replace(/\/$/,'')||'/';
  var file=path==='/'?'index.html':path.split('/').pop();
  if(!/\.html$/.test(file)) file=({'labs':'tramalabs.html','ejecutivo':'ejecutivo.html','ganchos':'ganchos.html'})[file]||file;
  var zona =
    /^(tramalabs|leccion|biblioteca|recursos|ganchos)\.html$/.test(file) ? 'labs' :
    /^(app|marcas)\.html$|^creadores-ugc-/.test(file) ? 'creadores' :
    /^(oportunidades|campanas)\.html$/.test(file) ? 'campanas' :
    file==='ejecutivo.html' ? 'ejecutivo' : '';

  // ── Estilos (antes de que se pinte la página). Con #tnBar para ganarle a los estilos de cada página. ──
  var C='#C8FF1A';
  var css=''
    +'.tn-hid{display:none!important}'
    +'.tn-host{background:#050505!important;border-bottom:1px solid #1E1E1C!important;padding:0!important;display:block!important;height:auto!important;min-height:0!important;backdrop-filter:none!important}'
    +'#tnBar{box-sizing:border-box;width:100%;height:60px;display:flex;align-items:center;gap:8px;padding:0 20px;font:600 14px/1 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#CFCFCA;letter-spacing:0;text-transform:none;-webkit-font-smoothing:antialiased}'
    +'#tnBar *{box-sizing:border-box;letter-spacing:0;text-transform:none}'
    +'#tnBar a{color:inherit;text-decoration:none;font:inherit;border:0;background:none}'
    +'#tnBar .tn-brand{font-weight:900;font-size:18px;letter-spacing:-.02em;color:#F2F2F0;margin-right:14px;white-space:nowrap}'
    +'#tnBar .tn-brand span{color:'+C+'}'
    +'#tnBar .tn-links{display:flex;align-items:center;gap:2px;flex:1;min-width:0}'
    +'#tnBar .tn-links a{padding:8px 12px;border-radius:999px;white-space:nowrap;color:#A9A9A3}'
    +'#tnBar .tn-links a:hover{color:#F2F2F0;background:#141414}'
    +'#tnBar .tn-links a.on{color:#0A0A0A;background:'+C+'}'
    +'#tnBar .tn-right{display:flex;align-items:center;gap:10px;flex:none;margin-left:auto}'
    +'#tnBar .tn-in{color:#F2F2F0;padding:8px 6px;white-space:nowrap}'
    +'#tnBar .tn-reg{background:'+C+';color:#0A0A0A;padding:9px 14px;border-radius:999px;font-weight:800;white-space:nowrap}'
    +'#tnBar .tn-acc{position:relative}'
    +'#tnBar .tn-acc-btn{display:inline-flex;align-items:center;gap:8px;background:transparent;color:#F2F2F0;border:1px solid #2A2A28;border-radius:999px;padding:8px 14px;font:inherit;cursor:pointer;white-space:nowrap}'
    +'#tnBar .tn-acc-btn:hover{border-color:#8E8E88}'
    +'#tnBar .tn-dot{width:7px;height:7px;border-radius:50%;background:'+C+';flex:none}'
    +'#tnBar .tn-menu{display:none;position:absolute;right:0;top:calc(100% + 8px);min-width:240px;max-height:calc(100vh - 90px);overflow:auto;background:#141414;border:1px solid #2A2A28;border-radius:12px;padding:6px;box-shadow:0 18px 50px rgba(0,0,0,.55);z-index:1000;text-align:left}'
    +'#tnBar .tn-acc.open .tn-menu{display:block}'
    +'#tnBar .tn-who{padding:10px 12px 8px;font-size:12px;color:#8E8E88;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    +'#tnBar .tn-cap{padding:10px 12px 4px;font-size:11px;color:#8E8E88;font-weight:700;letter-spacing:.08em;text-transform:uppercase}'
    +'#tnBar .tn-menu a,#tnBar .tn-menu button.tn-item{display:block;width:100%;text-align:left;padding:10px 12px;border-radius:8px;color:#F2F2F0;font-size:14px;font-weight:600;background:none;border:0;cursor:pointer;font-family:inherit}'
    +'#tnBar .tn-menu a:hover,#tnBar .tn-menu button.tn-item:hover{background:#1B1B1B}'
    +'#tnBar .tn-menu a.on{color:'+C+'}'
    +'#tnBar .tn-sep{height:1px;background:#2A2A28;margin:6px 4px}'
    +'#tnBar .tn-out{color:#FF8A7A}'
    +'#tnBar .tn-ir,#tnBar .tn-ham,#tnBar .tn-mob{display:none}'
    // Mientras se arma la banda, el encabezado viejo no se ve (si algo falla, vuelve a verse al rato).
    +'html:not(.tn-ok) body > nav:first-of-type,html:not(.tn-ok) body > header:first-of-type{visibility:hidden}'
    +'@media (max-width:760px){#tnBar{padding:0 14px;height:56px}#tnBar .tn-links{display:none}#tnBar .tn-ir{display:block}#tnBar .tn-acc-lbl,#tnBar .tn-reg{display:none}#tnBar .tn-ham{display:inline}#tnBar .tn-mob{display:block}#tnBar .tn-acc-btn{padding:8px 12px}}';
  var st=document.createElement('style'); st.id='tn-css'; st.textContent=css;
  (document.head||document.documentElement).appendChild(st);

  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }

  // El encabezado de la página: el primero de arriba (nav o header) que no esté en el pie.
  function topBar(){
    var c=document.querySelector('header.top');
    if(c) return c;
    var all=document.querySelectorAll('nav, header');
    for(var i=0;i<all.length;i++){ var el=all[i]; if(el.closest('footer')||el.closest('#tnBar')) continue; if(el.parentElement && el.parentElement.closest('nav, header')) continue; return el; }
    return null;
  }

  function barHTML(){
    var panel=tnPrev?true:ls('trama_panel_camp')==='1';
    var rolJwt=pl&&pl.user_metadata&&pl.user_metadata.rol;
    var tipo=(tnPrev||null) || ls('trama_tipo') || (rolJwt==='marca'||rolJwt==='creator'?rolJwt:null) || (ls('trama_creator')?'creator':(ls('trama_marca')?'marca':'creator'));
    var links=[['creadores','/app.html#bolsa','Creadores'],['campanas','/oportunidades.html','Campañas'],['labs','/labs','LABS']];
    if(logged && panel) links.push(['ejecutivo','/ejecutivo','Gestión de cuentas']);
    var next=encodeURIComponent(location.pathname+location.search+location.hash);
    var irA='<div class="tn-ir"><div class="tn-cap">Ir a</div><a role="menuitem" href="/">Inicio</a>'
      +links.filter(function(l){ return l[0]!=='ejecutivo'; }).map(function(l){ return '<a role="menuitem" href="'+l[1]+'"'+(zona===l[0]?' class="on"':'')+'>'+l[2]+'</a>'; }).join('')+'<div class="tn-sep"></div></div>';
    var right;
    if(logged){
      var secs = tipo==='marca'
        ? [['👤 Mi cuenta',0],['📋 Mis campañas',4],['🔗 Contactos comprados',2],['☆ Favoritos',1],['✏️ Editar',3]]
        : [['👤 Mi perfil',0],['📋 Campañas',7],['💼 Me compraron',5],['📊 Resultados',8],['🛒 Mis compras',6],['🔥 Liga',1],['🔗 Mis redes',2],['✏️ Editar',4]];
      var items=irA+secs.map(function(s){ return '<a role="menuitem" data-sec="'+s[1]+'" href="/perfil.html?seccion='+s[1]+'">'+s[0]+'</a>'; }).join('')
        +(panel?'<a role="menuitem" href="/ejecutivo"'+(zona==='ejecutivo'?' class="on"':'')+'>🗂️ Gestión de cuentas</a>':'')
        +'<div class="tn-sep"></div>'
        +'<a role="menuitem" href="/labs"'+(file==='tramalabs.html'?' class="on"':'')+'>🧵 LABS · Mis cursos</a>'
        +'<a role="menuitem" href="/biblioteca.html"'+(file==='biblioteca.html'?' class="on"':'')+'>🧠 Biblioteca de prompts</a>'
        +'<a role="menuitem" href="/recursos.html"'+(file==='recursos.html'?' class="on"':'')+'>📎 Recursos</a>'
        +'<div class="tn-sep"></div>'
        +'<button type="button" class="tn-item tn-out" data-salir="1">Salir</button>';
      right='<div class="tn-acc"><button class="tn-acc-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Mi cuenta"><span class="tn-dot"></span><span class="tn-acc-lbl">Mi cuenta ▾</span><span class="tn-ham" aria-hidden="true">☰</span></button>'
        +'<div class="tn-menu" role="menu">'+(pl&&pl.email?'<div class="tn-who">'+esc(pl.email)+'</div>':'')+items+'</div></div>';
    } else {
      var entrar = file==='perfil.html' ? '' : '<a class="tn-in" href="/perfil.html?next='+next+'">Ingresar</a><a class="tn-reg" href="/perfil.html?next='+next+'#crear">Registrate</a>';
      // En el celular, sin sesión, los accesos van en un menú.
      var movil='<div class="tn-acc tn-mob"><button class="tn-acc-btn tn-ham-only" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Menú"><span class="tn-ham" aria-hidden="true">☰</span></button>'
        +'<div class="tn-menu" role="menu">'+irA+(file==='perfil.html'?'':'<a role="menuitem" href="/perfil.html?next='+next+'">Ingresar</a><a role="menuitem" href="/perfil.html?next='+next+'#crear">Registrate</a>')+'</div></div>';
      right=entrar+movil;
    }
    return '<a class="tn-brand" href="/">TRAMA<span>.</span></a>'
      +'<div class="tn-links">'+links.map(function(l){ return '<a href="'+l[1]+'"'+(zona===l[0]?' class="on"':'')+'>'+l[2]+'</a>'; }).join('')+'</div>'
      +'<div class="tn-right">'+right+'</div>';
  }

  function wire(bar){
    if(file==='app.html'){
      var lc=bar.querySelectorAll('a[href="/app.html#bolsa"]');
      for(var i=0;i<lc.length;i++) lc[i].addEventListener('click',function(e){
        if(typeof window.checkAndShowBolsa==='function'){ e.preventDefault(); try{ history.replaceState(null,'','#bolsa'); window.checkAndShowBolsa(); window.scrollTo(0,0); }catch(_){ location.hash='bolsa'; } }
      });
    }
    var accs=bar.querySelectorAll('.tn-acc');
    for(var k=0;k<accs.length;k++) (function(acc){
      var btn=acc.querySelector('.tn-acc-btn');
      btn.addEventListener('click',function(e){ e.stopPropagation(); var o=acc.classList.toggle('open'); btn.setAttribute('aria-expanded',o?'true':'false'); });
      document.addEventListener('click',function(e){ if(!acc.contains(e.target)){ acc.classList.remove('open'); btn.setAttribute('aria-expanded','false'); } });
      document.addEventListener('keydown',function(e){ if(e.key==='Escape') acc.classList.remove('open'); });
      // En el perfil, las secciones se abren sin recargar.
      var secs=acc.querySelectorAll('a[data-sec]');
      for(var j=0;j<secs.length;j++) secs[j].addEventListener('click',function(e){
        var a=e.currentTarget;
        if(file==='perfil.html' && typeof window.irATab==='function'){
          e.preventDefault(); acc.classList.remove('open');
          try{ window.irATab(Number(a.getAttribute('data-sec'))); window.scrollTo(0,0); }catch(_){ location.href=a.href; }
        }
      });
      var s=acc.querySelector('[data-salir]');
      if(s) s.addEventListener('click',function(){
        ['sb_token','sb_refresh','trama_panel_camp'].forEach(function(k){ try{ localStorage.removeItem(k); }catch(_){} });
        location.reload();
      });
    })(accs[k]);
  }

  function mount(){
    var root=topBar(); if(!root || root.querySelector('#tnBar')) return;
    var kids=root.children;
    for(var i=0;i<kids.length;i++) kids[i].classList.add('tn-hid');
    var h=root.getBoundingClientRect().height;
    root.classList.add('tn-host');
    var bar=document.createElement('div'); bar.id='tnBar'; bar.setAttribute('role','navigation'); bar.setAttribute('aria-label','TRAMA.');
    bar.innerHTML=barHTML();
    if(h>=44 && h<=96) bar.style.height=Math.round(h)+'px';
    root.appendChild(bar);
    wire(bar);
    document.documentElement.classList.add('tn-ok');
  }
  setTimeout(function(){ document.documentElement.classList.add('tn-ok'); },1500);

  // Tipo de cuenta y Gestión de cuentas vienen del servidor: se consultan una vez por sesión del navegador,
  // así aparecen aunque hayas entrado directo desde una lección o desde LABS (sin pasar por el perfil).
  function sincronizar(){
    if(!logged || tnPrev || !tok) return;
    try{ if(sessionStorage.getItem('tn_sync')==='1' && ls('trama_tipo')) return; }catch(_){}
    fetch('/api/mi-perfil',{method:'POST',headers:{'Authorization':'Bearer '+tok}}).then(function(r){ return r.ok?r.json():null; }).then(function(d){
      if(!d || !d.type) return;
      try{ localStorage.setItem('trama_tipo',d.type); localStorage.setItem('trama_panel_camp',d.panel_campanias?'1':'0'); sessionStorage.setItem('tn_sync','1'); }catch(_){}
      var bar=document.getElementById('tnBar'); if(!bar) return;
      bar.innerHTML=barHTML(); wire(bar);
    }).catch(function(){});
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',function(){ mount(); sincronizar(); }); else { mount(); sincronizar(); }
  // Encabezados que la página arma después (por ejemplo, Gestión de cuentas).
  var pend=false;
  try{ new MutationObserver(function(){ if(pend) return; pend=true; setTimeout(function(){ pend=false; mount(); },60); }).observe(document.documentElement,{childList:true,subtree:true}); }catch(_){}
})();
