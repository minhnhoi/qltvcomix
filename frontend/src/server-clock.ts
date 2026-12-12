import {useSyncExternalStore} from 'react';

// Countdown time is anchored to the API's clock, then advanced monotonically.
// Changing the device date cannot extend a rental. Nothing is persisted: a
// reload must obtain the original deadline and a fresh clock from the server.
let anchorEpoch=Date.now(),anchorPerformance=performance.now(),synchronized=false;
let snapshot=anchorEpoch;
let interval:ReturnType<typeof setInterval>|undefined;
const listeners=new Set<()=>void>();
export const serverNow=()=>anchorEpoch+Math.max(0,performance.now()-anchorPerformance);
export const hasServerClock=()=>synchronized;
function publish(){snapshot=serverNow();for(const listener of listeners)listener();}
export function sampleServerClock(value:unknown,roundTrip=0,midpoint=false){
 const epoch=typeof value==='number'?value:typeof value==='string'?Number(value):NaN;
 if(!Number.isFinite(epoch)||epoch<=0)return;
 const latency=midpoint?Math.min(1000,Math.max(0,roundTrip/2)):0;
 anchorEpoch=epoch+latency;anchorPerformance=performance.now();synchronized=true;publish();
}
function subscribe(listener:()=>void){
 listeners.add(listener);
 if(listeners.size===1){publish();interval=setInterval(publish,1000);window.addEventListener('focus',publish);document.addEventListener('visibilitychange',publish);}
 return()=>{listeners.delete(listener);if(!listeners.size){clearInterval(interval);interval=undefined;window.removeEventListener('focus',publish);document.removeEventListener('visibilitychange',publish);}};
}
const noopSubscribe=()=>()=>{};
const getSnapshot=()=>snapshot;
export function useServerNow(enabled=true){return useSyncExternalStore(enabled?subscribe:noopSubscribe,getSnapshot,getSnapshot);}
