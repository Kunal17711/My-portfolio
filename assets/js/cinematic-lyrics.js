// Loaded only after music consent and approved cue data. The two text nodes
// live in screen space, outside the transformed project canvas.
export function compositionFor(text, ordinal) {
    const words=text.trim().split(/\s+/);
    if(words.length<=2 && text.length<=10 && ordinal%11===7)return 'editorial';
    if(words.length===1 && text.length>8)return 'full';
    if(words.length>3 || text.length>26)return 'full';
    return ['center','left','right','center','full','left','right'][ordinal%7];
}

export async function createCinematicLyrics({document:doc=globalThis.document,window:win=globalThis.window}={}) {
    const screen=doc.getElementById('screen'),viewport=doc.getElementById('viewport');
    if(!screen || !viewport)return null;
    const stylesheet=doc.createElement('link');stylesheet.rel='stylesheet';stylesheet.href='/cinematic-lyrics.css';
    const loaded=new Promise((resolve,reject)=>{stylesheet.onload=resolve;stylesheet.onerror=()=>reject(new Error('Lyrics styles unavailable'));});
    doc.head.append(stylesheet);
    try{await loaded;}catch{stylesheet.remove();return null;}
    const layer=doc.createElement('div');layer.id='cinematicLyricsLayer';layer.className='cinematic-lyrics-layer';layer.hidden=true;layer.setAttribute('aria-hidden','true');
    const words=[0,1].map(index=>{
        const node=doc.createElement('span');node.className='cinematic-lyrics-word';node.id=index?'cinematicLyricsOutgoing':'cinematicLyricsCurrent';
        node.append(doc.createTextNode(''));layer.append(node);return node;
    });
    // Existing scene: pointer illumination z=2; CRT textures z=20–23;
    // branding/navigation z=30/35; music z=46; the AI root is outside at z=180.
    // Lyrics use z=3 and the whole project viewport z=4, so transformed cards
    // and the video necessarily occlude every lyric composition.
    screen.insertBefore(layer,viewport);
    let front=0,key='',disposed=false,fontTimer;
    const reduced=win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The font is local and this entire stylesheet/font path is consent-gated.
    try{await Promise.race([doc.fonts.load('160px "CinematicDisplay"'),new Promise(resolve=>{fontTimer=setTimeout(resolve,1800);})]);}catch{}finally{clearTimeout(fontTimer);}
    function hide() {
        if(layer.hidden && !key)return;
        key='';layer.hidden=true;
        for(const node of words){node.classList.remove('is-active','is-outgoing');node.firstChild.data='';}
    }
    function leave(){
        if(!key)return;key='';
        const node=words[front];node.style.setProperty('--lyric-transition','250ms');node.classList.remove('is-active');node.classList.add('is-outgoing');
    }
    function show(cue, seconds, trackIndex) {
        if(disposed)return;
        const nextKey=trackIndex+':'+cue.ordinal;
        if(nextKey===key)return;
        key=nextKey;
        const interval=Math.max(.08,cue.end-Math.max(cue.start,seconds));
        const enter=reduced?0:Math.min(400,interval*350),exit=reduced?0:Math.min(300,interval*250);
        const outgoing=words[front];outgoing.style.setProperty('--lyric-transition',exit+'ms');outgoing.classList.remove('is-active');outgoing.classList.add('is-outgoing');
        front=1-front;const incoming=words[front];
        incoming.className='cinematic-lyrics-word composition-'+compositionFor(cue.text,cue.ordinal+trackIndex*5)+(cue.wordTimed?'':' is-line');
        incoming.style.setProperty('--lyric-transition',enter+'ms');incoming.firstChild.data=cue.text;
        layer.hidden=false;incoming.classList.add('is-active');
        layer.dataset.track=String(trackIndex+1);layer.dataset.cue=String(cue.ordinal);layer.dataset.timing=cue.wordTimed?'asr-word':'line';
    }
    return Object.freeze({show,hide,leave,dispose(){if(disposed)return;hide();disposed=true;clearTimeout(fontTimer);layer.remove();stylesheet.remove();}});
}
