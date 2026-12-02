import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compositionFor} from '../assets/js/cinematic-lyrics.js';
import {approvedCues,visualCuesFor,MUSIC_TRACKS} from '../music-controller.js';

test('compositions are deterministic, include all five layouts and never depend on random positioning',()=>{
    assert.equal(compositionFor('SHORT WORDS',0),'center');
    assert.equal(compositionFor('SHORT WORDS',1),'left');
    assert.equal(compositionFor('SHORT WORDS',2),'right');
    assert.equal(compositionFor('SHORT WORDS',4),'full');
    assert.equal(compositionFor('LEGACY',7),'editorial');
    assert.equal(compositionFor('NEVERTHELESS',0),'full');
    assert.equal(compositionFor('A LONGER LINE WITH ACTUAL LYRICS',10),'full');
    for(let index=0;index<50;index++)assert.equal(compositionFor('SAME TEXT',index),compositionFor('SAME TEXT',index));
});

test('all existing line text and timings remain untouched while valid word estimates create short visual groups',()=>{
    for(const track of MUSIC_TRACKS){
        const data=JSON.parse(fs.readFileSync(new URL('..'+track.cues,import.meta.url),'utf8'));
        const lines=approvedCues(data,track.id),visual=visualCuesFor(lines);
        assert.ok(lines.some(line=>line.words),'word estimates are available for '+track.id);
        assert.ok(visual.some(cue=>cue.wordTimed));
        for(const [index,cue]of visual.entries()){
            assert.ok(cue.end>cue.start);if(index)assert.ok(cue.start>=visual[index-1].end);
            const line=lines[cue.lineIndex];assert.ok(cue.start>=line.start&&cue.end<=line.end);
            if(cue.wordTimed)assert.ok(cue.text.split(/\s+/).length<=2);
            else assert.equal(cue.text,line.text);
        }
    }
});
