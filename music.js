(() => {
    'use strict';
    const screen=document.getElementById('screen'),music=window.KB_MUSIC;
    if(!screen || !music || document.getElementById('kbMusicDock'))return;
    const dock=document.createElement('div');dock.id='kbMusicDock';dock.className='ready';
    dock.innerHTML='<button id="kbMusicIcon" type="button" aria-label="Play music" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="16" rx="3" ry="2.5"/></svg></button><span id="kbMusicMessage" role="status" hidden></span>';
    screen.append(dock);
    const icon=dock.querySelector('button'),message=dock.querySelector('[role="status"]');
    icon.addEventListener('click',()=>music.toggle());
    music.subscribe(state=>{
        const label=state.playing?'Pause music':'Play music';
        icon.title=label;icon.setAttribute('aria-label',label);icon.setAttribute('aria-pressed',String(state.playing));
        icon.classList.toggle('playing',state.playing);message.textContent=state.status;message.hidden=!state.status;
    });
})();
