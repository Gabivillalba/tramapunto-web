// TRAMA. — barra común de la plataforma.
// Una franja fina arriba de todas las páginas para moverse entre TRAMA.,
// Creadores (la Bolsa), Campañas, TRAMA. LABS y Gestión de cuentas, con la
// cuenta a la derecha: "Ingresar / Registrate" sin sesión, "Mi cuenta" con sesión.
// Cada página conserva su propio encabezado debajo, sin los links de cuenta repetidos.
// Se carga en el <head> para que el lugar de la franja quede reservado desde el principio.
(function(){
  if(window.__tramaNav) return; window.__tramaNav=1;
  var H=40;
  var ls=function(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } };
  function payload(t){
    try{ var p=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'); while(p.length%4) p+='=';
      return JSON.parse(decodeURIComponent(escape(atob(p)))); }catch(e){ return null; }
  }
  var tok=ls('sb_token'), refresh=ls('sb_refresh'), pl=tok?payload(tok):null;
  // Con sesión: token vigente, o vencido pero con refresh (las páginas lo renuevan al usarlo).
  var logged=!!tok && (!!refresh || !!(pl && pl.exp && pl.exp*1000>Date.now()));
  // Solo en las vistas previas de Vercel: ?tn_preview=creator|marca muestra la barra con sesión de ejemplo.
  var tnPrev=/\.vercel\.app$/.test(location.hostname) ? new URLSearchParams(location.search).get('tn_preview') : null;
  if(tnPrev==='creator'||tnPrev==='marca'){ logged=true; pl={email:'ejemplo@tramapunto.com',user_metadata:{rol:tnPrev}}; }

  var path=location.pathname.replace(/\/$/,'')||'/';
  var file=path==='/'?'index.html':path.split('/').pop();
  if(!/\.html$/.test(file)) file=({'labs':'tramalabs.html','ejecutivo':'ejecutivo.html','ganchos':'ganchos.html'})[file]||file;

  // Qué parte de TRAMA. es esta página.
  var zona =
    /^(tramalabs|leccion|biblioteca|recursos|ganchos)\.html$/.test(file) ? 'labs' :
    /^(app|marcas)\.html$|^creadores-ugc-/.test(file) ? 'creadores' :
    /^(oportunidades|campanas)\.html$/.test(file) ? 'campanas' :
    file==='ejecutivo.html' ? 'ejecutivo' :
    file==='perfil.html' ? 'cuenta' :
    file==='index.html' ? 'inicio' : '';

  // ── Estilos (se aplican antes de que se pinte la página) ──
  var C='#C8FF1A';
  var css=''
    +'html{padding-top:'+H+'px!important}'
    +'.tn-bar{position:fixed;top:0;left:0;right:0;height:'+H+'px;z-index:980;box-sizing:border-box;display:flex;align-items:center;gap:6px;padding:0 14px;background:#050505;border-bottom:1px solid #1E1E1C;font:600 13px/1 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#CFCFCA;-webkit-font-smoothing:antialiased}'
    +'.tn-bar *{box-sizing:border-box}'
    +'.tn-bar a{color:inherit;text-decoration:none}'
    +'.tn-brand{font-weight:900;letter-spacing:-.02em;color:#F2F2F0!important;font-size:14px;margin-right:8px;white-space:nowrap}'
    +'.tn-brand span{color:'+C+'}'
    +'.tn-links{display:flex;align-items:center;gap:2px;min-width:0;overflow-x:auto;scrollbar-width:none;flex:1}'
    +'.tn-links::-webkit-scrollbar{display:none}'
    +'.tn-links a{padding:7px 10px;border-radius:999px;white-space:nowrap;color:#A9A9A3}'
    +'.tn-links a:hover{color:#F2F2F0;background:#141414}'
    +'.tn-links a.on{color:#0A0A0A;background:'+C+'}'
    +'.tn-right{display:flex;align-items:center;gap:8px;flex:none}'
    +'.tn-in{color:#F2F2F0!important;padding:7px 4px}'
    +'.tn-reg{background:'+C+';color:#0A0A0A!important;padding:7px 12px;border-radius:999px;font-weight:800}'
    +'.tn-acc{position:relative}'
    +'.tn-acc-btn{display:inline-flex;align-items:center;gap:7px;background:transparent;color:#F2F2F0;border:1px solid #2A2A28;border-radius:999px;padding:6px 12px;font:inherit;cursor:pointer}'
    +'.tn-acc-btn:hover{border-color:#8E8E88}'
    +'.tn-dot{width:7px;height:7px;border-radius:50%;background:'+C+';flex:none}'
    +'.tn-menu{display:none;position:absolute;right:0;top:calc(100% + 8px);min-width:240px;max-height:calc(100vh - 60px);overflow:auto;background:#141414;border:1px solid #2A2A28;border-radius:12px;padding:6px;box-shadow:0 18px 50px rgba(0,0,0,.55)}'
    +'.tn-acc.open .tn-menu{display:block}'
    +'.tn-who{padding:10px 12px 8px;font-size:12px;color:#8E8E88;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    +'.tn-menu a,.tn-menu button.tn-item{display:block;width:100%;text-align:left;padding:10px 12px;border-radius:8px;color:#F2F2F0;font:inherit;font-size:14px;background:none;border:0;cursor:pointer}'
    +'.tn-menu a:hover,.tn-menu button.tn-item:hover{background:#1B1B1B}'
    +'.tn-menu a.on{color:'+C+'}'
    +'.tn-sep{height:1px;background:#2A2A28;margin:6px 4px}'
    +'.tn-out{color:#FF8A7A!important}'
    +'@media (max-width:560px){.tn-bar{padding:0 8px;gap:2px}.tn-brand{display:none}.tn-links a{padding:7px 8px;font-size:12.5px}.tn-ej,.tn-reg{display:none}}'
    // Los links de cuenta de cada página quedan en la franja; se ocultan los repetidos.
    +'nav a[href="/perfil.html"],nav a[href="./perfil.html"],nav a[href="/perfil.html#crear"],nav a[href="./registro.html"]{display:none!important}'
    +'nav li.in-only,nav li.out-only,nav .right-out,nav .right-in,nav .nav-login-m{display:none!important}'
    +'body.mnav .nav ul{top:'+(55+H)+'px!important}'
    +'#navPerfil,#navUser{display:none!important}'
    +'header.top a[href="/perfil.html"]{display:none!important}';
  if(file==='perfil.html') css+='nav .nav-r{display:none!important}';
  if(file==='leccion.html') css+='.curri{top:'+(78+H)+'px!important}';
  var st=document.createElement('style'); st.id='tn-css'; st.textContent=css;
  (document.head||document.documentElement).appendChild(st);

  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }

  function build(){
    if(document.querySelector('.tn-bar')) return;
    var panel=tnPrev?true:ls('trama_panel_camp')==='1';
    var rolJwt=pl&&pl.user_metadata&&pl.user_metadata.rol;
    var tipo=(tnPrev||null) || ls('trama_tipo') || (rolJwt==='marca'||rolJwt==='creator'?rolJwt:null) || (ls('trama_creator')?'creator':(ls('trama_marca')?'marca':'creator'));

    var links=[['creadores','/app.html#bolsa','Creadores'],['campanas','/oportunidades.html','Campañas'],['labs','/labs','LABS']];
    if(logged && panel) links.push(['ejecutivo','/ejecutivo','Gestión de cuentas']);

    var aqui=location.pathname+location.search+location.hash;
    var next=encodeURIComponent(aqui);
    var right;
    if(logged){
      var secs = tipo==='marca'
        ? [['👤 Mi cuenta',0],['📋 Mis campañas',4],['🔗 Contactos comprados',2],['☆ Favoritos',1],['✏️ Editar',3]]
        : [['👤 Mi perfil',0],['📋 Campañas',7],['💼 Me compraron',5],['📊 Resultados',8],['🛒 Mis compras',6],['🔥 Liga',1],['🔗 Mis redes',2],['✏️ Editar',4]];
      var items=secs.map(function(s){ return '<a role="menuitem" data-sec="'+s[1]+'" href="/perfil.html?seccion='+s[1]+'">'+s[0]+'</a>'; }).join('')
        +(panel?'<a role="menuitem" href="/ejecutivo"'+(zona==='ejecutivo'?' class="on"':'')+'>🗂️ Gestión de cuentas</a>':'')
        +'<div class="tn-sep"></div>'
        +'<a role="menuitem" href="/labs"'+(file==='tramalabs.html'?' class="on"':'')+'>🧵 LABS · Mis cursos</a>'
        +'<a role="menuitem" href="/biblioteca.html"'+(file==='biblioteca.html'?' class="on"':'')+'>🧠 Biblioteca de prompts</a>'
        +'<a role="menuitem" href="/recursos.html"'+(file==='recursos.html'?' class="on"':'')+'>📎 Recursos</a>'
        +'<div class="tn-sep"></div>'
        +'<button type="button" class="tn-item tn-out" data-salir="1">Salir</button>';
      right='<div class="tn-acc"><button class="tn-acc-btn" type="button" aria-haspopup="true" aria-expanded="false"><span class="tn-dot"></span>Mi cuenta ▾</button>'
        +'<div class="tn-menu" role="menu">'+(pl&&pl.email?'<div class="tn-who">'+esc(pl.email)+'</div>':'')+items+'</div></div>';
    } else if(file==='perfil.html'){
      right=''; // ya está en la pantalla de ingreso
    } else {
      right='<a class="tn-in" href="/perfil.html?next='+next+'">Ingresar</a><a class="tn-reg" href="/perfil.html?next='+next+'#crear">Registrate</a>';
    }

    var bar=document.createElement('div'); bar.className='tn-bar'; bar.setAttribute('role','navigation'); bar.setAttribute('aria-label','TRAMA.');
    bar.innerHTML='<a class="tn-brand" href="/">TRAMA<span>.</span></a>'
      +'<div class="tn-links">'+links.map(function(l){ return '<a href="'+l[1]+'"'+(l[0]==='ejecutivo'?' class="tn-ej'+(zona===l[0]?' on':'')+'"':(zona===l[0]?' class="on"':''))+'>'+l[2]+'</a>'; }).join('')+'</div>'
      +'<div class="tn-right">'+right+'</div>';
    document.body.insertBefore(bar, document.body.firstChild);

    // En la Bolsa misma, "Creadores" abre la bolsa sin recargar (el link solo cambia el #).
    if(file==='app.html'){
      var lc=bar.querySelector('.tn-links a[href="/app.html#bolsa"]');
      if(lc) lc.addEventListener('click',function(e){
        if(typeof window.checkAndShowBolsa==='function'){ e.preventDefault(); try{ history.replaceState(null,'','#bolsa'); window.checkAndShowBolsa(); window.scrollTo(0,0); }catch(_){ location.hash='bolsa'; } }
      });
    }
    var acc=bar.querySelector('.tn-acc');
    if(acc){
      var btn=acc.querySelector('.tn-acc-btn');
      btn.addEventListener('click',function(e){ e.stopPropagation(); var o=acc.classList.toggle('open'); btn.setAttribute('aria-expanded',o?'true':'false'); });
      document.addEventListener('click',function(e){ if(!acc.contains(e.target)){ acc.classList.remove('open'); btn.setAttribute('aria-expanded','false'); } });
      document.addEventListener('keydown',function(e){ if(e.key==='Escape') acc.classList.remove('open'); });
      // En el perfil, las secciones se abren sin recargar.
      acc.querySelectorAll('a[data-sec]').forEach(function(a){
        a.addEventListener('click',function(e){
          if(file==='perfil.html' && typeof window.irATab==='function'){
            e.preventDefault(); acc.classList.remove('open');
            try{ window.irATab(Number(a.getAttribute('data-sec'))); window.scrollTo(0,0); }catch(_){ location.href=a.href; }
          }
        });
      });
      acc.querySelector('[data-salir]').addEventListener('click',function(){
        ['sb_token','sb_refresh','trama_panel_camp'].forEach(function(k){ try{ localStorage.removeItem(k); }catch(_){} });
        location.reload();
      });
    }
    bajarEncabezados();
  }

  // Los encabezados fijos o pegajosos de cada página pasan a ubicarse debajo de la franja.
  function bajarEncabezados(){
    var els=document.querySelectorAll('nav, header, .nav, .topbar');
    for(var i=0;i<els.length;i++){
      var el=els[i]; if(el.closest('.tn-bar')) continue;
      var cs=getComputedStyle(el);
      if((cs.position==='fixed'||cs.position==='sticky') && parseFloat(cs.top)===0 && !el.dataset.tnTop){
        el.dataset.tnTop='1'; el.style.top=H+'px';
      }
    }
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',build); else build();
  // Encabezados que la página arma después (por ejemplo, Gestión de cuentas).
  window.addEventListener('load',bajarEncabezados);
  var tnPend=false;
  try{ new MutationObserver(function(){ if(tnPend) return; tnPend=true; setTimeout(function(){ tnPend=false; bajarEncabezados(); },150); }).observe(document.documentElement,{childList:true,subtree:true}); }catch(_){}
})();
