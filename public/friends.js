/* Friends page: add by username, requests in/out, friends list with online dot, block list. */
(function(){
'use strict';
if(window.__ixFriends) return; window.__ixFriends=true;
var F=null, busy=false, msg='', msgErr=false;
function $(i){ return document.getElementById(i); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function signed(){ try{ return !!(state.account&&state.account.id); }catch(e){ return false; } }
function say(t,err){ msg=t||''; msgErr=!!err; try{ if(t&&typeof toast==='function') toast(t,!!err); }catch(e){} }
function api(path,body){
  var o={credentials:'same-origin'}; if(body){ o.method='POST'; o.headers={'Content-Type':'application/json'}; o.body=JSON.stringify(body); }
  return fetch(path,o).then(function(r){ return r.json().catch(function(){ return {}; }).then(function(d){ if(!r.ok) throw new Error(d.error||'Something went wrong.'); return d; }); });
}
function ensureView(){
  if($('view-friends')) return;
  var main=document.querySelector('main.main'); if(!main) return;
  var sec=document.createElement('section'); sec.className='view'; sec.id='view-friends'; sec.innerHTML='<div id="fr-root"></div>';
  var views=main.querySelectorAll(':scope > .view'), last=views[views.length-1]; if(last&&last.parentNode===main) main.insertBefore(sec,last.nextSibling); else main.appendChild(sec);
  var anchor=document.querySelector('.nav-btn[data-view="canvas"]')||document.querySelector('.nav-btn[data-view="live"]');
  if(anchor&&!document.querySelector('.nav-btn[data-view="friends"]')){ var b=document.createElement('button'); b.className='nav-btn'; b.setAttribute('data-view','friends'); b.innerHTML='<span>👥</span><span>Friends</span><span class="fr-badge" id="fr-badge" hidden></span>'; anchor.parentNode.insertBefore(b,anchor.nextSibling); }
  try{ ACCOUNT_REQUIRED_VIEWS.add('friends'); }catch(e){}
}
function badge(n){ var b=$('fr-badge'); if(!b) return; b.textContent=n>9?'9+':String(n); b.hidden=!n; }
function link(){ return F&&F.code?location.origin+'/?friend='+F.code:''; }
function codeCard(){ if(!F||!F.code) return ''; var c=F.code.slice(0,4)+'-'+F.code.slice(4);
  return '<div class="fr-card"><h3>Your friend code</h3><div class="fr-code"><b id="fr-code">'+esc(c)+'</b><button type="button" class="btn btn-sm btn-primary" data-fr-copy="code">Copy code</button><button type="button" class="btn btn-sm" data-fr-copy="link">Copy invite link</button><button type="button" class="btn btn-sm btn-ghost" data-fr="newcode" data-id="">Make a new code</button></div><p class="fr-fine">Share this only with people you know. Anyone who uses it sends you a request; nobody is added until you accept. Make a new code to turn off old links.</p>'+
  '<form class="fr-add" id="fr-codeform"><input id="fr-codein" type="text" maxlength="12" autocomplete="off" autocapitalize="characters" placeholder="Got a friend code? Enter it" aria-label="Friend code"><button class="btn" type="submit"'+(busy?' disabled':'')+'>Use code</button></form></div>'; }
function row(p,btns,sub){ return '<div class="fr-row"><span class="fr-av">'+esc((p.name||'?').charAt(0).toUpperCase())+(p.online?'<i class="fr-dot" title="Online"></i>':'')+'</span><span class="fr-nm">'+esc(p.name)+(p.badge?' <em>'+esc(p.badge)+'</em>':'')+(sub?'<small>'+sub+'</small>':'')+'</span><span class="fr-btns">'+btns+'</span></div>'; }
function btn(a,id,label,cls){ return '<button type="button" class="btn btn-sm '+(cls||'btn-ghost')+'" data-fr="'+a+'" data-id="'+esc(id)+'">'+label+'</button>'; }
function render(){
  ensureView(); var root=$('fr-root'); if(!root) return;
  var h='<div class="fr-head"><h2>👥 Friends</h2><p>Add classmates by their Index username. Only usernames are shown, never real names or emails.</p></div>';
  h+='<form class="fr-add" id="fr-form"><input id="fr-user" type="text" maxlength="40" autocomplete="off" autocapitalize="off" placeholder="Friend\'s username" aria-label="Friend\'s username"><button class="btn btn-primary" type="submit"'+(busy?' disabled':'')+'>Send request</button></form>';
  if(msg) h+='<div class="fr-msg'+(msgErr?' err':'')+'">'+esc(msg)+'</div>';
  if(!F){ root.innerHTML=h+'<div class="fr-card">Loading…</div>'; return; }
  h+=codeCard();
  if(F.incoming.length) h+='<div class="fr-card"><h3>Friend requests <span class="fr-n">'+F.incoming.length+'</span></h3>'+F.incoming.map(function(p){ return row(p,btn('accept',p.id,'Accept','btn-primary')+btn('decline',p.id,'Decline')+btn('block',p.id,'Block')); }).join('')+'</div>';
  h+='<div class="fr-card"><h3>Your friends <span class="fr-n">'+F.friends.length+'/'+F.limits.friends+'</span></h3>'+(F.friends.length?F.friends.map(function(p){ return row(p,btn('remove',p.id,'Remove'),p.online?'Online now':''); }).join(''):'<p class="fr-empty">No friends yet. Send a request using a classmate\'s username above.</p>')+'</div>';
  if(F.outgoing.length) h+='<div class="fr-card"><h3>Sent requests</h3>'+F.outgoing.map(function(p){ return row(p,btn('cancel',p.id,'Cancel'),'Waiting for a reply'); }).join('')+'</div>';
  if(F.blocked.length) h+='<div class="fr-card"><h3>Blocked</h3>'+F.blocked.map(function(p){ return row(p,btn('unblock',p.id,'Unblock')); }).join('')+'</div>';
  h+='<p class="fr-fine">Only students you add can see you as a friend. Block anyone who bothers you. To report bad behavior, use Contact in the footer.</p>';
  var keep=$('fr-user')&&$('fr-user').value, k2=$('fr-codein')&&$('fr-codein').value; root.innerHTML=h; if(keep&&$('fr-user')) $('fr-user').value=keep; if(k2&&$('fr-codein')) $('fr-codein').value=k2;
}
function load(){
  if(!signed()) return Promise.resolve();
  return api('/api/friends').then(function(d){ F=d; badge(d.incoming.length); if(state.view==='friends') render(); }).catch(function(){});
}
function post(a,body){
  if(busy) return; busy=true;
  api('/api/friends/'+a,body).then(function(d){ F=d; badge(d.incoming.length); say(d.message,false); var u=$('fr-user'); if(u&&a==='request') u.value=''; }).catch(function(e){ say(e.message,true); }).then(function(){ busy=false; render(); });
}
document.addEventListener('submit',function(e){ if(e.target&&e.target.id==='fr-form'){ e.preventDefault(); var v=($('fr-user').value||'').trim(); if(!v){ say('Enter a username.',true); render(); return; } post('request',{username:v}); } });
document.addEventListener('submit',function(e){ if(e.target&&e.target.id==='fr-codeform'){ e.preventDefault(); var v=($('fr-codein').value||'').trim(); if(!v){ say('Enter a code.',true); render(); return; } $('fr-codein').value=''; post('request',{code:v}); } });
function copy(t,ok){ try{ navigator.clipboard.writeText(t).then(function(){ say(ok,false); render(); },function(){ prompt('Copy this:',t); }); }catch(e){ prompt('Copy this:',t); } }
document.addEventListener('click',function(e){ var c=e.target&&e.target.closest&&e.target.closest('[data-fr-copy]'); if(!c) return; if(c.getAttribute('data-fr-copy')==='code') copy(F.code,'Code copied.'); else copy(link(),'Invite link copied.'); });
document.addEventListener('click',function(e){
  var t=e.target&&e.target.closest&&e.target.closest('[data-fr]'); if(!t) return; var a=t.getAttribute('data-fr'), id=t.getAttribute('data-id');
  if(a==='block'&&!confirm('Block this student? They will be removed from your friends and can’t send you requests.')) return;
  if(a==='newcode'&&!confirm('Make a new code? Your old code and invite link will stop working.')) return;
  if(a==='remove'&&!confirm('Remove this friend?')) return;
  post(a,{id:id});
});
var sw=window.switchView; window.switchView=function(v){ var r=sw.apply(this,arguments); if(v==='friends'&&state.view==='friends'){ msg=''; render(); load(); } return r; };
var PK='index-friend-pending';
function grab(){ try{ var p=new URLSearchParams(location.search), c=p.get('friend'); if(c){ localStorage.setItem(PK,c.slice(0,16)); p.delete('friend'); var q=p.toString(); history.replaceState(null,'',location.pathname+(q?'?'+q:'')+location.hash); } }catch(e){} }
function usePending(){ var c=null; try{ c=localStorage.getItem(PK); }catch(e){} if(!c||!signed()) return; try{ localStorage.removeItem(PK); }catch(e){}
  api('/api/friends/request',{code:c}).then(function(d){ F=d; badge(d.incoming.length); say(d.message,false); }).catch(function(e){ say(e.message,true); }).then(function(){ try{ switchView('friends'); }catch(x){} }); }
grab();
function boot(){ ensureView(); load().then(usePending); }
var tries=0, iv=setInterval(function(){ if(document.querySelector('main.main')&&document.querySelector('.nav-btn[data-view="live"]')){ clearInterval(iv); boot(); } else if(++tries>40) clearInterval(iv); },400);
var wait=0; setInterval(function(){ if(document.hidden) return; wait++; if(!F||wait%10===0) load().then(usePending); },3000);
window.IXFriends={reload:load};
})();
