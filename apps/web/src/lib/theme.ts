export const THEME_KEY = 'resell-theme';

/** Runs before paint: applies the saved theme so Day users never see a Night flash. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='day'||t==='night')document.documentElement.dataset.theme=t}catch(e){}`;
