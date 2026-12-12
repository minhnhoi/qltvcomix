/* Apply the saved appearance before first paint; external script also works with the API's CSP. */
(function(){
 var mode='system';
 try{var saved=localStorage.getItem('comix-theme');if(saved==='light'||saved==='dark'||saved==='system')mode=saved;}catch(error){}
 var dark=mode==='dark'||(mode==='system'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
 var root=document.documentElement;
 root.dataset.theme=dark?'dark':'light';root.dataset.themePreference=mode;root.style.colorScheme=dark?'dark':'light';
 var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute('content',dark?'#101c18':'#f5f2eb');
})();
