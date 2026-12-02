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
    let audioContext=null,keyBuffer=null,keyFilter=null,keyGain=null,soundStopped=false;
    const activeKeys=new Set();
    // Reuse the original mechanical click, without downloading a sound track.
    // Browsers that require a gesture unlock it on the first click, tap or key.
    function enableAudio(event){
        if(soundStopped || reducedMotion || phase!=='story' || document.hidden || event?.key==='Escape')return;
        try{
            if(!audioContext){
                const AudioClass=window.AudioContext||window.webkitAudioContext;
                if(!AudioClass)return;
                audioContext=new AudioClass();
                const samples=Math.floor(audioContext.sampleRate*.035);
                keyBuffer=audioContext.createBuffer(1,samples,audioContext.sampleRate);
                const data=keyBuffer.getChannelData(0);
                for(let i=0;i<samples;i++)data[i]=(Math.random()*2-1)*Math.exp(-i/(samples*.12));
                keyFilter=audioContext.createBiquadFilter();keyFilter.type='bandpass';keyFilter.Q.value=.85;
                keyGain=audioContext.createGain();keyFilter.connect(keyGain);keyGain.connect(audioContext.destination);
            }
            if(audioContext.state==='suspended')void audioContext.resume().catch(()=>{});
        }catch{stopAudio();}
    }
    function stopKeys(){
        for(const source of activeKeys){source.onended=null;try{source.stop();}catch{}source.disconnect();}
        activeKeys.clear();
    }
    function visibility(){
        if(document.hidden){stopKeys();if(audioContext?.state==='running')void audioContext.suspend().catch(()=>{});}
        else enableAudio();
    }
    function stopAudio(){
        soundStopped=true;
        for(const type of ['pointerdown','pointerup','click','keydown'])document.removeEventListener(type,enableAudio,true);
        document.removeEventListener('visibilitychange',visibility);
        window.removeEventListener('pagehide',stopAudio);
        stopKeys();
        if(audioContext && audioContext.state!=='closed')void audioContext.close().catch(()=>{});
        keyBuffer=null;keyFilter=null;keyGain=null;
    }
    function keySound(){
        if(soundStopped || document.hidden || audioContext?.state!=='running')return;
        const source=audioContext.createBufferSource();source.buffer=keyBuffer;
        keyFilter.frequency.value=1300+Math.random()*900;keyGain.gain.value=.06+Math.random()*.025;
        source.connect(keyFilter);activeKeys.add(source);
        source.onended=()=>{source.disconnect();activeKeys.delete(source);};source.start();
    }
    for(const type of ['pointerdown','pointerup','click','keydown'])document.addEventListener(type,enableAudio,true);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',stopAudio);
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
        phase='fading';clearTimeout(timer);stopAudio();story.classList.add('is-leaving');
        timer=setTimeout(()=>{
            story.hidden=true;invitation.hidden=false;phase='invitation';no.disabled=false;ready();
            intro.setAttribute('aria-labelledby','kbIntroQuestion');intro.removeAttribute('aria-label');
        },reducedMotion?0:400);
    }
    function typeNext(){
        if(finished || phase!=='story')return;
        if(index>=original.length){stopAudio();timer=setTimeout(showInvitation,1500);return;}
        const character=original[index++];text.appendData(character);
        if(character.trim())keySound();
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
        else {enableAudio();timer=setTimeout(typeNext,120);}
    }
    function escape(event){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(phase==='story')showInvitation();else if(phase==='invitation')void finish(false);}}
    yes.addEventListener('click',()=>finish(true));no.addEventListener('click',()=>finish(false));
    document.addEventListener('keydown',escape,true);
    void startStory();
})();
