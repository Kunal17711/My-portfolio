import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';
import {PRESETS,choreographyFor,createQualityGovernor,textWidth} from '../assets/js/cinematic-lyrics.js';
import {approvedTimeline,cueAt,MUSIC_TRACKS} from '../music-controller.js';

test('choreography reaches all twelve presets with bounded, deterministic choices and short-cue restrictions',()=>{
    const seen=new Set();let previous='';
    for(let ordinal=0;ordinal<150;ordinal++)for(const text of ['DANCING','WE WERE MEANT','MY SOUL']){
        const cue={start:1,end:3.4,text,ordinal,wordTimed:true,section:'vocal-block-2',energy:.5};
        const options={previous,width:768,height:1024};const plan=choreographyFor(cue,options);
        assert.deepEqual(plan,choreographyFor(cue,options));assert.notEqual(plan.preset,previous);seen.add(plan.preset);previous=plan.preset;
        assert.ok(plan.duration<=620);assert.ok(plan.pieces<=3);
    }
    assert.deepEqual([...seen].sort(),[...PRESETS].sort());
    for(const quality of ['low','balanced','high']){
        const cue={start:1,end:1.3,text:'FAST',ordinal:2,wordTimed:true};const plan=choreographyFor(cue,{quality});
        assert.ok(['gradient','extended','cinematic-impact'].includes(plan.preset));
        assert.equal(choreographyFor(cue,{reduced:true}).duration,0);
    }
    assert.ok(textWidth('WWWW')>textWidth('IIII'),'font-derived advance widths prevent naïve character-count fitting');
});

test('all independent timelines match the exact approved MP3 bytes and validate against actual duration',()=>{
    for(const track of MUSIC_TRACKS){
        const data=JSON.parse(fs.readFileSync(new URL('..'+track.cues,import.meta.url),'utf8')),timeline=approvedTimeline(data,track);
        assert.ok(timeline,track.id);assert.equal(data.version,3);
        const hash=createHash('sha256').update(fs.readFileSync(new URL('..'+track.src,import.meta.url))).digest('hex');assert.equal(data.audioSha256,hash);
        let end=0;for(const row of timeline.segments){assert.equal(row.start,end,'complete explicit state coverage');assert.ok(row.end>row.start&&row.end<=timeline.duration);end=row.end;}
        assert.equal(end,timeline.duration);assert.ok(timeline.visual.length>10);
        for(const cue of timeline.visual){const segment=timeline.segments[cue.segment];assert.equal(segment.type,'vocal');assert.ok(cue.start>=segment.start&&cue.end<=segment.end);}
        assert.ok(timeline.segments.some(s=>s.type==='unknown'),'uncertainty is not silently classified as instrumental');
        assert.ok(timeline.segments.some(s=>s.type==='instrumental'));
    }
});

test('invalid timelines, track/version mismatches and unverified instrumentals fail closed',()=>{
    const track={id:'fixture',duration:10},data={version:3,approved:true,trackId:'fixture',duration:10,audioSha256:'a'.repeat(64),segments:[{start:0,end:2,type:'unknown'},{start:2,end:4,type:'vocal',text:'REAL WORDS'},{start:4,end:10,type:'instrumental',evidence:{verified:true,method:'offline-audited'}}]};
    const valid=approvedTimeline(data,track);assert.ok(valid);assert.equal(cueAt(valid.segments,1),0);assert.equal(cueAt(valid.segments,2),1);assert.equal(cueAt(valid.segments,4),2);
    for(const broken of [{...data,trackId:'other'},{...data,duration:12},{...data,audioSha256:''},{...data,segments:[{start:0,end:12,type:'unknown'}]},{...data,segments:[{start:4,end:5,type:'instrumental'}]},{...data,segments:[{start:4,end:6,type:'unknown'},{start:5,end:7,type:'vocal',text:'OVERLAP'}]}])assert.equal(approvedTimeline(broken,track),null);
    const legacy=approvedTimeline({approved:true,trackId:'fixture',cues:[{start:2,end:3,text:'ONLY TEXT'}]},track);assert.ok(legacy.segments.every(s=>s.type==='vocal'));
});

test('quality downgrades only after sustained measured slow windows, recovers with hysteresis, and cancels sampling',()=>{
    let clock=0,id=0;const frames=new Map(),changes=[];
    const governor=createQualityGovernor({requestFrame:callback=>{frames.set(++id,callback);return id;},cancelFrame:id=>frames.delete(id),now:()=>clock,onChange:q=>changes.push(q)});
    function window(step){clock+=13000;governor.sample();let guard=0;while(frames.size){const [id,callback]=frames.entries().next().value;frames.delete(id);clock+=step;callback(clock);assert.ok(++guard<80);}}
    window(40);assert.equal(governor.quality,'high');window(40);assert.equal(governor.quality,'balanced');
    window(40);window(40);assert.equal(governor.quality,'low');
    for(let i=0;i<4;i++)window(16.7);assert.equal(governor.quality,'balanced');
    clock+=13000;governor.sample();assert.equal(frames.size,1);governor.suspend();assert.equal(frames.size,0);
    governor.dispose();clock+=13000;governor.sample();assert.equal(frames.size,0);assert.deepEqual(changes,['balanced','low','balanced']);
});
