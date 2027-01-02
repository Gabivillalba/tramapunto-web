// TRAMA. LABS — desbloqueo aparte (pago único por MercadoPago).
// window.labsComprar(producto, boton): pide la preferencia al servidor y
// redirige al checkout. El precio lo pone el servidor, nunca el navegador.
(function(){
  function token(){ try{ return localStorage.getItem('sb_token'); }catch(e){ return null; } }
  window.labsPrecio=function(n){ return '$'+Number(n||0).toLocaleString('es-AR'); };
  window.labsComprar=async function(producto, btn){
    const t=token();
    if(!t){ location.href='/perfil.html?next='+encodeURIComponent(location.pathname+location.search); return; }
    const prev=btn?btn.textContent:'';
    if(btn){ btn.disabled=true; btn.textContent='Redirigiendo…'; }
    try{
      const r=await fetch('/api/crear-preferencia',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+t},body:JSON.stringify({accion:'labs_comprar',producto})});
      const d=await r.json().catch(()=>({}));
      if(d&&d.yaComprado){ location.reload(); return; }
      if(d&&d.init_point){ location.href=d.init_point; return; }
      if(r.status===402){ location.href='/tramalabs.html#precio'; return; }
      alert((d&&d.error)||'No se pudo iniciar el pago. Probá de nuevo.');
    }catch(e){ alert('No se pudo iniciar el pago. Probá de nuevo.'); }
    if(btn){ btn.disabled=false; btn.textContent=prev; }
  };
})();
