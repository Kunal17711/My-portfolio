(() => {
    'use strict';
    const screen=document.getElementById('screen'),intro=document.getElementById('kbIntroScreen');
    if(!screen || !intro)return;
    const yes=document.getElementById('kbIntroYes'),no=document.getElementById('kbIntroNo');
    const message=document.getElementById('kbIntroMessage'),transition=document.getElementById('kbTransition');
    const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
    let finished=false;
    function ready(){yes.disabled=false;}
    if(window.KB_MUSIC)ready();else window.addEventListener('kb:music-ready',ready,{once:true});
    async function finish(withMusic) {
        if(finished)return;finished=true;yes.disabled=true;no.disabled=true;
        // The play invocation stays in the trusted click, before awaiting UI.
        if(withMusic)void window.KB_MUSIC?.play();else window.KB_MUSIC?.disable();
        try{await window.KB_SITE_READY;}catch{
            message.textContent='Portfolio resources could not load. Please refresh to try again.';
            return;
        }
        document.removeEventListener('keydown',escape,true);
        intro.classList.add('kb-intro-exit');
        if(!reducedMotion)transition.classList.add('running');
        setTimeout(()=>{
            screen.classList.remove('kb-intro-running');screen.classList.add('kb-portfolio-reveal');intro.remove();
            setTimeout(()=>{transition.remove();screen.classList.remove('kb-portfolio-reveal');},1500);
        },reducedMotion?0:450);
    }
    function escape(event){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();void finish(false);}}
    yes.addEventListener('click',()=>finish(true));no.addEventListener('click',()=>finish(false));
    document.addEventListener('keydown',escape,true);
})();
