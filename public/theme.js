// Runs before the first paint, so a saved theme never flashes the wrong colours.
try{const t=localStorage.getItem('hooktrace-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{/* storage is blocked: follow the system */}
