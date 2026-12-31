// Finds and cuts the sprites on a sheet. No DOM in here, so node can test it.
//
// Ripped sheets usually have a page colour with solid panels on it, one sprite per panel.
// 1. The page is every colour that covers a good part of the image border.
// 2. What is left are islands. Solid rectangles are panels, the rest lies loose on the page.
// 3. A panel that only holds other panels is a container and gets opened up too.
// 4. The colour that fills most panels is the frame background and becomes transparent.
// 5. Loose pieces are sorted into text, ruled lines and sprites; nearby sprite pieces are joined.

const near=(a,b,t)=>a===b||(a!==0&&b!==0&&Math.abs((a&255)-(b&255))<=t&&Math.abs((a>>>8&255)-(b>>>8&255))<=t&&Math.abs((a>>>16&255)-(b>>>16&255))<=t&&Math.abs((a>>>24)-(b>>>24))<=t);

/** Turns RGBA into palette indices. Index 0 always means fully transparent. */
export function indexColors(rgba,w,h){
 if(rgba.length!==w*h*4)throw new Error('invalid sheet pixels');
 const src=new Uint32Array(rgba.buffer,rgba.byteOffset,w*h);
 // Photos can have too many colours; the coarser masks only affect detection, never the exported pixels.
 for(const mask of [0xffffffff,0xf8f8f8f8,0xe0e0e0e0]){
  const idx=new Uint16Array(w*h),keys=new Uint32Array(1<<18),slots=new Uint16Array(1<<18),colors=[0],counts=[0];
  let last=0,lastId=0,full=false;
  for(let i=0;i<src.length;i++){
   const v=src[i]>>>24?(src[i]&mask)>>>0||0x01000000:0;
   if(v!==last){
    last=v;lastId=0;
    if(v){
     let k=Math.imul(v,0x9e3779b1)>>>14;
     while(slots[k]&&keys[k]!==v)k=(k+1)&0x3ffff;
     if(!slots[k]){if(colors.length>=65535){full=true;break;}keys[k]=v;slots[k]=colors.length;colors.push(v);counts.push(0);}
     lastId=slots[k];
    }
   }
   idx[i]=lastId;counts[lastId]++;
  }
  if(!full)return {w,h,idx,colors,counts};
 }
}

/** Connected groups of set pixels in a mask. `label` is 0 for unset pixels, otherwise group index + 1. */
export function components(mask,w,h,eight=true){
 const label=new Int32Array(w*h),parent=[0];
 const find=a=>{while(parent[a]!==a){parent[a]=parent[parent[a]];a=parent[a];}return a;};
 const join=(a,b)=>{a=find(a);b=find(b);if(a<b)parent[b]=a;else parent[a]=b;return a<b?a:b;};
 for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
  if(!mask[i])continue;
  let l=x&&label[i-1]||0;
  if(y){
   const up=label[i-w];
   if(up)l=l&&l!==up?join(l,up):up;
   else if(eight){
    const a=x&&label[i-w-1],b=x+1<w&&label[i-w+1];
    if(a)l=l&&l!==a?join(l,a):a;
    if(b)l=l&&l!==b?join(l,b):b;
   }
  }
  if(!l){l=parent.length;parent.push(l);}
  label[i]=l;
 }
 const id=new Int32Array(parent.length),groups=[];
 for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
  if(!label[i])continue;
  const root=find(label[i]);
  let g=id[root];
  if(!g){g=id[root]=groups.length+1;groups.push({x0:x,y0:y,x1:x+1,y1:y+1,area:0});}
  label[i]=g;const b=groups[g-1];b.area++;
  if(x<b.x0)b.x0=x;if(x>=b.x1)b.x1=x+1;b.y1=y+1;
 }
 return {label,groups};
}

const sideOf=b=>Math.min(b.x1-b.x0,b.y1-b.y0);
const boxArea=b=>(b.x1-b.x0)*(b.y1-b.y0);

/** Splits a region into its background (matching pixels that reach the region's edge) and the islands on it. */
function carve(sheet,r,isBg,own){
 const {idx,w:W}=sheet,w=r.x1-r.x0,h=r.y1-r.y0,mask=new Uint8Array(w*h);
 for(let y=0,i=0;y<h;y++)for(let x=0,p=(y+r.y0)*W+r.x0;x<w;x++,i++,p++)mask[i]=isBg[idx[p]];
 if(own)for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)if(own.job.label[(y+r.y0-own.at.y0)*own.job.w+x+r.x0-own.at.x0]!==own.id)mask[i]=1;
 const back=components(mask,w,h,false),open=new Uint8Array(back.groups.length+1);
 back.groups.forEach((g,i)=>{if(!g.x0||!g.y0||g.x1===w||g.y1===h)open[i+1]=1;});
 for(let i=0;i<mask.length;i++)mask[i]=open[back.label[i]]?0:1;
 const {label,groups}=components(mask,w,h,true);
 return {w,h,label,isBg,own,islands:groups.map((g,i)=>({x0:g.x0+r.x0,y0:g.y0+r.y0,x1:g.x1+r.x0,y1:g.y1+r.y0,area:g.area,id:i+1}))};
}

/** Counts the palette indices along the inside edge of a box. */
function edgeColors({idx,w},b){
 const seen=new Map(),add=i=>seen.set(idx[i],(seen.get(idx[i])||0)+1);
 for(let x=b.x0;x<b.x1;x++){add(b.y0*w+x);if(b.y1-1>b.y0)add((b.y1-1)*w+x);}
 for(let y=b.y0+1;y<b.y1-1;y++){add(y*w+b.x0);if(b.x1-1>b.x0)add(y*w+b.x1-1);}
 let total=0;for(const n of seen.values())total+=n;
 const top=[...seen].sort((a,b)=>b[1]-a[1]);
 return {seen,total,main:top[0][0],share:top[0][1]/total};
}
const uniform=({idx,w},b)=>{const c=idx[b.y0*w+b.x0];for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)if(idx[y*w+x]!==c)return false;return true;};
const solid=b=>b.area>=boxArea(b)*.97;
const lookup=(sheet,list,tolerance)=>{const t=new Uint8Array(sheet.colors.length);for(let i=0;i<t.length;i++)if(list.some(c=>near(sheet.colors[i],c,tolerance)))t[i]=1;return t;};
const saturated=c=>{const r=c&255,g=c>>>8&255,b=c>>>16&255;return Math.max(r,g,b)-Math.min(r,g,b)>=24;};

/** Colours that run along a good part of the image border. */
export function findPage(sheet,tolerance=3){
 const edge=edgeColors(sheet,{x0:0,y0:0,x1:sheet.w,y1:sheet.h}),groups=[];
 for(const [i,n] of [...edge.seen].sort((a,b)=>b[1]-a[1])){
  const g=groups.find(g=>near(sheet.colors[g.main],sheet.colors[i],tolerance));
  if(g){g.n+=n;g.count+=sheet.counts[i];}else groups.push({main:i,n,count:sheet.counts[i]});
 }
 groups.sort((a,b)=>b.n-a.n);
 return groups.filter((g,i)=>!i||g.n>=edge.total*.1&&g.count>=sheet.w*sheet.h*.05).map(g=>sheet.colors[g.main]);
}


/** Largest rectangle that fits inside the set pixels of a mask (histogram and stack). */
function largestRect(mask,w,h){
 const up=new Int32Array(w+1),stack=new Int32Array(w+1);let best=null,most=0;
 for(let y=0;y<h;y++){
  for(let x=0;x<w;x++)up[x]=mask[y*w+x]?up[x]+1:0;
  let n=0;
  for(let x=0;x<=w;x++){
   while(n&&up[stack[n-1]]>=up[x]){
    const tall=up[stack[--n]],left=n?stack[n-1]+1:0,area=tall*(x-left);
    if(area>most){most=area;best={x0:left,y0:y+1-tall,x1:x,y1:y+1,area};}
   }
   stack[n++]=x;
  }
 }
 return best;
}

/**
 * Colours that fill the frames. Black, white and grey are drawing colours too, so they only count when most
 * frames use them and the sheet is made of frames, not of loose drawings with a rectangle here and there.
 */
function findCellColors(sheet,panels,loose,tolerance){
 const groups=[];
 for(const p of panels){
  if(p.edge.share<.4||p.flat)continue;
  const c=sheet.colors[p.edge.main],g=groups.find(g=>near(g.color,c,tolerance));
  if(g){g.n++;g.area+=boxArea(p);}else groups.push({color:c,n:1,area:boxArea(p)});
 }
 groups.sort((a,b)=>b.n-a.n);
 const plain=g=>g.color!==0&&!saturated(g.color);
 if(groups.length&&plain(groups[0])&&groups[0].n<Math.max(3,loose.filter(b=>sideOf(b)>=PANEL&&inkOf(sheet,b)<0).length))return [];
 return groups.filter((g,i)=>!i||g.n>=2&&g.n>=groups[0].n*.05&&g.area>=groups[0].area*.04&&!plain(g)).map(g=>g.color);
}

const PANEL=6;
/** Opens containers until only real frames and loose pieces are left. */
function findPanels(sheet,page,tolerance){
 const isPage=lookup(sheet,page,tolerance),panels=[],loose=[],known=new Map();
 let jobs=[carve(sheet,{x0:0,y0:0,x1:sheet.w,y1:sheet.h},isPage)],origin=[{x0:0,y0:0}];
 const top=jobs[0];
 while(jobs.length){
  const found=[];
  jobs.forEach((job,j)=>{
   for(const b of job.islands){
    b.job=job;b.at=origin[j];
    b.solid=b.area>=boxArea(b)*.97&&sideOf(b)>=PANEL;
    if(b.solid){b.edge=edgeColors(sheet,b);b.flat=uniform(sheet,b);}
    found.push(b);
   }
  });
  // A colour is a container when almost only frames sit on it and at least some panels hold several,
  // or when it is a plain outline around a piece of page. A picture with a border is neither.
  const votes=new Map();
  for(const p of found)if(p.solid&&!p.flat&&p.edge.share>=.5){
   const m=p.edge.main;let v=votes.get(m);
   if(!v)votes.set(m,v={rects:0,rect:0,rest:0,panels:0,several:0,ringed:0,is:lookup(sheet,[sheet.colors[m]],tolerance)});
   v.panels++;p.inner=carve(sheet,p,v.is);let own=0;
   for(const i of p.inner.islands){
    if(i.area>=boxArea(i)*.97&&sideOf(i)>=PANEL&&!uniform(sheet,i)){own++;v.rects++;v.rect+=boxArea(i);const e=edgeColors(sheet,i).main;if((isPage[e]||p.job.isBg[e])&&boxArea(i)>=boxArea(p)*.6)p.outline=i;if(p.edge.share>=.95&&boxArea(i)>=boxArea(p)*.6&&(!e||saturated(sheet.colors[e])))v.ringed++;}
    else v.rest+=boxArea(i);
   }
   if(own>1)v.several++;
  }
  const container=m=>{const v=votes.get(m);return !!v&&(isPage[m]||v.rect>v.rest*1.5&&(v.rects>=v.panels*1.2||v.ringed>=v.panels*.7||v.rects>=v.panels*.8&&v.several>=v.panels*.1));};
  const outer=[...votes.keys()].filter(container),next=[],nextOrigin=[];
  // Outlined frames that share a border come out as rectangles of plain page next to each other.
  const plainCell=p=>p.solid&&!p.flat&&p.job!==top&&isPage[p.edge.main]&&p.edge.share>=.95&&!p.job.isBg[p.edge.main];
  const cellsOf=new Map();for(const p of found)if(plainCell(p))cellsOf.set(p.job,(cellsOf.get(p.job)||0)+1);
  for(const p of found){
   if(!p.outline&&cellsOf.get(p.job)>1&&plainCell(p))p.outline=p;
   if(p.outline){
    // A ring around plain page that holds a drawing and no frames is a frame itself, minus the ring.
    const inner=carve(sheet,p.outline,p.outline===p?isPage:p.job.isBg);
    if(inner.islands.length&&!inner.islands.some(i=>i.area>=boxArea(i)*.97&&sideOf(i)>=PANEL&&!uniform(sheet,i))){
     const {x0,y0,x1,y1}=p.outline,f={x0,y0,x1,y1,area:p.outline.area,on:p.job,solid:true};
     f.edge=edgeColors(sheet,f);f.key=f.edge.main;panels.push(f);continue;
    }
   }
   const big=boxArea(p)>sheet.w*sheet.h*.6&&p.solid&&p.inner?.islands.length>1;
   if(p.solid&&!p.flat&&p.edge.share>=.5&&(p.outline||container(p.edge.main)||big)){next.push(p.inner);nextOrigin.push(p);continue;}
   if(!p.solid&&boxArea(p)>sheet.w*sheet.h*.08){
    // A second page area: one colour that fills most of a big irregular island and carries several things.
    const m=ringColor(sheet,p),mask=pixelsOf(p),w=p.x1-p.x0;let fill=0;
    for(let i=0;i<mask.length;i++)if(mask[i]&&sheet.idx[(p.y0+(i/w|0))*sheet.w+p.x0+i%w]===m)fill++;
    if(fill>p.area*.4){const inner=carve(sheet,p,lookup(sheet,[sheet.colors[m]],tolerance),p);if(inner.islands.length>2){next.push(inner);nextOrigin.push(p);continue;}}
   }
   if(!p.solid&&outer.length&&sideOf(p)>=PANEL){
    // Containers that touch each other are not one rectangle; open them the same way.
    const m=ringColor(sheet,p);
    if(outer.includes(m)){
     const inner=carve(sheet,p,votes.get(m).is,p);
     if(inner.islands.some(i=>i.area>=boxArea(i)*.97&&sideOf(i)>=PANEL&&!uniform(sheet,i))){next.push(inner);nextOrigin.push(p);continue;}
    }
   }
   // Tiny frames: a plain letter is one colour, so an exact rectangle with several colours is a frame.
   if(!p.solid&&sideOf(p)>=3&&p.area===boxArea(p)&&!uniform(sheet,p)&&pixelsOnly(sheet,p)){p.solid=true;p.edge=edgeColors(sheet,p);}
   (p.solid?panels:loose).push(p);
  }
  jobs.forEach((job,j)=>markBackground(sheet,job,origin[j]));
  jobs=next;origin=nextOrigin;
 }
 return {panels,loose};
}
/** False when a rectangle only looks solid because it encloses background, like the letter O. */
function pixelsOnly(sheet,b){for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)if(b.job.isBg[sheet.idx[y*sheet.w+x]])return false;return true;}
/** Most common colour along the outline of an island that is not a rectangle. */
function ringColor(sheet,b){
 const {label,w,h}=b.job,seen=new Map(),ox=b.at.x0,oy=b.at.y0;
 for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++){
  const lx=x-ox,ly=y-oy,i=ly*w+lx;
  if(label[i]!==b.id)continue;
  if(lx&&ly&&lx<w-1&&ly<h-1&&label[i-1]===b.id&&label[i+1]===b.id&&label[i-w]===b.id&&label[i+w]===b.id)continue;
  const c=sheet.idx[y*sheet.w+x];seen.set(c,(seen.get(c)||0)+1);
 }
 return [...seen].sort((a,b)=>b[1]-a[1])[0][0];
}

function markBackground(sheet,job,at){
 const mine=job.own&&pixelsOf(job.own);
 for(let y=0,i=0;y<job.h;y++)for(let x=0,p=(y+at.y0)*sheet.w+at.x0;x<job.w;x++,i++,p++)if(!job.label[i]&&(!mine||mine[i]))sheet.bg[p]=1;
}
const pixelsOf=b=>{const w=b.x1-b.x0,h=b.y1-b.y0,mask=new Uint8Array(w*h),{label,w:W}=b.job;for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)if(label[(y+b.y0-b.at.y0)*W+x+b.x0-b.at.x0]===b.id)mask[i]=1;return mask;};
const cover=(a,b)=>({x0:Math.min(a.x0,b.x0),y0:Math.min(a.y0,b.y0),x1:Math.max(a.x1,b.x1),y1:Math.max(a.y1,b.y1)});
const overlaps=(a,b)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1;

/** A label that touches a frame, or frames that touch each other, form one odd island. Take the frames back out of it. */
function splitFrames(sheet,piece,isCell){
 const w=piece.x1-piece.x0,h=piece.y1-piece.y0,mask=pixelsOf(piece),at={x0:piece.x0,y0:piece.y0},frames=[];
 const place=r=>({x0:r.x0+at.x0,y0:r.y0+at.y0,x1:r.x1+at.x0,y1:r.y1+at.y0});
 // Frames that only meet at a corner come apart by themselves.
 const parts=components(mask,w,h,false).groups.filter(g=>g.area===boxArea(g)&&sideOf(g)>=4&&!uniform(sheet,place(g)));
 if(parts.length>1)for(const g of parts){frames.push(place(g));for(let y=g.y0;y<g.y1;y++)mask.fill(0,y*w+g.x0,y*w+g.x1);}
 for(;;){
  const r=largestRect(mask,w,h);
  if(!r||sideOf(r)<8||r.area<100)break;
  const f=place(r),edge=edgeColors(sheet,f);
  let cell=0;for(const [c,n] of edge.seen)if(isCell[c])cell+=n;
  // Without frame background only a long bar counts, such as a title strip. Anything else is a blocky sprite and stays whole.
  const bar=r.x1-r.x0>=Math.max(sideOf(r)*6,sheet.w*.25)&&sideOf(r)>=16&&r.area>piece.area*.75&&edge.share>=.5&&!uniform(sheet,f);
  if(cell<edge.total*.2&&!bar)break;
  frames.push(f);
  for(let y=r.y0;y<r.y1;y++)mask.fill(0,y*w+r.x0,y*w+r.x1);
 }
 if(!frames.length)return null;
 const {label,groups}=components(mask,w,h),rest=[];
 for(let i=0;i<groups.length;i++){
  const b={...place(groups[i]),area:groups[i].area,id:i+1,job:{label,w,h,isBg:piece.job.isBg},at};
  let cell=false;const colors=new Set();
  for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)if(label[(y-at.y0)*w+x-at.x0]===b.id){const c=sheet.idx[y*sheet.w+x];if(piece.job.isBg?.[c])continue;colors.add(c);if(isCell[c])cell=true;}
  // Something that still shows frame background, or several colours, is a cut-off part of the frame next to it.
  if(cell||colors.size>2){
   const near=frames.map(f=>[f,cover(f,b)]).filter(([f,c])=>f.x0-1<=b.x1&&b.x0<=f.x1+1&&f.y0-1<=b.y1&&b.y0<=f.y1+1&&!frames.some(o=>o!==f&&overlaps(o,c))).sort((a,b)=>boxArea(a[1])-boxArea(a[0])-boxArea(b[1])+boxArea(b[0]))[0];
   if(near)Object.assign(near[0],near[1]);
   if(near||cell)continue;
  }
  rest.push(b);
 }
 return {frames,rest};
}

/** Sorts loose single-colour pieces into lines of text. Returns the text lines and everything else. */
function findText(sheet,pieces){
 const lines=[],rest=[],glyphs=new Map();
 for(const b of pieces){
  const w=b.x1-b.x0,h=b.y1-b.y0;
  b.ink??=inkOf(sheet,b);
  if(b.ink<0||h>64||w>h*8&&h>3||w>120)rest.push(b);
  else{const k=b.ink;if(!glyphs.has(k))glyphs.set(k,[]);glyphs.get(k).push(b);}
 }
 for(const [ink,list] of glyphs){
  list.sort((a,b)=>a.x0-b.x0);
  const parent=list.map((_,i)=>i),find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;};
  // Buckets by height keep this quick on sheets with thousands of letters.
  const rows=new Map();
  list.forEach((b,i)=>{for(let r=b.y0>>5;r<=b.y1>>5;r++){if(!rows.has(r))rows.set(r,[]);rows.get(r).push(i);}});
  for(const row of rows.values())for(let i=0;i<row.length;i++)for(let j=i+1;j<row.length;j++){
   const a=list[row[i]],b=list[row[j]],ha=a.y1-a.y0,hb=b.y1-b.y0,tall=Math.max(ha,hb),gap=b.x0-a.x1;
   if(b.x0-a.x0>200)break;
   if(gap>Math.max(5,tall*1.6)||tall>Math.min(ha,hb)*2)continue;
   if(Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)<Math.min(ha,hb)*.4)continue;
   const p=find(row[i]),q=find(row[j]);if(p!==q)parent[q]=p;
  }
  const groups=new Map();
  list.forEach((b,i)=>{const r=find(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(b);});
  // Dots, commas and quotes are too small to pair up with letters; hand each one to the word beside it.
  const words=[...groups.values()].filter(g=>g.length>1).map(g=>({g,box:g.reduce(cover),tall:Math.max(...g.map(b=>b.y1-b.y0))}));
  for(const [k,g] of groups)if(g.length===1){
   const b=g[0],near=words.find(({box,tall})=>Math.max(b.x1-b.x0,b.y1-b.y0)<=Math.max(tall,4)&&Math.max(box.x0-b.x1,b.x0-box.x1)<=tall*1.6&&Math.max(box.y0-b.y1,b.y0-box.y1)<=Math.max(2,tall*.4));
   if(near){near.g.push(b);groups.delete(k);}
  }
  for(const g of groups.values()){
   const box=g.reduce(cover);
   const tall=Math.max(...g.map(b=>b.y1-b.y0)),full=g.filter(b=>(b.y1-b.y0)*2.2>=tall).length;
   if(full>=3||g.length>=2&&g.length<=4&&box.x1-box.x0>=box.y1-box.y0)lines.push({...box,glyphs:g.length,ink,parts:g,tall});
   else rest.push(...g);
  }
 }
 return {lines,rest};
}
/** The only colour in a piece, or -1 when it has more than one. Background inside letters does not count. */
function inkOf(sheet,b){
 const {label,w}=b.job;let ink=-1;
 for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)if(label[(y-b.at.y0)*w+x-b.at.x0]===b.id){const c=sheet.idx[y*sheet.w+x];if(b.job.isBg?.[c])continue;if(ink<0)ink=c;else if(c!==ink)return -1;}
 return ink;
}

/**
 * The letters of a label with a hard drop shadow, or null for any other piece. The test is exact: every pixel of the
 * darkest colour has to be the rest of the piece moved by one fixed distance, which drawings never are.
 */
function shadowLetters(sheet,b){
 const w=b.x1-b.x0,h=b.y1-b.y0;if(h>80||b.area<8)return null;
 const own=pixelsOf(b),at=i=>sheet.idx[(b.y0+(i/w|0))*sheet.w+b.x0+i%w],light=c=>{const v=sheet.colors[c];return (v&255)+(v>>>8&255)+(v>>>16&255);};
 let size=0;for(let i=0;i<own.length;i++)if(own[i]){if(b.job.isBg?.[at(i)])own[i]=0;else size++;}
 let dark=-1;for(let i=0;i<own.length;i++)if(own[i]&&(dark<0||light(at(i))<light(dark)))dark=at(i);
 const face=new Uint8Array(w*h);let faces=0;for(let i=0;i<own.length;i++)if(own[i]&&at(i)!==dark){if(light(at(i))<light(dark)+150)return null;face[i]=1;faces++;}
 if(!faces||faces===size)return null;
 const fits=(dx,dy)=>{
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
   const u=x-dx,v=y-dy,cast=u>=0&&u<w&&v>=0&&v<h&&face[v*w+u];
   if(!face[i]&&!own[i]===!!cast)return false;
  }
  return true;
 };
 for(let far=1;far<=4;far++)for(const [dx,dy] of [[far,far],[0,far],[far,0],[-far,far]])if(fits(dx,dy))
  return components(face,w,h).groups.map(g=>({x0:g.x0+b.x0+Math.min(0,dx),y0:g.y0+b.y0,x1:g.x1+b.x0+Math.max(0,dx),y1:g.y1+b.y0+dy,area:g.area,job:{isBg:b.job.isBg},at:b.at,ink:sheet.colors.length+dark,from:b}));
 return null;
}
/** Finds text like findText, and also reads labels that have a drop shadow. */
function findLabels(sheet,pieces){
 const plain=[],letters=[];
 for(const b of pieces){const l=b.job.label&&(b.ink??=inkOf(sheet,b))<0?shadowLetters(sheet,b):null;if(l)letters.push(...l);else plain.push(b);}
 const {lines,rest}=findText(sheet,plain);if(!letters.length)return {lines,rest};
 const found=findText(sheet,letters),back=new Map();
 for(const b of letters)back.set(b.from,(back.get(b.from)||0)+1);
 for(const b of found.rest)back.set(b.from,back.get(b.from)-2);
 // A piece is a label when most of its parts read as letters. Otherwise it goes back untouched.
 for(const [b,score] of back)if(score<=0)rest.push(b);
 for(const l of found.lines){const parts=l.parts.filter(p=>back.get(p.from)>0);if(parts.length)lines.push({...l,...parts.reduce(cover),parts});}
 return {lines,rest};
}

/** Real writing has letters of about the same height on one baseline. Fingers, teeth and sparks do not. */
function isWriting(line){
 const sizes=line.parts.map(b=>b.y1-b.y0).sort((a,b)=>a-b),mid=sizes[sizes.length>>1];
 const even=line.parts.filter(b=>Math.abs(b.y1-b.y0-mid)<=Math.max(1,mid*.35)&&line.parts.filter(o=>Math.abs(o.y1-b.y1)<=1).length>=line.parts.length*.4).length;
 return mid>=4&&line.glyphs>=3&&even>=line.glyphs*.6;
}

/** Looks for text inside a box, also behind plain borders. */
function readText(sheet,b,tolerance,depth=0){
 const inner=carve(sheet,b,lookup(sheet,[sheet.colors[edgeColors(sheet,b).main]],tolerance)),pieces=[],sum={lines:0,glyphs:0,text:0,rest:0,tight:false};
 for(const i of inner.islands){
  if(depth<3&&i.area>=boxArea(i)*.97&&sideOf(i)>=5&&!uniform(sheet,i)){const t=readText(sheet,i,tolerance,depth+1);for(const k of ['lines','glyphs','text','rest'])sum[k]+=t[k];}
  else pieces.push({...i,job:inner,at:b});
 }
 const {lines,rest}=findText(sheet,pieces);
 for(const l of lines){if(isWriting(l)){sum.lines++;sum.glyphs+=l.glyphs;sum.text+=boxArea(l);}else sum.rest+=boxArea(l);}
 sum.tight=lines.length===1&&b.y1-b.y0<=12&&['x0','y0','x1','y1'].every(k=>Math.abs(lines[0][k]-b[k])<=2)&&!saturated(sheet.colors[lines[0].ink]);
 for(const r of rest)sum.rest+=r.area>6?boxArea(r):0;
 return sum;
}

const distance=(a,b)=>Math.max(0,a.x0-b.x1,b.x0-a.x1,a.y0-b.y1,b.y0-a.y1);
/** True when a one pixel cut runs between two pieces: the lines on both sides of the gap have exactly the same pixels. */
function sameCut(sheet,b,o){
 const w=b.x1-b.x0,h=b.y1-b.y0,own=pixelsOf(b),{idx,w:W}=sheet;
 const side=(n,at,step)=>{
  const seen=new Set();let hit=0;
  for(let i=0;i<n;i++){const [x,y]=at(i);if(!own[y*w+x])continue;const p=(b.y0+y)*W+b.x0+x;if(idx[p]!==idx[p+step*2])return false;seen.add(idx[p]);hit++;}
  return hit>=8&&seen.size>1;
 };
 return o.y1===b.y0-1&&side(w,i=>[i,0],-W)||o.y0===b.y1+1&&side(w,i=>[i,h-1],W)||o.x1===b.x0-1&&side(h,i=>[0,i],-1)||o.x0===b.x1+1&&side(h,i=>[w-1,i],1);
}
/**
 * Joins loose pieces into sprites. With a number, everything at most that many pixels apart becomes one sprite.
 * With "auto", a small detached part goes to the bigger piece next to it, and so does a bigger part that was
 * cut off by a one pixel gap. Two big pieces stay apart even when only one pixel separates them.
 */
function joinPieces(sheet,pieces,gap){
 if(!pieces.length)return [];
 if(gap==='auto'){
  const list=[...pieces].sort((a,b)=>boxArea(b)-boxArea(a)),groups=[];
  for(const b of list){
   let best=null,least=Infinity;
   for(const g of groups){
    const body=g.body,d=distance(b,body),side=Math.max(body.x1-body.x0,body.y1-body.y0),minor=boxArea(b)<=boxArea(body)*.3,small=minor&&Math.max(b.x1-b.x0,b.y1-b.y0)<=20;
    const shared=Math.max(0,Math.min(b.x1,body.x1)-Math.max(b.x0,body.x0))*Math.max(0,Math.min(b.y1,body.y1)-Math.max(b.y0,body.y0));
    const tiny=side<=16&&d<=2;
    if((shared>=boxArea(b)*.6||small&&d<=Math.max(2,Math.min(10,side*.16))||tiny||minor&&d===1&&sameCut(sheet,b,body))&&d<least){least=d;best=g;}
   }
   if(best)best.box=cover(best.box,b);else groups.push({body:b,box:{x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1}});
  }
  return groups.map(g=>g.box);
 }
 const area=pieces.reduce(cover),grow=Math.max(0,gap)/2,before=Math.ceil(grow),after=Math.floor(grow);
 const r={x0:area.x0-before,y0:area.y0-before,x1:area.x1+after,y1:area.y1+after},w=r.x1-r.x0,h=r.y1-r.y0,mask=new Uint8Array(w*h),wide=new Uint8Array(w*h);
 for(const b of pieces){const own=pixelsOf(b),bw=b.x1-b.x0;for(let i=0;i<own.length;i++)if(own[i])mask[(b.y0-r.y0+(i/bw|0))*w+b.x0-r.x0+i%bw]=1;}
 for(let y=0;y<h;y++)for(let x=0,last=-1e9;x<w+before;x++){if(x<w&&mask[y*w+x])last=x;const t=x-before;if(t>=0&&t<w&&last>=t-after)wide[y*w+t]=1;}
 mask.fill(0);
 for(let x=0;x<w;x++)for(let y=0,last=-1e9;y<h+before;y++){if(y<h&&wide[y*w+x])last=y;const t=y-before;if(t>=0&&t<h&&last>=t-after)mask[t*w+x]=1;}
 const {label}=components(mask,w,h),groups=new Map();
 for(const b of pieces){
  const own=pixelsOf(b),i=own.indexOf(1),bw=b.x1-b.x0,k=label[(b.y0-r.y0+(i/bw|0))*w+b.x0-r.x0+i%bw];
  groups.set(k,groups.has(k)?cover(groups.get(k),b):{x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1});
 }
 return [...groups.values()];
}

/** Top to bottom in rows, left to right inside a row. */
export function readingOrder(boxes){
 const left=[...boxes].sort((a,b)=>a.y0-b.y0||a.x0-b.x0),out=[];
 while(left.length){
  const first=left[0],row=[],keep=[];
  for(const b of left){
   const shared=Math.min(b.y1,first.y1)-Math.max(b.y0,first.y0);
   (shared>=Math.min(b.y1-b.y0,first.y1-first.y0)*.5?row:keep).push(b);
  }
  out.push(...row.sort((a,b)=>a.x0-b.x0||a.y0-b.y0));left.splice(0,left.length,...keep);
 }
 return out;
}

/** The part of a box that is not background, or null when nothing is left. */
export function contentBox(bg,W,b){
 let x0=b.x1,y0=b.y1,x1=b.x0,y1=b.y0;
 for(let y=b.y0;y<b.y1;y++)for(let x=b.x0,p=y*W+x;x<b.x1;x++,p++)if(!bg[p]){if(x<x0)x0=x;if(x>=x1)x1=x+1;if(y<y0)y0=y;y1=y+1;}
 return x1>x0?{x0,y0,x1,y1}:null;
}

/**
 * Finds every sprite on a sheet.
 * Returns boxes in reading order ({x0,y0,x1,y1,kind}) where kind is sprite, text, line or empty,
 * the colours that were treated as background, and a mask with 1 for every background pixel.
 *
 * gap: 'auto', or join loose pieces at most this many pixels apart.
 * frames: false ignores panels and cuts every drawing on its own.
 * holes: true clears background colour enclosed by a drawing, false keeps it. 'auto' clears key colours
 * such as magenta and keeps black, white and grey, which are often eyes, teeth or outlines.
 */
export function detect(sheet,{page,cells,tolerance=3,gap='auto',frames=true,holes='auto'}={}){
 page??=findPage(sheet,tolerance);
 sheet.bg=new Uint8Array(sheet.w*sheet.h);
 let {panels,loose}=findPanels(sheet,page,tolerance);
 cells??=findCellColors(sheet,panels,loose,tolerance);
 if(!frames){
  const at={x0:0,y0:0},job=carve(sheet,{x0:0,y0:0,x1:sheet.w,y1:sheet.h},lookup(sheet,[...page,...cells],tolerance));
  sheet.bg.fill(0);markBackground(sheet,job,at);panels=[];loose=job.islands.map(b=>({...b,job,at}));
 }
 const isCell=lookup(sheet,cells,tolerance),boxes=[],pieces=[];
 const add=(b,kind)=>boxes.push({x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1,kind});
 const split=[];
 for(const b of loose){
  // A strip one or two pixels tall that still shows frame background is a frame too, not a ruled line.
  if(frames&&sideOf(b)<3&&b.area===boxArea(b)&&!uniform(sheet,b)){const edge=edgeColors(sheet,b);if([...edge.seen.keys()].some(c=>isCell[c])){panels.push({...b,edge});continue;}}
  const s=frames&&sideOf(b)>=10&&inkOf(sheet,b)<0?splitFrames(sheet,b,isCell):null;
  if(!s){split.push(b);continue;}
  panels.push(...s.frames.map(f=>({...f,on:b.job,edge:edgeColors(sheet,f),flat:uniform(sheet,f)})));split.push(...s.rest);
 }
 const real=[];
 for(const p of panels){
  let cell=0;for(const [c,n] of p.edge.seen)if(isCell[c])cell+=n;
  p.cell=cell>0||p.key!==undefined;
  if(p.flat&&!isCell[p.edge.main]&&p.job){pieces.push(p);continue;}
  // A small rectangle that overlaps the box of a much bigger loose drawing is a part of it, such as a speech balloon over a head.
  if(!p.cell&&p.job&&loose.some(o=>boxArea(p)<=boxArea(o)*.3&&distance(o,p)<1)){pieces.push(p);continue;}
  if(sideOf(p)>=PANEL&&!p.flat){
   const t=readText(sheet,p,tolerance);
   if(cell>=p.edge.total*.1?t.lines>=3&&t.glyphs>=25&&t.rest<t.text*.1||t.tight&&t.glyphs>=2&&!t.rest:(t.glyphs>=8||t.tight)&&t.rest<t.text*6){add(p,'text');continue;}
  }
  real.push(p);
 }
 pieces.push(...split);
 const {lines,rest}=findLabels(sheet,pieces),sprites=[],inks=new Map();
 // Tall letters only count as text when the same colour is also used for small text. Two to four shapes in a row
 // that do not read as writing are only a label when they are about as small as the real labels.
 const written=lines.filter(l=>l.tall<=32&&isWriting(l)),small=new Set(written.map(l=>l.ink)),most=Math.max(0,...written.map(l=>l.tall));
 for(let i=lines.length;i--;){const l=lines[i];if(l.tall>40&&(!small.has(l.ink)||l.tall>most*2)||most&&l.tall>most*1.5&&!isWriting(l))rest.push(...new Set(lines.splice(i,1)[0].parts.map(p=>p.from||p)));}
 // On a sheet made of frames, a strip without any frame is a title bar; loose art on it is decoration.
 const under=b=>{const back=(b.job||b.on)?.isBg,p=back&&[[b.x0-1,b.y0],[b.x1,b.y1-1],[b.x0,b.y0-1],[b.x1-1,b.y1]].find(([x,y])=>x>=0&&y>=0&&x<sheet.w&&y<sheet.h&&back[sheet.idx[y*sheet.w+x]]);return p?sheet.idx[p[1]*sheet.w+p[0]]:-1;};
 const framed=new Set(real.filter(p=>p.cell).map(under)),titled=new Set(lines.map(l=>under(l.parts[0])));
 const bodies=rest.filter(b=>b.ink<0),made=real.length>=10&&real.length>bodies.filter(b=>sideOf(b)>=PANEL).length;
 const heading=b=>made&&framed.size&&titled.has(under(b))&&!framed.has(under(b));
 // A plain bar that lines up with the frame beside it belongs to that strip of frames.
 const inStrip=b=>b.area===boxArea(b)&&real.some(p=>distance(p,b)<=2&&(p.y0===b.y0&&p.y1===b.y1||p.x0===b.x0&&p.x1===b.x1));
 const signs=boxes.length;
 for(const l of lines){add(l,'text');inks.set(l.ink,Math.max(inks.get(l.ink)||0,l.y1-l.y0));}
 for(const b of rest){
  const w=b.x1-b.x0,h=b.y1-b.y0,flat=b.ink>=0;
  if(inStrip(b))sprites.push(b);
  else if((flat||made)&&Math.max(w,h)>=24&&(Math.min(w,h)<=2||b.area<w*h*(w>=h*4||h>=w*4?.14:.06)))add(b,'line');
  else if(heading(b))add(b,'text');
  // The same goes for loose single-colour bits: arrows, equal signs, colour keys.
  else if(made&&flat&&!(b.area===w*h&&sideOf(b)>=8))add(b,'text');
  else if(flat&&bodies.some(o=>o!==b&&boxArea(o)>boxArea(b)*3&&distance(o,b)<=Math.min(10,Math.max(o.x1-o.x0,o.y1-o.y0)*.16))&&!lines.some(l=>l.ink===b.ink&&distance(l,b)<=6))sprites.push(b);
  else if(flat&&inks.has(b.ink)&&(h<=inks.get(b.ink)*1.5&&w<=Math.max(h*3,16)||lines.some(l=>l.ink===b.ink&&distance(l,b)<=14&&Math.max(w,h)<=(l.y1-l.y0)*3)))add(b,'text');
  else if(!flat&&h<=80&&b.area>=60){const t=readText(sheet,b,tolerance);if(t.glyphs>=3&&t.rest<t.text*.5)add(b,'text');else sprites.push(b);}
  else sprites.push(b);
 }
 // A sheet with nothing but one-colour shapes is a set of icons or letters, not a page of labels.
 if(!sprites.length&&!real.length&&pieces.length){boxes.length=signs;sprites.push(...pieces);}
 for(const b of sprites)if(b.job?.isBg)for(let y=b.y0;y<b.y1;y++)for(let x=b.x0,i=y*sheet.w+x;x<b.x1;x++,i++)if(b.job.isBg[sheet.idx[i]]&&clears(holes,sheet.colors[sheet.idx[i]]))sheet.bg[i]=1;
 // Gaps between tiles can come out as pieces of their own; a piece of plain transparency is not a sprite.
 const clear=sheet.colors.indexOf(0);if(clear>=0)for(let i=0;i<sheet.bg.length;i++)if(sheet.idx[i]===clear)sheet.bg[i]=1;
 for(const b of joinPieces(sheet,sprites,gap))if(contentBox(sheet.bg,sheet.w,b))add(b,'sprite');
 for(const p of real){
  if(!p.cell&&heading(p)){add(p,'text');continue;}
  clearFrame(sheet,p,isCell,holes,tolerance);
  if(contentBox(sheet.bg,sheet.w,p))add(p,'sprite');else add(p,'empty');
 }
 return {boxes:readingOrder(boxes),page,cells,bg:sheet.bg};
}
const clears=(holes,color)=>holes==='auto'?color===0||saturated(color):holes;
/** Makes the background of one frame transparent. */
function clearFrame(sheet,p,isCell,holes,tolerance){
 const {idx,bg,w:W,colors}=sheet,seen=new Map();
 for(const [c,n] of p.edge.seen)if(isCell[c])seen.set(c,n);
 if(!seen.size){for(let y=p.y0;y<p.y1;y++)for(let x=p.x0;x<p.x1;x++){const c=idx[y*W+x];if(isCell[c])seen.set(c,(seen.get(c)||0)+1);}}
 if(p.key!==undefined)seen.clear(),seen.set(p.key,1);
 if(!seen.size)return;
 const key=[...seen].sort((a,b)=>b[1]-a[1])[0][0],is=lookup(sheet,[colors[key]],tolerance);
 if(clears(holes,colors[key])){for(let y=p.y0;y<p.y1;y++)for(let x=p.x0,i=y*W+x;x<p.x1;x++,i++)if(is[idx[i]])bg[i]=1;}
 else markBackground(sheet,carve(sheet,p,is),p);
}

/** Cells of a plain grid. Takes a cell size, or a number of columns and rows. Cut-off cells at the edge are left out. */
export function gridBoxes(W,H,{width,height,columns,rows,margin=0,spacing=0}){
 const whole=(n,least)=>Number.isInteger(n)&&n>=least;
 if(!whole(margin,0)||!whole(spacing,0))throw new Error('margin and spacing need whole numbers, 0 or more');
 if(columns||rows){
  if(!whole(columns,1)||!whole(rows,1))throw new Error('columns and rows need whole numbers, 1 or more');
  width=Math.floor((W-margin*2-spacing*(columns-1))/columns);height=Math.floor((H-margin*2-spacing*(rows-1))/rows);
 }else{
  if(!whole(width,1)||!whole(height,1))throw new Error('cell width and height need whole numbers, 1 or more');
  columns=Math.floor((W-margin*2+spacing)/(width+spacing));rows=Math.floor((H-margin*2+spacing)/(height+spacing));
 }
 if(width<1||height<1||columns<1||rows<1)throw new Error('these cells do not fit on the sheet');
 if(columns*rows>20000)throw new Error('that is more than 20,000 cells. make them bigger');
 const boxes=[];
 for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){const x0=margin+x*(width+spacing),y0=margin+y*(height+spacing);boxes.push({x0,y0,x1:x0+width,y1:y0+height});}
 return boxes;
}

/** The separate drawings inside a box, or just the box when there is only one. */
export function splitBox(bg,W,box){
 const w=box.x1-box.x0,h=box.y1-box.y0,mask=new Uint8Array(w*h);
 for(let y=0,i=0;y<h;y++)for(let x=0,p=(y+box.y0)*W+box.x0;x<w;x++,i++,p++)mask[i]=bg[p]?0:1;
 const {groups}=components(mask,w,h);
 if(groups.length<2)return [box];
 // The same rule as for loose pieces: small bits stay with the drawing next to them.
 const parts=joinPieces(null,groups,'auto');
 return parts.length<2?[box]:readingOrder(parts.map(g=>({x0:g.x0+box.x0,y0:g.y0+box.y0,x1:g.x1+box.x0,y1:g.y1+box.y0})));
}

/** Copies a box out of the sheet. Background pixels become fully transparent, every other pixel stays exactly as it was. */
export function cutBox(rgba,bg,W,b){
 const w=b.x1-b.x0,h=b.y1-b.y0,out=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++){
  const from=(y+b.y0)*W+b.x0;
  out.set(rgba.subarray(from*4,(from+w)*4),y*w*4);
  for(let x=0;x<w;x++)if(bg[from+x])out.fill(0,(y*w+x)*4,(y*w+x)*4+4);
 }
 return {w,h,rgba:out};
}

/** File names for a list of sprites, numbered in the order given. */
export function spriteNames(sheet,count){const digits=Math.max(3,String(count).length);return Array.from({length:count},(_,i)=>sheet+'_'+String(i+1).padStart(digits,'0')+'.png');}
/** Sheet names without extension or characters that Windows does not allow, each used once. */
export function sheetNames(files){
 const used=new Set();
 return files.map(file=>{
  const base=file.replace(/\.[a-z0-9]+$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,100)||'sheet';
  let name=base;for(let i=2;used.has(name.toLowerCase());i++)name=base+'-'+i;
  used.add(name.toLowerCase());return name;
 });
}

const crcTable=Uint32Array.from({length:256},(_,c)=>{for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0;});
export const crc32=(...parts)=>{let c=-1;for(const b of parts)for(let i=0;i<b.length;i++)c=(c>>>8)^crcTable[(c^b[i])&255];return (c^-1)>>>0;};

/** A PNG with 8 bits per channel. `deflate` returns zlib data for the filtered rows. */
export async function encodePng({w,h,rgba},deflate){
 const raw=new Uint8Array((w*4+1)*h);
 for(let y=0;y<h;y++)raw.set(rgba.subarray(y*w*4,(y+1)*w*4),y*(w*4+1)+1);
 const head=new Uint8Array(13),v=new DataView(head.buffer);v.setUint32(0,w);v.setUint32(4,h);head[8]=8;head[9]=6;
 const parts=[Uint8Array.of(137,80,78,71,13,10,26,10)];
 for(const [type,data] of [['IHDR',head],['IDAT',await deflate(raw)],['IEND',new Uint8Array()]]){
  const name=Uint8Array.from(type,c=>c.charCodeAt(0)),size=new Uint8Array(4),sum=new Uint8Array(4);
  new DataView(size.buffer).setUint32(0,data.length);new DataView(sum.buffer).setUint32(0,crc32(name,data));
  parts.push(size,name,data,sum);
 }
 const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}
 return out;
}

/** Builds a ZIP without compressing again: PNG files are compressed already. Returns the parts of the file. */
export function zipFiles(files,date=new Date()){
 if(files.length>65535)throw new Error('a zip can hold 65,535 sprites at most');
 const parts=[],central=[],text=new TextEncoder();let at=0;
 const time=date.getHours()<<11|date.getMinutes()<<5|date.getSeconds()>>1,day=(date.getFullYear()-1980)<<9|date.getMonth()+1<<5|date.getDate();
 for(const {name,data} of files){
  const label=text.encode(name),local=new DataView(new ArrayBuffer(30)),entry=new DataView(new ArrayBuffer(46)),sum=crc32(data);
  local.setUint32(0,0x04034b50,true);entry.setUint32(0,0x02014b50,true);entry.setUint16(4,20,true);
  for(const [v,o] of [[local,4],[entry,6]]){
   v.setUint16(o,20,true);v.setUint16(o+2,0x800,true);v.setUint16(o+6,time,true);v.setUint16(o+8,day,true);
   v.setUint32(o+10,sum,true);v.setUint32(o+14,data.length,true);v.setUint32(o+18,data.length,true);v.setUint16(o+22,label.length,true);
  }
  entry.setUint32(42,at,true);
  parts.push(new Uint8Array(local.buffer),label,data);central.push(new Uint8Array(entry.buffer),label);
  at+=30+label.length+data.length;
 }
 const size=central.reduce((n,p)=>n+p.length,0),end=new DataView(new ArrayBuffer(22));
 if(at+size>0xfffffffe)throw new Error('this zip would be larger than 4 gb. save fewer sheets at once');
 end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,size,true);end.setUint32(16,at,true);
 return [...parts,...central,new Uint8Array(end.buffer)];
}
