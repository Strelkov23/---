/* Open a collapsed calculation when the user follows its in-page link. */
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
 const nav=document.querySelector('.rm-quick-nav');if(!nav)return;
 function reveal(){
  let id;try{id=decodeURIComponent(location.hash.slice(1))}catch{return}
  const section=document.getElementById(id);
  if(!section)return;
  const details=section.querySelector(':scope > details');
  if(details)details.open=true;
  const enclosing=section.closest('details');if(enclosing)enclosing.open=true;
 }
 nav.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]');if(!a)return;
  const section=document.getElementById(a.getAttribute('href').slice(1)),details=section?.querySelector(':scope > details');if(details)details.open=true;
 });
 window.addEventListener('hashchange',reveal);reveal();
});
