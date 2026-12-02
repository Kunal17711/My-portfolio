// Consent-loaded native kinetics: two phrase containers, <=12 pieces each,
// three CSS dots. No audio analysis or independent playback clock lives here.
export const PRESETS=Object.freeze(['cinematic-impact','outline','echo','sliced','vertical','mixed-scale','extended','skewed','gradient','editorial','character-reveal','masked-reveal']);
const WIDTHS={A:.778,B:.778,C:.778,D:.778,E:.722,F:.667,G:.833,H:.833,I:.389,J:.667,K:.833,L:.667,M:.944,N:.833,O:.833,P:.722,Q:.833,R:.778,S:.722,T:.722,U:.833,V:.778,W:1,X:.778,Y:.778,Z:.722," ":.333,"'":.278,',':.333,'.':.333,'!':.333,'?':.611,'-':.333};
export function textWidth(text){return [...text.toUpperCase()].reduce((sum,char)=>sum+(WIDTHS[char]??.667)-.025,0);}
export function compositionFor(text,ordinal){return text.length>23?'full':['center','left','right','full','left','center','right'][ordinal%7];}

// Actual cue duration, words, offline mix energy, section, prior effect,
// viewport and measured quality choose the design. No guessed beats/emotions.
export function choreographyFor(cue,{previous='',width=1366,height=768,quality='high',reduced=false,track=0}={}){
    const duration=cue.end-cue.start,words=cue.text.trim().split(/\s+/),short=words.length===1&&cue.text.length<=9;
    let allowed;
    if(reduced||quality==='low')allowed=['gradient','cinematic-impact'];
    else if(duration<.55)allowed=['gradient','extended'];
    else allowed=PRESETS.filter(name=>{
        if(name==='vertical')return short&&height>width*.4&&duration>.85;
        if(name==='character-reveal')return short&&cue.wordTimed&&duration>1&&cue.text.length<=(quality==='balanced'?6:width<800?7:12);
        if(['mixed-scale','editorial'].includes(name))return words.length>=2&&words.length<=4;
        if(['echo','sliced'].includes(name))return duration>.9&&textWidth(cue.text)<19;
        return true;
    });
    const section=[...(cue.section||'')].reduce((sum,char)=>sum+char.charCodeAt(0),0);
    const offset=((cue.ordinal||0)+track*3+section+Math.floor((cue.energy??.5)*3))%allowed.length;
    let preset=allowed[offset];if(preset===previous&&allowed.length>1)preset=allowed[(offset+1)%allowed.length];
    if(short&&duration>1.1&&!reduced&&quality!=='low'){
        if(cue.ordinal%2===0&&allowed.includes('character-reveal')&&previous!=='character-reveal')preset='character-reveal';
        else if(allowed.includes('vertical')&&previous!=='vertical')preset='vertical';
    }
    if(!reduced&&quality!=='low'&&duration>1.25&&(cue.energy??0)>.78&&cue.ordinal%6===0&&previous!=='cinematic-impact')preset='cinematic-impact';
    return Object.freeze({preset,composition:preset==='vertical'?'vertical':preset==='editorial'?'editorial':compositionFor(cue.text,(cue.ordinal||0)+track*2),duration:reduced?0:Math.min(duration*550,quality==='low'?180:620),pieces:quality==='balanced'?2:3,quality,reduced});
}

// Bounded bursts: <=72 RAFs/1.2s, >=12s apart. Two poor samples lower quality;
// recovery needs four good windows and 45s. No permanent profiling frame loop.
export function createQualityGovernor({requestFrame,cancelFrame,now,onChange,initial='high'}={}){
    let quality=initial,raf=0,lastSample=-Infinity,lastChange=-Infinity,active=false,disposed=false,poor=0,good=0;const history=[];
    function sample(){
        if(disposed||active||now()-lastSample<12000)return;
        active=true;lastSample=now();const times=[];let first,last;
        function frame(time){
            if(!active||disposed)return;if(last!==undefined)times.push(time-last);first??=time;last=time;
            if(time-first<1200&&times.length<72){raf=requestFrame(frame);return;}
            active=false;raf=0;const sorted=times.slice().sort((a,b)=>a-b),base=sorted[Math.floor(sorted.length*.2)]||16.7;
            const slow=times.filter(value=>value>Math.max(26,base*1.65)).length/Math.max(1,times.length),bad=slow>.08||sorted[Math.floor(sorted.length*.95)]>32||sorted[Math.floor(sorted.length*.5)]>25;
            poor=bad?poor+1:0;good=bad?0:good+1;let next=quality;
            if(poor>=2&&now()-lastChange>24000)next=quality==='high'?'balanced':'low';
            else if(good>=4&&now()-lastChange>45000)next=quality==='low'?'balanced':'high';
            history.push({at:Math.round(now()),frames:times.length,slow:Number(slow.toFixed(3)),quality});if(history.length>12)history.shift();
            if(next!==quality){quality=next;lastChange=now();poor=good=0;onChange?.(quality);}
        }
        raf=requestFrame(frame);
    }
    function suspend(){active=false;if(raf)cancelFrame(raf);raf=0;}
    return {sample,suspend,get quality(){return quality;},diagnostics:()=>({quality,sampling:active,samples:history.slice()}),dispose(){suspend();disposed=true;}};
}

export async function createCinematicLyrics({document:doc=globalThis.document,window:win=globalThis.window,onInvalidate}={}){
    const screen=doc.getElementById('screen'),viewport=doc.getElementById('viewport');if(!screen||!viewport)return null;
    const stylesheet=doc.createElement('link');stylesheet.rel='stylesheet';stylesheet.href='/cinematic-lyrics.css';let styleTimer,fontTimer;
    const loaded=new Promise((resolve,reject)=>{stylesheet.onload=resolve;stylesheet.onerror=()=>reject(new Error('Lyrics styles unavailable'));styleTimer=setTimeout(()=>reject(new Error('Lyrics styles timed out')),6000);});
    doc.head.append(stylesheet);try{await loaded;}catch{stylesheet.remove();return null;}finally{clearTimeout(styleTimer);stylesheet.onload=stylesheet.onerror=null;}
    const layer=doc.createElement('div');layer.id='cinematicLyricsLayer';layer.className='cinematic-lyrics-layer';layer.hidden=true;layer.setAttribute('aria-hidden','true');
    const phrases=[0,1].map(index=>{const node=doc.createElement('span');node.className='cinematic-lyrics-word';node.id=index?'cinematicLyricsOutgoing':'cinematicLyricsCurrent';layer.append(node);return {node,pool:[],animations:new Set()};});
    const dots=doc.createElement('div');dots.className='kinetic-dots';dots.hidden=true;
    for(let index=0;index<3;index++){const dot=doc.createElement('span');dot.style.setProperty('--dot',String(index));dots.append(dot);}layer.append(dots);
    // Project viewport z=4 occludes lyric/dot z=3, independently of #world.
    screen.insertBefore(layer,viewport);
    let width=screen.clientWidth,height=screen.clientHeight,front=0,key='',disposed=false,previous='',lastPlanKey='',previousBeforeCue='',reduced=win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motionQuery=win.matchMedia('(prefers-reduced-motion: reduce)');
    const governor=createQualityGovernor({requestFrame:callback=>win.requestAnimationFrame(callback),cancelFrame:id=>win.cancelAnimationFrame(id),now:()=>win.performance.now(),initial:reduced?'low':'high',onChange:quality=>{layer.dataset.quality=quality;}});
    const resize=()=>{const nextWidth=screen.clientWidth,nextHeight=screen.clientHeight;if(nextWidth===width&&nextHeight===height)return;width=nextWidth;height=nextHeight;key='';onInvalidate?.();};const resizeObserver=win.ResizeObserver?new win.ResizeObserver(resize):null;resizeObserver?.observe(screen);
    try{await Promise.race([doc.fonts.load('160px "CinematicDisplay"'),new Promise(resolve=>{fontTimer=setTimeout(resolve,1800);})]);}catch{}finally{clearTimeout(fontTimer);}
    function stop(slot){for(const animation of slot.animations){animation.onfinish=null;animation.cancel();}slot.animations.clear();}
    function reset(slot){stop(slot);slot.node.className='cinematic-lyrics-word';slot.node.style.opacity='0';for(const part of slot.pool){part.hidden=true;part.firstChild.data='';}}
    function animate(slot,node,frames,options){
        if(reduced||!node.animate)return;const animation=node.animate(frames,{fill:'backwards',easing:'cubic-bezier(.16,1,.3,1)',...options});slot.animations.add(animation);
        animation.onfinish=()=>{animation.onfinish=null;animation.cancel();slot.animations.delete(animation);};
    }
    function piece(slot,index,text,className=''){
        let part=slot.pool[index];if(!part){part=doc.createElement('span');part.append(doc.createTextNode(''));slot.pool.push(part);slot.node.append(part);}
        part.hidden=false;part.className='kinetic-piece '+className;part.removeAttribute('style');part.firstChild.data=text;return part;
    }
    function hide(){key='';layer.hidden=true;dots.hidden=true;layer.dataset.state='inactive';governor.suspend();for(const slot of phrases)reset(slot);}
    function fade(slot){
        if(!slot.node.classList.contains('is-active'))return;stop(slot);slot.node.classList.remove('is-active');slot.node.classList.add('is-outgoing');slot.node.style.opacity='0';
        animate(slot,slot.node,[{opacity:.32},{opacity:0}],{duration:reduced?0:160,easing:'ease-out'});
    }
    function leave(){key='';dots.hidden=true;layer.dataset.state='vocal-gap';fade(phrases[front]);}
    function unknown(){key='';layer.hidden=true;dots.hidden=true;for(const slot of phrases)reset(slot);layer.dataset.state='unknown';}
    function identify(type,track,index){layer.dataset.state=type;layer.dataset.track=String(track+1);layer.dataset.cue=String(index);layer.dataset.quality=governor.quality;}
    function instrumental(segment,seconds,track){
        if(disposed)return;const next='dots:'+track+':'+segment.ordinal;if(next===key)return;
        for(const slot of phrases)fade(slot);key=next;layer.hidden=false;dots.hidden=false;identify('instrumental',track,segment.ordinal);if(!reduced)governor.sample();
    }
    function show(cue,seconds,track){
        if(disposed)return;const next=track+':'+cue.ordinal;if(next===key)return;key=next;dots.hidden=true;
        // Native seeking may emit waiting/playing for the same cue. Re-entry
        // must retain its distinct previous-cue context, not restyle itself.
        if(lastPlanKey!==next){previousBeforeCue=previous;lastPlanKey=next;}
        const selected=choreographyFor(cue,{previous:previousBeforeCue,width,height,quality:governor.quality,reduced,track});
        const plan={...selected,duration:Math.min(selected.duration,(cue.end-seconds)*650,seconds-cue.start>.35?140:620)};previous=plan.preset;
        fade(phrases[front]);front=1-front;const slot=phrases[front];reset(slot);const node=slot.node,text=cue.text.toUpperCase(),tokens=text.split(/\s+/),mobile=width<=800;
        // Every phrase stays on one baseline. Fit the whole line into the safe
        // width around its anchor instead of wrapping or clipping edge words.
        const anchor={left:mobile?.46:.35,right:mobile?.54:.65,editorial:mobile?.47:.43}[plan.composition]??.5;
        let available=width*Math.min(.88,2*Math.min(anchor-.055,.945-anchor))-30;
        if(plan.preset==='vertical')available=height*.74;
        const emphasis=tokens.reduce((best,token,i)=>textWidth(token)>textWidth(tokens[best])?i:best,0);
        const mixed=['mixed-scale','editorial'].includes(plan.preset);
        const fitUnits=mixed?tokens.reduce((sum,token,i)=>sum+textWidth(token)*(i===emphasis?1:.58),0)+Math.max(0,tokens.length-1)*.16:textWidth(text);
        const stretch=plan.preset==='extended'?1.12:1,preferred=Math.min(mobile?72:154,width*(mobile?.16:.085));
        const size=Math.max(10,Math.min(preferred,available/Math.max(1,fitUnits)/stretch*.96));
        node.className='cinematic-lyrics-word composition-'+plan.composition+' preset-'+plan.preset+' is-active';node.style.fontSize=size+'px';node.style.opacity='.32';
        node.style.width='max-content';node.style.whiteSpace='nowrap';node.dataset.line='single';
        if(plan.preset==='outline'||plan.preset==='echo'){
            const count=plan.preset==='outline'?2:plan.pieces;
            for(let i=0;i<count;i++){const part=piece(slot,i,text,i?'is-outline':''),offset=i*(mobile?7:13),opacity=i===0?1:plan.preset==='outline'?.85:1/(i*2.5+1);
                part.style.transform=`translate3d(${offset}px,${-offset}px,0)`;part.style.opacity=String(opacity);animate(slot,part,[{opacity:0,transform:`translate3d(${offset-24}px,${-offset+12}px,0)`},{opacity,transform:part.style.transform}],{duration:plan.duration,delay:i*45});}
        }else if(plan.preset==='sliced'){
            for(let i=0;i<plan.pieces;i++){const part=piece(slot,i,text,'is-slice');part.style.clipPath=`inset(${i*100/plan.pieces}% 0 ${(plan.pieces-i-1)*100/plan.pieces}% 0)`;
                animate(slot,part,[{opacity:0,transform:`translate3d(${(i%2?1:-1)*(mobile?25:55)}px,0,0)`},{opacity:1,transform:'translate3d(0,0,0)'}],{duration:plan.duration,delay:i*30});}
        }else if(plan.preset==='character-reveal'){
            [...text].slice(0,12).forEach((char,i)=>{const part=piece(slot,i,char,'is-character');animate(slot,part,[{opacity:0,transform:'translate3d(0,.24em,0) rotate(5deg)'},{opacity:1,transform:'translate3d(0,0,0) rotate(0deg)'}],{duration:Math.min(360,plan.duration),delay:i*Math.min(28,plan.duration/Math.max(2,text.length*2))});});
        }else if(plan.preset==='mixed-scale'||plan.preset==='editorial'){
            const emphasis=tokens.reduce((best,token,i)=>textWidth(token)>textWidth(tokens[best])?i:best,0);
            tokens.slice(0,4).forEach((token,i)=>{const part=piece(slot,i,token,'is-token'+(i===emphasis?' is-emphasis':''));part.style.setProperty('--token',String(i));animate(slot,part,[{opacity:0,transform:`translate3d(${i%2?15:-15}px,15px,0)`},{opacity:1,transform:'translate3d(0,0,0)'}],{duration:plan.duration,delay:i*40});});
        }else piece(slot,0,text);
        const rotate=plan.preset==='vertical'?-90:plan.preset==='skewed'?-5:0,rest=`translate(-50%,-50%) rotate(${rotate}deg) scaleX(${stretch})`;node.style.transform=rest;
        if(!reduced&&plan.quality==='low')animate(slot,node,[{opacity:0},{opacity:.32}],{duration:plan.duration});
        else if(!reduced){
            const scale=plan.preset==='cinematic-impact'?1.18:1.015,skew=plan.preset==='skewed'?' skewX(-9deg)':'',lift=plan.preset==='masked-reveal'?'.9em':plan.preset==='gradient'?'10px':'22px';
            if(plan.preset==='masked-reveal'){node.classList.add('has-mask');animate(slot,slot.pool[0],[{opacity:0,transform:`translate3d(0,${lift},0)`},{opacity:1,transform:'translate3d(0,0,0)'}],{duration:plan.duration});}
            animate(slot,node,[{opacity:0,transform:rest+` translate3d(0,${plan.preset==='masked-reveal'?'0px':lift},0) scale(${scale})`+skew},{opacity:.32,transform:rest}],{duration:plan.duration});
        }
        layer.hidden=false;identify('vocal',track,cue.ordinal);layer.dataset.preset=plan.preset;layer.dataset.timing=cue.wordTimed?'asr-word':'line';if(!reduced)governor.sample();
    }
    function motionChanged(){reduced=motionQuery.matches;layer.classList.toggle('is-reduced',reduced);hide();onInvalidate?.();}
    motionQuery.addEventListener?.('change',motionChanged);layer.classList.toggle('is-reduced',reduced);
    return Object.freeze({show,hide,leave,unknown,instrumental,diagnostics:()=>({...governor.diagnostics(),phraseContainers:2,pieces:phrases.reduce((sum,slot)=>sum+slot.pool.length,0),animations:phrases.reduce((sum,slot)=>sum+slot.animations.size,0)}),dispose(){if(disposed)return;hide();disposed=true;governor.dispose();resizeObserver?.disconnect();motionQuery.removeEventListener?.('change',motionChanged);layer.remove();stylesheet.remove();}});
}
