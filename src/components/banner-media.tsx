'use client';
import {useEffect,useState,useRef} from 'react';
import type {Banner} from '@/lib/banner';
function VideoAd({video,poster,label}:{video:string;poster:string;label:string}){
 const frame=useRef<HTMLDivElement>(null),player=useRef<HTMLVideoElement>(null);
 const [ended,setEnded]=useState(false),[paused,setPaused]=useState(false),[failed,setFailed]=useState(false);
 const visible=useRef(false);
 function replay(){const v=player.current;if(!v)return;setEnded(false);setPaused(false);v.currentTime=0;void v.play().catch(()=>setPaused(true));}
 useEffect(()=>{
  const el=frame.current,v=player.current;if(!el||!v)return;
  const observer=new IntersectionObserver(([entry])=>{
   if(entry.intersectionRatio>=0.5&&!visible.current){visible.current=true;replay();}
   else if(entry.intersectionRatio<=0.1&&visible.current){visible.current=false;v.pause();setPaused(true);}
  },{threshold:[0.1,0.5]});
  observer.observe(el);return()=>{observer.disconnect();v.pause();};
 },[]);
 return <div ref={frame} style={{position:'relative',width:'100%',height:'100%',minHeight:0,overflow:'hidden'}}>
  <video ref={player} className="banner-media" src={video} poster={poster||undefined} muted playsInline preload="none" aria-label={label} onEnded={()=>{setEnded(true);setPaused(true);}} onError={()=>setFailed(true)} style={{width:'100%',height:'100%',maxHeight:'none',objectFit:'cover'}}/>
  {(ended||failed)&&poster&&<img className="banner-media" src={poster} alt={label} style={{position:'absolute',inset:0,width:'100%',height:'100%',maxHeight:'none',objectFit:'cover'}}/>}
  {!failed&&<button type="button" className="btn" style={{position:'absolute',bottom:12,right:12}} onClick={()=>{const v=player.current;if(!v)return;if(ended)replay();else if(v.paused){void v.play().then(()=>setPaused(false)).catch(()=>setPaused(true));}else{v.pause();setPaused(true);}}}>{ended?'Replay':paused?'Play':'Pause'}</button>}
 </div>;
}
export default function BannerMedia({mode,images,video,poster,label}:{mode:Banner['mode'];images:string[];video:string;poster:string;label:string}){
 const [motion,setMotion]=useState(false),[index,setIndex]=useState(0);
 useEffect(()=>{const mq=window.matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setMotion(!mq.matches);update();mq.addEventListener('change',update);return()=>mq.removeEventListener('change',update);},[]);
 const fallback=mode==='video'?(poster||images[0]):(images[0]||poster);
 const display=images[index]||fallback;
 if(mode==='video'&&video&&motion)return <VideoAd key={video} video={video} poster={fallback||''} label={label}/>;
 if(mode==='slideshow'&&images.length>1)return <div className="banner-slides"><img className="banner-media" src={display} alt={label}/><div className="banner-slide-controls"><button type="button" className="btn" aria-label="Previous image" onClick={()=>setIndex(i=>(i+images.length-1)%images.length)}>Previous</button><span aria-live="polite">{index+1} / {images.length}</span><button type="button" className="btn" aria-label="Next image" onClick={()=>setIndex(i=>(i+1)%images.length)}>Next</button></div></div>;
 return fallback?<img className="banner-media" src={fallback} alt={label}/>:<span>SOLEMATE by PABEROLA</span>;
}
