(() => {
    'use strict';
    const screen=document.getElementById('screen'),intro=document.getElementById('kbIntroScreen');
    if(!screen || !intro)return;
    const yes=document.getElementById('kbIntroYes'),no=document.getElementById('kbIntroNo');
    const message=document.getElementById('kbIntroMessage'),transition=document.getElementById('kbTransition');
    const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const story=intro.querySelector('.kb-intro-story'),invitation=intro.querySelector('.kb-intro-invitation');
    const paragraph=document.getElementById('kbIntroText'),text=paragraph.firstChild;
    const original=['Hi, I am Kunal.','Also known as Kunal Builds.','','I build digital products, explore technology and turn curiosity into creation.','','Welcome to my portfolio.'].join('\n');
    let finished=false,phase='story',timer,index=text.length;
    function ready(){if(phase==='invitation')yes.disabled=false;}
    if(window.KB_MUSIC)ready();else window.addEventListener('kb:music-ready',ready,{once:true});
    async function finish(withMusic) {
        if(finished || phase!=='invitation')return;finished=true;clearTimeout(timer);yes.disabled=true;no.disabled=true;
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
    function showInvitation(){
        if(finished || phase!=='story')return;
        phase='fading';clearTimeout(timer);story.classList.add('is-leaving');
        timer=setTimeout(()=>{
            story.hidden=true;invitation.hidden=false;phase='invitation';no.disabled=false;ready();
            intro.setAttribute('aria-labelledby','kbIntroQuestion');intro.removeAttribute('aria-label');
        },reducedMotion?0:400);
    }
    function typeNext(){
        if(finished || phase!=='story')return;
        if(index>=original.length){timer=setTimeout(showInvitation,1500);return;}
        const character=original[index++];text.appendData(character);
        const delay=character==='\n'?260:character==='.'?230:character===','?140:character===' '?38:32;
        timer=setTimeout(typeNext,delay);
    }
    async function startStory(){
        let fontTimer;
        try{await Promise.race([document.fonts.load('24px "VT323"'),new Promise(resolve=>{fontTimer=setTimeout(resolve,1000);})]);}catch{}finally{clearTimeout(fontTimer);}
        if(phase!=='story')return;
        // One measurement reserves the complete paragraph; individual typed
        // characters only mutate its existing Text node.
        const measure=paragraph.cloneNode(false);measure.removeAttribute('id');measure.className='kb-intro-measure';
        measure.textContent=original;story.append(measure);paragraph.style.minHeight=measure.getBoundingClientRect().height+'px';measure.remove();
        if(reducedMotion){text.data=original;timer=setTimeout(showInvitation,5000);}
        else timer=setTimeout(typeNext,120);
    }
    function escape(event){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(phase==='story')showInvitation();else if(phase==='invitation')void finish(false);}}
    yes.addEventListener('click',()=>finish(true));no.addEventListener('click',()=>finish(false));
    document.addEventListener('keydown',escape,true);
    void startStory();
})();
