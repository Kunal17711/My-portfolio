import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createMusicController,MUSIC_TRACKS,approvedCues,approvedTimeline,cueAt,visualCuesFor} from '../music-controller.js';

class FakeAudio extends EventTarget {
    paused=true;ended=false;loop=true;preload='auto';currentTime=0;duration=10;volume=.3;error=null;plays=[];attributes=new Map();listeners=new Set();
    addEventListener(type,fn,options){super.addEventListener(type,fn,options);this.listeners.add(fn);}
    removeEventListener(type,fn,options){super.removeEventListener(type,fn,options);this.listeners.delete(fn);}
    get src(){return this.attributes.get('src')||'';}
    set src(value){this.attributes.set('src',value);}
    getAttribute(key){return this.attributes.get(key)||null;}
    removeAttribute(key){this.attributes.delete(key);}
    load(){this.currentTime=0;this.ended=false;this.error=null;}
    pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
    play(){this.plays.push(this.src);if(this.reject)return Promise.reject(this.reject);this.paused=false;this.ended=false;this.dispatchEvent(new Event('playing'));return Promise.resolve();}
    finish(){this.currentTime=this.duration;this.ended=true;this.paused=true;this.dispatchEvent(new Event('ended'));}
}
const make=(options={})=>{const audio=new FakeAudio();const controller=createMusicController(audio,{fetch:async()=>new Response('{"approved":false,"cues":[]}'),...options});return {audio,controller};};

test('consent gates native media loading and stored preference never autoplays',async()=>{
    const {audio,controller}=make({storage:{getItem:()=>'{"enabled":true,"volume":0.17}',setItem(){}}});
    assert.equal(audio.loop,false);assert.equal(audio.preload,'none');assert.equal(audio.src,'');assert.equal(audio.plays.length,0);assert.equal(audio.volume,.17);
    controller.disable();assert.equal(audio.src,'');assert.equal(controller.getState().enabled,false);
    await controller.play();assert.equal(audio.src,MUSIC_TRACKS[0].src);assert.equal(audio.plays.length,1);controller.dispose();
});

test('real-ended state advances all three tracks in order and loops the playlist',async()=>{
    const {audio,controller}=make();await controller.play();
    const listenerCount=audio.listeners.size;
    audio.dispatchEvent(new Event('ended'));assert.equal(controller.getState().index,0);
    for(let round=0;round<9;round++){audio.finish();await Promise.resolve();assert.equal(controller.getState().index,(round+1)%3);}
    assert.equal(audio.loop,false);assert.equal(audio.listeners.size,listenerCount);controller.dispose();assert.equal(audio.listeners.size,0);
});

test('manual pause, volume, seeking, next and previous retain one element',async()=>{
    const {audio,controller}=make();await controller.play();controller.setVolume(.41);controller.seek(4);
    assert.equal(audio.volume,.41);assert.equal(audio.currentTime,4);controller.pause();
    await controller.next();assert.equal(controller.getState().index,1);assert.equal(audio.paused,true);
    await controller.previous();assert.equal(controller.getState().index,0);assert.equal(audio.paused,true);
    await controller.play();assert.equal(audio.paused,false);assert.equal(audio.volume,.41);controller.dispose();
});

test('temporary video and power holds respect the visitor pause decision',async()=>{
    const {audio,controller}=make();await controller.play();controller.suspend('power');controller.suspend('video');
    await controller.resume('power');assert.equal(audio.paused,true);await controller.resume('video');assert.equal(audio.paused,false);
    controller.suspend('video');controller.pause();await controller.resume('video');assert.equal(audio.paused,true);controller.dispose();
});

test('three unavailable files are attempted once each and require an explicit retry',async()=>{
    const {audio,controller}=make();audio.reject=new DOMException('Unavailable','NotSupportedError');
    await controller.play();assert.equal(audio.plays.length,3);assert.equal(controller.getState().intendedPlaying,false);
    assert.match(controller.getState().status,/unavailable/);await new Promise(resolve=>setTimeout(resolve,15));assert.equal(audio.plays.length,3);
    audio.reject=null;await controller.play();assert.equal(audio.paused,false);controller.dispose();
});

test('autoplay denial stays paused and does not skip through or retry tracks',async()=>{
    const {audio,controller}=make();audio.reject=new DOMException('Gesture needed','NotAllowedError');
    await controller.play();assert.equal(audio.plays.length,1);assert.equal(controller.getState().index,0);assert.match(controller.getState().status,/Tap play/);controller.dispose();
});

test('stale play rejection cannot skip a newly selected track',async()=>{
    let rejectFirst;const {audio,controller}=make();
    audio.play=()=>new Promise((_resolve,reject)=>{rejectFirst=reject;});
    const first=controller.play();const reject=rejectFirst;audio.play=FakeAudio.prototype.play;
    await controller.next();reject(new DOMException('old load','NotSupportedError'));await first;
    assert.equal(controller.getState().index,1);assert.equal(audio.paused,false);controller.dispose();
});

test('subscription cleanup and dispose do not accumulate listeners across cycles',async()=>{
    const {audio,controller}=make();let calls=0;
    const listenerCount=audio.listeners.size;
    for(let i=0;i<100;i++){const unsubscribe=controller.subscribe(()=>calls++);unsubscribe();}
    assert.equal(calls,100);await controller.play();assert.equal(calls,100);
    for(let i=0;i<30;i++){audio.finish();await Promise.resolve();}
    assert.equal(audio.listeners.size,listenerCount);controller.dispose();assert.equal(audio.listeners.size,0);const count=audio.plays.length;audio.finish();assert.equal(audio.plays.length,count);
});

test('word presentation uses supplied timestamps and preserves line-only cues without guessing',()=>{
    const lines=approvedCues({approved:true,trackId:'audio1',cues:[
        {start:0,end:4,text:'ONE TWO THREE FOUR',words:[{text:'ONE',start:.1,end:.5},{text:'TWO',start:.6,end:1},{text:'THREE',start:1.3,end:1.8},{text:'FOUR',start:2,end:2.5}]},
        {start:5,end:8,text:'LINE WITHOUT WORD TIMINGS'},
        {start:9,end:11,text:'KEEP THIS LINE',words:[{text:'DIFFERENT',start:9,end:10}]}
    ]},'audio1');
    const cues=visualCuesFor(lines);
    assert.deepEqual(cues.map(({start,end,text,wordTimed})=>({start,end,text,wordTimed})),[
        {start:.1,end:1,text:'ONE TWO',wordTimed:true},{start:1.3,end:2.5,text:'THREE FOUR',wordTimed:true},
        {start:5,end:8,text:'LINE WITHOUT WORD TIMINGS',wordTimed:false},{start:9,end:11,text:'KEEP THIS LINE',wordTimed:false}
    ]);
    assert.equal(cueAt(cues,1.1),-1,'real instrumental gaps remain empty');
});

test('only explicit, valid, track-specific approved text can be synchronized',()=>{
    const data={approved:true,trackId:'audio1',cues:[{start:0,end:1,text:'TEST ONE'},{start:2,end:4,text:'TEST TWO'}]};
    const cues=approvedCues(data,'audio1');assert.equal(cues.length,2);
    assert.equal(cueAt(cues,0),0);assert.equal(cueAt(cues,.99),0);assert.equal(cueAt(cues,1),-1);assert.equal(cueAt(cues,2),1);assert.equal(cueAt(cues,4),-1);
    assert.deepEqual(approvedCues({...data,approved:false},'audio1'),[]);assert.deepEqual(approvedCues(data,'audio2'),[]);
    assert.deepEqual(approvedCues({...data,cues:[...data.cues,{start:3,end:5,text:'overlap'}]},'audio1'),[]);
    assert.deepEqual(approvedCues({...data,cues:[{start:NaN,end:1,text:'bad'}]},'audio1'),[]);
});

test('all shipped caption files are active, valid and within their actual song duration',()=>{
    const durations=[220.19483,158.04,243.229025];
    for(const [index,track] of MUSIC_TRACKS.entries()){
        const data=JSON.parse(fs.readFileSync(new URL('..'+track.cues,import.meta.url),'utf8'));
        const timeline=approvedTimeline(data,track);
        assert.ok(timeline?.visual.length>0,track.id);
        assert.ok(timeline.segments.every(cue=>cue.end<=durations[index]),track.id);
    }
});

test('late old-track responses cannot overwrite a newer timeline, and unknown data never produces dots',async()=>{
    const document=new EventTarget(),window=new EventTarget(),screen={matches:()=>false};
    document.getElementById=id=>id==='screen'?screen:null;document.documentElement={classList:{contains:()=>false}};window.location={pathname:'/'};
    const pending=[],visual=[];
    const tracks=[{id:'one',src:'/one.mp3',cues:'/one.json',duration:10},{id:'two',src:'/two.mp3',cues:'/two.json',duration:10}];
    const factory=async()=>Object.fromEntries(['hide','leave','unknown','instrumental','show','dispose'].map(name=>[name,(...args)=>visual.push({name,args})]));
    const {audio,controller}=make({document,window,tracks,createTypography:factory,fetch:(url)=>new Promise(resolve=>pending.push({url,resolve}))});
    await controller.play();await controller.next();assert.equal(pending.length,2);
    const timeline=id=>({version:3,trackId:id,approved:true,duration:10,audioSha256:'a'.repeat(64),segments:[{start:0,end:4,type:'unknown'},{start:4,end:10,type:'vocal',text:id==='one'?'OLD TRACK':'CORRECT TRACK'}]});
    pending[1].resolve(new Response(JSON.stringify(timeline('two'))));await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(visual.some(e=>e.name==='unknown'));assert.equal(visual.some(e=>e.name==='instrumental'),false);
    pending[0].resolve(new Response(JSON.stringify(timeline('one'))));await new Promise(resolve=>setTimeout(resolve,10));
    controller.seek(5);assert.equal(visual.filter(e=>e.name==='show').at(-1).args[0].text,'CORRECT TRACK');assert.equal(visual.some(e=>e.name==='show'&&e.args[0].text==='OLD TRACK'),false);
    controller.disable();assert.equal(audio.src,'');controller.dispose();
});
