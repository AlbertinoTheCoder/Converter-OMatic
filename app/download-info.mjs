export const resolutions=Object.freeze([360,480,720,1080]);
export function parseResolution(value){
 if(value===undefined)return 1080;
 return typeof value==='string'&&resolutions.some(n=>String(n)===value)?Number(value):null;
}
export function parseDownloadFps(value){
 if(value===undefined)return 60;
 return typeof value==='string' && ['24','30','60'].includes(value) ? Number(value) : null;
}
export function videoArgs(quality,fps=60){
 const bounds='[width<=?1920][height<=?1920][fps<='+fps+']';
 return ['-f','bv'+bounds+'+ba/b'+bounds,'--format-sort-force','-S','res:'+quality+',fps:'+fps+',vcodec:h264,acodec:aac','--merge-output-format','mp4','--remux-video','mp4'];
}
const number=(s,min=0)=>s&&Number.isFinite(Number(s))&&Number(s)>=min?Number(s):null;
export function parseProgress(line){
 if(!line.startsWith('DL|'))return null;
 const [,codec,downloadedText,exactText,guessText,status,speedText,etaText]=line.split('|');
 if(status==='finished')return {stage:'preparing',percentage:null,downloadedBytes:null,totalBytes:null,estimated:false,speed:null,eta:null};
 if(status!=='downloading')return null;
 const downloaded=number(downloadedText),exact=number(exactText,1),guess=number(guessText,1),total=exact??guess;
 const speed=number(speedText,1),reportedETA=number(etaText);
 const eta=reportedETA??(speed&&total&&downloaded!==null?Math.max(0,(total-downloaded)/speed):null);
 return {stage:codec==='none'?'downloading audio':codec&&codec!=='NA'?'downloading video':'downloading media',percentage:total&&downloaded!==null?Math.min(100,downloaded/total*100):null,downloadedBytes:downloaded,totalBytes:total,estimated:exact===null&&guess!==null,speed,eta};
}