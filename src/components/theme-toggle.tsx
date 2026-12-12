'use client';
import {useEffect,useState} from 'react';
export default function ThemeToggle(){
 const [dark,setDark]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{
  const saved=localStorage.getItem('ejsolemate-theme');
  const value=saved==='dark'||(saved!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=value?'dark':'light';setDark(value);setReady(true);
 },[]);
 function toggle(){const value=!dark;setDark(value);document.documentElement.dataset.theme=value?'dark':'light';localStorage.setItem('ejsolemate-theme',value?'dark':'light');}
 return <button type="button" className="theme-toggle" onClick={toggle} aria-label={ready?(dark?'Switch to light mode':'Switch to dark mode'):'Toggle theme'} title={dark?'Light mode':'Dark mode'}>{dark?'☀ Light':'☾ Dark'}</button>;
}
