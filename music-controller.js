// One native media element owns playback. No decoded buffers, animation clock,
// fallback Audio instances, or per-track listener registration are needed.
export const MUSIC_TRACKS = Object.freeze([
    Object.freeze({id:'audio1',src:'/assets/audio/audiio1.mp3',cues:'/assets/lyrics/audio1.json',label:'Favourite track 1'}),
    Object.freeze({id:'audio2',src:'/assets/audio/audiio2.mp3',cues:'/assets/lyrics/audio2.json',label:'Sunflower — Post Malone & Swae Lee'}),
    Object.freeze({id:'audio3',src:'/assets/audio/audio3.mp3',cues:'/assets/lyrics/audio3.json',label:'Dancin (Krono Remix) — Aaron Smith ft. Luvli'})
]);

export function approvedCues(data, trackId) {
    if (!data || data.approved !== true || data.trackId !== trackId || !Array.isArray(data.cues) || data.cues.length > 3000) return [];
    let previousEnd = 0;
    const result = [];
    for (const cue of data.cues) {
        if (!Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < previousEnd || cue.end <= cue.start ||
            typeof cue.text !== 'string' || !cue.text.trim() || cue.text.length > 180) return [];
        result.push(Object.freeze({start:cue.start,end:cue.end,text:cue.text.trim()}));
        previousEnd = cue.end;
    }
    return result;
}

export function cueAt(cues, seconds) {
    let low = 0, high = cues.length - 1;
    while (low <= high) {
        const middle = (low + high) >>> 1, cue = cues[middle];
        if (seconds < cue.start) high = middle - 1;
        else if (seconds >= cue.end) low = middle + 1;
        else return middle;
    }
    return -1;
}

export function createMusicController(audio, options = {}) {
    if (!audio) throw new TypeError('A persistent audio element is required');
    const tracks = options.tracks || MUSIC_TRACKS;
    const doc = options.document || globalThis.document;
    const win = options.window || globalThis.window;
    const fetcher = options.fetch || globalThis.fetch;
    let storage=options.storage;
    try { storage ||= win?.localStorage; } catch {}
    const connection = options.connection || win?.navigator?.connection;
    const subscribers = new Set(), holds = new Set(), failed = new Set(), cueCache = new Map();
    let index = 0, enabled = false, intent = false, disposed = false, generation = 0;
    let status = '', cues = [], activeCue = -1, cueRequest, preparation, preparedIndex = -1;
    let typography, words = [], front = 0, observer;
    const listeners = [];
    audio.loop = false;
    audio.preload = 'none';
    try {
        const saved = JSON.parse(storage?.getItem('kb.music') || 'null');
        audio.volume = Number.isFinite(saved?.volume) ? Math.min(1,Math.max(0,saved.volume)) : .3;
    } catch { audio.volume = .3; }

    function listen(target, type, callback) {
        target?.addEventListener(type,callback);
        listeners.push(() => target?.removeEventListener(type,callback));
    }
    function savePreference() {
        try { storage?.setItem('kb.music',JSON.stringify({enabled,volume:audio.volume})); } catch {}
    }
    function getState() {
        return Object.freeze({index,track:tracks[index],enabled,playing:!audio.paused && !audio.ended,
            intendedPlaying:intent,suspended:holds.size > 0,volume:audio.volume,
            currentTime:audio.currentTime || 0,duration:audio.duration || 0,status});
    }
    function notify() { const snapshot=getState(); for(const callback of subscribers) callback(snapshot); }
    function clearTypography() {
        activeCue = -1;
        for (const word of words) word.classList.remove('is-current');
    }
    function visible() {
        const screen=doc?.getElementById('screen');
        return !doc?.hidden && enabled && !audio.paused && !holds.size && screen &&
            !screen.matches('.kb-intro-running,.kb-page-open,.kb-content-inactive,.off') &&
            !doc.documentElement.classList.contains('kb-ai-active') && (win?.location.pathname || '/') === '/';
    }
    function synchronizeTypography() {
        if (!cues.length || !visible()) { if(activeCue !== -1) clearTypography(); return; }
        const next = cueAt(cues,audio.currentTime);
        if (next === activeCue) return;
        if (next === -1) { clearTypography(); return; }
        if (!typography) {
            const viewport=doc.getElementById('viewport');
            if (!viewport) return;
            typography=doc.createElement('div');typography.id='kbMusicTypography';typography.setAttribute('aria-hidden','true');
            words=[doc.createElement('span'),doc.createElement('span')];
            typography.append(...words);viewport.prepend(typography);
        }
        words[front].classList.remove('is-current');front=1-front;
        words[front].textContent=cues[next].text;
        words[front].classList.add('is-current');activeCue=next;
    }
    async function loadCues() {
        cueRequest?.abort();cues=[];clearTypography();
        const track=tracks[index];
        if (cueCache.has(track.id)) { cues=cueCache.get(track.id);synchronizeTypography();return; }
        if (!fetcher || !track.cues) return;
        const request=new AbortController();cueRequest=request;
        try {
            const response=await fetcher(track.cues,{signal:request.signal,credentials:'same-origin'});
            if (!response.ok) return;
            const length=Number(response.headers.get('content-length'));
            if(length>256000)return;
            const data=await response.json();
            if(request.signal.aborted || disposed)return;
            const approved=approvedCues(data,track.id);cueCache.set(track.id,approved);
            if(tracks[index].id===track.id){cues=approved;synchronizeTypography();}
        } catch { /* Missing or unapproved text never prevents music playback. */ }
        finally { if(cueRequest===request)cueRequest=undefined; }
    }
    function cancelPreparation() { preparation?.abort();preparation=undefined; }
    async function prepareNext() {
        // A single bounded range near the end, only on a known fast connection.
        // Native media buffering still owns all decoding and ordinary fetching.
        if (!fetcher || !connection || connection.saveData || connection.effectiveType !== '4g' ||
            connection.downlink < 1.5 || !enabled || !intent || audio.paused || holds.size ||
            !Number.isFinite(audio.duration) || audio.duration-audio.currentTime > 12 ||
            audio.duration-audio.currentTime <= 0 || preparation || preparedIndex===index) return;
        preparedIndex=index;
        const request=new AbortController();preparation=request;
        const timeout=setTimeout(()=>request.abort(),5000);
        try {
            const response=await fetcher(tracks[(index+1)%tracks.length].src,{headers:{Range:'bytes=0-65535'},signal:request.signal,credentials:'same-origin'});
            const reader=response.body?.getReader();
            if(reader){let bytes=0;try{while(bytes<65536){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.byteLength;}}finally{await reader.cancel().catch(()=>{});}}
        } catch { /* Preparation is optional. The next track uses native loading. */ }
        finally {clearTimeout(timeout);if(preparation===request)preparation=undefined;}
    }
    function selectTrack(next) {
        generation++;cancelPreparation();preparedIndex=-1;
        index=(next%tracks.length+tracks.length)%tracks.length;
        audio.pause();audio.loop=false;audio.preload='auto';audio.src=tracks[index].src;audio.load();
        status='';void loadCues();notify();
    }
    function playbackFailure(error, attempt) {
        if(disposed || attempt!==generation || !intent)return false;
        if(error?.name==='AbortError')return false;
        if(error?.name==='NotAllowedError') {
            intent=false;status='Tap play to start music.';cancelPreparation();clearTypography();notify();return false;
        }
        failed.add(index);
        if(failed.size>=tracks.length){intent=false;audio.pause();status='Music is unavailable. Tap play to retry.';cancelPreparation();clearTypography();notify();return false;}
        let next=(index+1)%tracks.length;while(failed.has(next))next=(next+1)%tracks.length;
        selectTrack(next);return start();
    }
    function start() {
        if(disposed || !enabled || !intent || holds.size)return Promise.resolve(false);
        const attempt=generation;
        try {
            // Invoke before yielding so a YES/play click retains user activation.
            const playing=audio.play();
            return Promise.resolve(playing).then(()=>{
                if(disposed || attempt!==generation)return false;
                status='';synchronizeTypography();notify();return true;
            },error=>playbackFailure(error,attempt));
        } catch(error) { return Promise.resolve(playbackFailure(error,attempt)); }
    }
    function muteVideo() {
        const video=doc?.getElementById('kbPortfolioVideo');if(video)video.muted=true;
        holds.delete('video');
    }
    function play() {
        if(disposed)return Promise.resolve(false);
        enabled=true;intent=true;failed.clear();status='';muteVideo();
        if(!audio.getAttribute('src'))selectTrack(index);
        else if(audio.ended)selectTrack((index+1)%tracks.length);
        else if(audio.error)selectTrack(index);
        savePreference();notify();return start();
    }
    function pause() {
        intent=false;generation++;audio.pause();cancelPreparation();clearTypography();notify();
    }
    function disable() {
        pause();enabled=false;cueRequest?.abort();cueRequest=undefined;cues=[];
        audio.removeAttribute('src');audio.preload='none';audio.load();savePreference();notify();
    }
    function step(direction) {
        if(disposed || !enabled)return Promise.resolve(false);
        failed.clear();selectTrack(index+direction);return intent ? start() : Promise.resolve(true);
    }
    function suspend(reason) { if(disposed)return;holds.add(reason);generation++;audio.pause();cancelPreparation();clearTypography();notify(); }
    function resume(reason) { holds.delete(reason);notify();return start(); }
    function setVolume(value) { if(!Number.isFinite(value))return;audio.volume=Math.min(1,Math.max(0,value));savePreference(); }
    function seek(seconds) { if(Number.isFinite(seconds)&&Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,Math.max(0,seconds));synchronizeTypography(); }
    function onEnded() {if(disposed || !audio.ended || !enabled || !intent || holds.size)return;failed.clear();selectTrack(index+1);void start();}
    function onError() {if(audio.error)void playbackFailure(audio.error,generation);}
    function onTime() {if(!disposed){synchronizeTypography();void prepareNext();}}
    listen(audio,'ended',onEnded);listen(audio,'error',onError);
    for(const type of ['play','playing','pause','loadedmetadata','volumechange'])listen(audio,type,()=>{synchronizeTypography();notify();});
    listen(audio,'timeupdate',onTime);listen(audio,'seeked',synchronizeTypography);
    listen(doc,'visibilitychange',synchronizeTypography);listen(win,'popstate',synchronizeTypography);
    listen(win,'kb:navigation',synchronizeTypography);
    if(doc && globalThis.MutationObserver){observer=new MutationObserver(synchronizeTypography);for(const node of [doc.documentElement,doc.getElementById('screen')])if(node)observer.observe(node,{attributes:true,attributeFilter:['class']});}
    const mediaSession=win?.navigator?.mediaSession;
    if(mediaSession)for(const [action,handler] of Object.entries({play,pause,nexttrack:()=>step(1),previoustrack:()=>step(-1),seekto:event=>seek(event.seekTime)}))try{mediaSession.setActionHandler(action,handler);}catch{}
    function dispose() {
        if(disposed)return;pause();disposed=true;cueRequest?.abort();observer?.disconnect();
        for(const remove of listeners)remove();subscribers.clear();cueCache.clear();typography?.remove();
        if(mediaSession)for(const action of ['play','pause','nexttrack','previoustrack','seekto'])try{mediaSession.setActionHandler(action,null);}catch{}
    }
    return Object.freeze({play,pause,disable,next:()=>step(1),previous:()=>step(-1),setVolume,seek,suspend,resume,getState,
        toggle:()=>intent?pause():play(),subscribe(callback){subscribers.add(callback);callback(getState());return()=>subscribers.delete(callback);},dispose});
}

if(typeof document!=='undefined' && document.getElementById('audio') && !window.KB_MUSIC) {
    window.KB_MUSIC=createMusicController(document.getElementById('audio'));
    window.dispatchEvent(new Event('kb:music-ready'));
    // pagehide is intentionally not used: the same controller survives bfcache.
}
