/* Local preferences; no account, no network. Never hide methods or data. */
const InterfaceMode=(()=>{
 const modes=['simple','analytical','professional'];
 const descriptions={simple:'Основные задачи, открытые подсказки и компактное меню.',analytical:'Расширенные инструменты рабочих пространств; подсказки остаются доступными.',professional:'Полный каталог, плотные таблицы и сворачиваемые пояснения.'};
 function normalize(value){return modes.includes(value)?value:'simple'}
 function preference(url,stored){return normalize(modes.includes(url)?url:stored)}
 function disclosure(mode,workspace=false){return mode==='professional'||(mode==='analytical'&&workspace)}
 function description(mode){return descriptions[normalize(mode)]}
 function matches(text,category,q,c){const norm=x=>String(x??'').toLowerCase().replaceAll('ё','е').trim();return (!c||category===c)&&norm(q).split(/\s+/).filter(Boolean).every(w=>norm(text).includes(w))}
 function filterTools(items,q){return items.map(item=>matches(typeof item==='string'?item:[item?.text,item?.terms].join(' '),'',q,''))}
 // Search always covers the entire catalogue, regardless of the initial compact view.
 function hubVisibility(items,q,expanded){const matches=filterTools(items,q);return matches.map((ok,i)=>ok&&(expanded||String(q??'').trim()!==''||i<3))}
 function theme(value){return ['light','dark','system'].includes(value)?value:'light'}
 function effectiveTheme(value,systemDark){const m=theme(value);return m==='system'?(systemDark?'dark':'light'):m}
 function snapshot(value){return /^[a-f0-9]{40}$/i.test(String(value??''))?String(value):''}
 return {normalize,preference,disclosure,description,matches,filterTools,hubVisibility,theme,effectiveTheme,snapshot}
})();
if(typeof module!=='undefined')module.exports=InterfaceMode;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
 const select=document.getElementById('view-mode'),key='economic-interface-mode';
 let stored;try{stored=localStorage.getItem(key)}catch{}
 const mode=InterfaceMode.preference(new URLSearchParams(location.search).get('view'),stored);
 function apply(value,remember=false){
  const m=InterfaceMode.normalize(value);document.documentElement.dataset.view=m;if(select)select.value=m;
  for(const details of document.querySelectorAll('.section-more'))details.open=InterfaceMode.disclosure(m,!!details.closest('.iv-workspace-card'));
  for(const details of document.querySelectorAll('.v-task-guide details'))details.open=m!=='professional';
  for(const label of document.querySelectorAll('[data-view-description]'))label.textContent=InterfaceMode.description(m);
  document.dispatchEvent(new CustomEvent('economic:view-change',{detail:{mode:m}}));
  if(remember){try{localStorage.setItem(key,m)}catch{}const u=new URL(location.href);u.searchParams.delete('view');history.replaceState(null,'',u)}
 }
 apply(mode);if(select)select.onchange=()=>apply(select.value,true);
 const themeSelect=document.getElementById('theme-mode'),themeKey='economic-visual-theme-v1',media=window.matchMedia('(prefers-color-scheme: dark)');let themeStored;try{themeStored=localStorage.getItem(themeKey)}catch{}
 let chosen=InterfaceMode.theme(themeStored);function drawTheme(){document.documentElement.dataset.theme=InterfaceMode.effectiveTheme(chosen,media.matches);if(themeSelect)themeSelect.value=chosen}
 drawTheme();if(themeSelect)themeSelect.onchange=()=>{chosen=InterfaceMode.theme(themeSelect.value);try{localStorage.setItem(themeKey,chosen)}catch{}drawTheme()};media.addEventListener?.('change',()=>{if(chosen==='system')drawTheme()});
 const nav=document.getElementById('primary-navigation'),navToggle=document.getElementById('mobile-nav-toggle');
 if(nav&&navToggle){
  const narrow=window.matchMedia('(max-width: 600px)');
  let open=false;
  const catalogue=nav.querySelector('.public-nav-more');
  function drawNav(){
   navToggle.hidden=!narrow.matches;
   nav.hidden=narrow.matches&&!open;
   navToggle.setAttribute('aria-expanded',String(narrow.matches&&open));
   navToggle.textContent=open?'Свернуть разделы':'Все разделы сайта';
  }
  navToggle.addEventListener('click',()=>{
   open=!open;
   // On a phone the first menu tap reveals all section destinations.
   if(narrow.matches&&catalogue)catalogue.open=open;
   drawNav()
  });
  nav.addEventListener('keydown',e=>{if(e.key==='Escape'&&narrow.matches&&open){open=false;if(catalogue)catalogue.open=false;drawNav();navToggle.focus()}});
  narrow.addEventListener?.('change',()=>{if(narrow.matches&&nav.contains(document.activeElement))navToggle.focus();open=false;if(catalogue)catalogue.open=false;drawNav()});
  drawNav();
 }
 const headerSearch=document.getElementById('header-tool-search'),headerQuery=document.getElementById('header-tool-query'),headerSnapshot=document.getElementById('header-tool-snapshot');
 if(headerSearch&&headerQuery&&headerSnapshot){
  headerSearch.addEventListener('submit',e=>{
   headerQuery.value=headerQuery.value.trim();
   if(!headerQuery.value){e.preventDefault();headerQuery.focus();headerQuery.reportValidity();return}
   const value=InterfaceMode.snapshot(new URLSearchParams(location.search).get('snapshot'));
   headerSnapshot.value=value;headerSnapshot.disabled=!value;
  });
 }
 const examples=document.getElementById('gea-quick-start'),question=document.getElementById('gea-question');
 if(examples&&question){
  for(const button of examples.querySelectorAll('button[data-gea-example]')){
   button.addEventListener('click',()=>{
    if(question.disabled)return;
    const mode=[...document.querySelectorAll('.gea-chat-toolbar select')].find(s=>[...s.options].some(o=>o.value==='auto'));
    if(mode&&!mode.disabled){mode.value='auto';mode.dispatchEvent(new Event('change',{bubbles:true}));}
    question.value=button.dataset.geaExample;
    question.dispatchEvent(new Event('input',{bubbles:true}));
    examples.open=false;question.focus();
   });
  }
 }
 const hub=document.getElementById('hub-query');
 if(hub){
  const cards=[...document.querySelectorAll('#hub-tools article')],status=document.getElementById('hub-status');
  const items=cards.map(c=>({text:c.textContent,terms:c.dataset.taskTerms||''}));
  let expanded=document.documentElement.dataset.view!=='simple';
  const actions=document.createElement('div');actions.className='actions';actions.setAttribute('role','group');actions.setAttribute('aria-label','Показ инструментов раздела');
  const button=(id,label)=>{const b=document.createElement('button');b.type='button';b.id=id;b.textContent=label;actions.append(b);return b};
  const quick=button('hub-quick','Быстрый старт'),all=button('hub-all','Все инструменты ('+cards.length+')'),clear=button('hub-clear','Очистить поиск');
  status.before(actions);
  const update=()=>{
   const searching=hub.value.trim()!=='';
   const visible=InterfaceMode.hubVisibility(items,hub.value,expanded);
   cards.forEach((c,i)=>c.hidden=!visible[i]);
   const count=visible.filter(Boolean).length;
   quick.setAttribute('aria-pressed',String(!expanded&&!searching));all.setAttribute('aria-pressed',String(expanded||searching));
   clear.disabled=!searching;
   status.textContent=searching?(count?'Найдено инструментов: '+count+' из '+cards.length:'Ничего не найдено. Попробуйте другое название или задачу.'):(expanded?'Все инструменты: '+count:'Быстрый старт: '+count+' из '+cards.length+' · полный каталог доступен по кнопке выше.');
  };
  quick.onclick=()=>{hub.value='';expanded=false;update()};
  all.onclick=()=>{hub.value='';expanded=true;update()};
  clear.onclick=()=>{hub.value='';update();hub.focus()};
  hub.oninput=()=>{if(hub.value.trim())expanded=true;update()};
  document.addEventListener('economic:view-change',e=>{expanded=e.detail.mode!=='simple';update()});
  update();
 }
 const form=document.getElementById('glossary-form');if(!form)return;
 const q=document.getElementById('glossary-query'),c=document.getElementById('glossary-category'),status=document.getElementById('glossary-status'),rows=[...document.querySelectorAll('#glossary-list article')];
 function filter(){let count=0;for(const r of rows){const show=InterfaceMode.matches(r.textContent,r.dataset.category,q.value,c.value);r.hidden=!show;if(show)count++}status.textContent='Найдено терминов: '+count+' из '+rows.length}
 q.oninput=c.onchange=filter;form.onsubmit=e=>{e.preventDefault();filter()};form.onreset=()=>setTimeout(filter,0);filter()
});
