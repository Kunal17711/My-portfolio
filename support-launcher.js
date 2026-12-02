(() => {
    'use strict';
    const screen=document.getElementById('screen'),launcher=document.getElementById('kbCoffeeLauncher');if(!screen||!launcher)return;
    let host,shadow,page,loading,previousFocus,previousInert=[],positionFrame,resumeVideo=false;
    function position(){
        cancelAnimationFrame(positionFrame);positionFrame=requestAnimationFrame(()=>{
            const music=document.getElementById('kbMusicIcon');if(!music||screen.classList.contains('kb-intro-running'))return;
            const frame=screen.getBoundingClientRect(),control=music.getBoundingClientRect(),size=launcher.offsetWidth;
            if(!control.width)return;launcher.style.left=(control.x-frame.x+(control.width-size)/2)+'px';launcher.style.top=(control.bottom-frame.y+12)+'px';
        });
    }
    const observer=new ResizeObserver(position);observer.observe(screen);const introObserver=new MutationObserver(position);introObserver.observe(screen,{attributes:true,attributeFilter:['class']});position();
    async function prepare(){
        if(loading)return loading;
        loading=(async()=>{
            const [response,module]=await Promise.all([fetch('/support/',{credentials:'same-origin'}),import('/assets/js/support-page.js')]);
            if(!response.ok)throw new Error('Support page could not load.');
            const doc=new DOMParser().parseFromString(await response.text(),'text/html'),content=doc.querySelector('#supportExperience'),css=doc.querySelector('#supportStylesheet');
            if(!content||!css)throw new Error('Support page is unavailable.');
            host=document.createElement('section');host.id='kbSupportPage';host.hidden=true;host.setAttribute('aria-label','Support Kunal Builds');
            shadow=host.attachShadow({mode:'open'});const style=document.createElement('link');style.rel='stylesheet';style.href=new URL(css.getAttribute('href'),location.origin+'/support/').href;
            const ready=new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=reject;});shadow.append(style,document.importNode(content,true));document.body.append(host);await ready;
            page=module.createSupportPage(shadow.querySelector('#supportExperience'),{onBack:()=>window.KB_NAVIGATE('/')});
        })().catch(error=>{host?.remove();host=undefined;loading=undefined;throw error;});return loading;
    }
    async function open(){
        try{await prepare();}catch{location.assign('/support/');return;}
        if(!host.hidden)return;previousFocus=document.activeElement;
        previousInert=[...document.body.children].filter(node=>node!==host&&node.tagName!=='SCRIPT').map(node=>[node,node.inert]);
        for(const[node]of previousInert)node.inert=true;
        screen.classList.add('kb-content-inactive');document.documentElement.classList.add('kb-support-active');host.hidden=false;host.scrollTop=0;
        const video=document.getElementById('kbPortfolioVideo');resumeVideo=Boolean(video&&!video.paused);video?.pause();document.title='Buy Me a Coffee | Support Kunal Builds';shadow.querySelector('#back').focus({preventScroll:true});void page.activate();
    }
    function close(){
        if(!host||host.hidden)return;page.deactivate();host.hidden=true;
        for(const[node,inert]of previousInert)node.inert=inert;previousInert=[];
        screen.classList.remove('kb-content-inactive');document.documentElement.classList.remove('kb-support-active');document.title='Kunal Builds | Web and App Developer Portfolio';previousFocus?.focus({preventScroll:true});
        if(resumeVideo&&!document.hidden)void document.getElementById('kbPortfolioVideo')?.play().catch(()=>{});
    }
    window.KB_SUPPORT=Object.freeze({open,close});
})();
