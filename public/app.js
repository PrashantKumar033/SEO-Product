'use strict';
document.querySelectorAll('.mobile-menu').forEach(btn=>btn.addEventListener('click',()=>{const el=btn.classList.contains('app-menu')?document.querySelector('.sidebar'):document.querySelector('.mobile-nav');const open=btn.getAttribute('aria-expanded')==='true';btn.setAttribute('aria-expanded',String(!open));if(el.classList.contains('sidebar'))el.classList.toggle('open',!open);else el.hidden=open;}));
document.querySelectorAll('[data-auto-submit]').forEach(el=>el.addEventListener('change',()=>el.form.requestSubmit()));
document.addEventListener('click',e=>document.querySelectorAll('.switcher[open]').forEach(d=>{if(!d.contains(e.target))d.open=false}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.switcher[open]').forEach(d=>d.open=false)});
if('IntersectionObserver' in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const observer=new IntersectionObserver(entries=>entries.forEach(x=>{if(x.isIntersecting){x.target.classList.add('visible');observer.unobserve(x.target)}}),{threshold:.08});document.querySelectorAll('.reveal').forEach(el=>{el.classList.add('animate');observer.observe(el)})}
document.querySelectorAll('[data-project-select]').forEach(el=>el.addEventListener('change',()=>{if(/^\/app\/(audit|visibility)\/projects\/[a-f0-9-]+\/overview$/.test(el.value))location.assign(el.value)}));
