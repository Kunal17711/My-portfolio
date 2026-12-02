// Reuse the existing standalone contact content inside the persistent shell.
// A shadow root keeps its stylesheet from changing the approved CRT homepage.
(() => {
    'use strict';
    const screen=document.getElementById('screen');if(!screen)return;
    let host,shadow,loading,previousInert=[],previousFocus;
    async function prepare() {
        if(loading)return loading;
        loading=(async()=>{
            const response=await fetch('/contact/',{credentials:'same-origin'});
            if(!response.ok)throw new Error('Contact page could not load');
            const parsed=new DOMParser().parseFromString(await response.text(),'text/html');
            const main=parsed.querySelector('main.static-page'),stylesheet=parsed.querySelector('link[rel="stylesheet"]');
            if(!main || !stylesheet)throw new Error('Contact page is unavailable');
            main.querySelectorAll('script,iframe,object,embed').forEach(node=>node.remove());
            host=document.createElement('section');host.id='kbContactPage';host.hidden=true;
            host.setAttribute('aria-label','Contact Kunal Builds');
            shadow=host.attachShadow({mode:'open'});
            const style=document.createElement('style');style.textContent=':host{position:absolute;inset:0;z-index:145;overflow:auto;overscroll-behavior:contain;touch-action:pan-x pan-y pinch-zoom;background:#02040b;color:#f3f5ff;font-family:Outfit,Arial,sans-serif}:host([hidden]){display:none}';
            const link=document.createElement('link');link.rel='stylesheet';link.href=new URL(stylesheet.getAttribute('href'),location.origin+'/contact/').href;
            shadow.append(style,link,document.importNode(main,true));screen.append(host);
            shadow.addEventListener('click',event=>{
                const anchor=event.target.closest('a[href]');
                if(!anchor || event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)return;
                const url=new URL(anchor.href);
                if(url.origin===location.origin){event.preventDefault();window.KB_NAVIGATE(url.pathname+url.hash);}
            });
        })().catch(error=>{loading=undefined;throw error;});
        return loading;
    }
    async function open() {
        await prepare();if(!host.hidden)return;
        previousFocus=document.activeElement;
        previousInert=[...screen.children].filter(node=>node!==host).map(node=>[node,node.inert]);
        for(const [node]of previousInert)node.inert=true;
        screen.classList.add('kb-content-inactive');host.hidden=false;host.scrollTop=0;
        shadow.querySelector('nav a').focus({preventScroll:true});
    }
    function close() {
        if(!host || host.hidden)return;
        host.hidden=true;for(const [node,inert]of previousInert)node.inert=inert;
        previousInert=[];screen.classList.remove('kb-content-inactive');previousFocus?.focus({preventScroll:true});
    }
    window.KB_CONTACT_PAGE=Object.freeze({open,close});
})();
