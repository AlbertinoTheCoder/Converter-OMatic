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
 const drawings=loose.filter(b=>sideOf(b)>=PANEL&&inkOf(sheet,b)<0).length;
 if(groups.length&&(plain(groups[0])?groups[0].n<Math.max(3,drawings):groups[0].color!==0&&groups[0].n<2&&drawings>=10))return [];
 return groups.filter((g,i)=>!i||g.n>=2&&g.n>=groups[0].n*.05&&g.area>=groups[0].area*.04&&!plain(g)).map(g=>g.color);
}

const PANEL=6;
/** Opens containers until only real frames and loose pieces are left. */
/** True when a gap runs through almost the whole height or width of a piece: two frames that only a stray line connects. */
function parted(b){
 const w=b.x1-b.x0,h=b.y1-b.y0,lost=boxArea(b)-b.area;if(lost<Math.min(w,h)*.9)return false;
 const own=pixelsOf(b),cols=new Uint32Array(w),rows=new Uint32Array(h);for(let i=0;i<own.length;i++)if(!own[i]){cols[i%w]++;rows[i/w|0]++;}
 return cols.some((n,x)=>n>=h*.9&&x>=PANEL&&x<w-PANEL)||rows.some((n,y)=>n>=w*.9&&y>=PANEL&&y<h-PANEL);
}
function findPanels(sheet,page,tolerance){
 const isPage=lookup(sheet,page,tolerance),panels=[],loose=[],known=new Map();
 let jobs=[carve(sheet,{x0:0,y0:0,x1:sheet.w,y1:sheet.h},isPage)],origin=[{x0:0,y0:0}];
 const top=jobs[0];
 while(jobs.length){
  const found=[];
  jobs.forEach((job,j)=>{
   for(const b of job.islands){
    b.job=job;b.at=origin[j];
    b.solid=b.area>=boxArea(b)*.97&&sideOf(b)>=PANEL&&!parted(b);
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
   p.inner=carve(sheet,p,v.is);let own=0;const bars=p.inner.islands;
   // Bars that run from side to side are stripes of one picture. Frames have some container around them.
   if(bars.length>1&&(bars.every(i=>i.x0===p.x0&&i.x1===p.x1)||bars.every(i=>i.y0===p.y0&&i.y1===p.y1))){p.striped=true;continue;}
   v.panels++;
   for(const i of p.inner.islands){
    if(i.area>=boxArea(i)*.97&&sideOf(i)>=PANEL&&!uniform(sheet,i)){own++;v.rects++;v.rect+=boxArea(i);const e=edgeColors(sheet,i).main;if((isPage[e]||p.job.isBg[e])&&boxArea(i)>=boxArea(p)*.6)p.outline=i;if(p.edge.share>=.95&&boxArea(i)>=boxArea(p)*.6&&(!e||saturated(sheet.colors[e])))v.ringed++;}
    else v.rest+=boxArea(i);
   }
   if(own>1)v.several++;
  }
  const container=m=>{const v=votes.get(m);return !!v&&(isPage[m]||v.rect>v.rest*1.5&&(v.rects>=v.panels*1.2||v.ringed>=v.panels*.7||v.rects>=v.panels*.8&&v.several>=v.panels*.1));};
  const outer=[...votes.keys()].filter(container),next=[],nextOrigin=[];
  // Outlined frames that share a border come out as rectangles of plain page next to each other.
  const plainCell=p=>p.solid&&!p.flat&&p.job!==top&&isPage[p.edge.main]&&p.edge.share>=.5&&!p.job.isBg[p.edge.main];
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
   if(p.solid&&!p.flat&&!p.striped&&p.edge.share>=.5&&(p.outline||container(p.edge.main)||big)){next.push(p.inner);nextOrigin.push(p);continue;}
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
  if(cell&&colors.size===1&&b.area<=8)continue;
  // Something that still shows frame background, or several colours, is a cut-off part of the frame next to it.
  if(cell||colors.size>2){
   // The last row of several frames that slipped a little to the side is one long line. Every frame takes its share.
   const under=b.y1-b.y0===1?frames.filter(f=>(b.y0===f.y1||b.y1===f.y0)&&Math.min(b.x1,f.x1)-Math.max(b.x0,f.x0)>=(f.x1-f.x0)*.9):[];
   if(under.length){for(const f of under){f.y0=Math.min(f.y0,b.y0);f.y1=Math.max(f.y1,b.y1);}continue;}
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

/** Side of the biggest square that fits inside a piece: the thickness of its lines. */
function strokeOf(b){
 if(b.stroke||!b.job.label)return b.stroke||0;
 const own=pixelsOf(b),w=b.x1-b.x0,size=new Uint16Array(own.length);let most=0;
 for(let i=0;i<own.length;i++)if(own[i]){const x=i%w;size[i]=x&&i>=w?Math.min(size[i-1],size[i-w],size[i-w-1])+1:1;if(size[i]>most)most=size[i];}
 return b.stroke=most;
}
/**
 * Decides which lines are labels. A label needs proof: real writing in a colour that is used for writing, or a few
 * letters that are as tall and as thin as that writing. Without it the pieces are art, because a label that gets
 * exported is a smaller mistake than a drawing that goes missing.
 */
function sortLines(lines,rest,made){
 // A sheet made of frames holds its art in the frames. What lies between them is writing unless it is very tall.
 if(made){
  const written=lines.filter(l=>l.tall<=32&&isWriting(l)),small=new Set(written.map(l=>l.ink)),most=Math.max(0,...written.map(l=>l.tall));
  const art=lines.filter(l=>l.tall>40&&(!small.has(l.ink)||l.tall>most*2)||most&&l.tall>most*1.5&&!isWriting(l));
  return {labels:lines.filter(l=>!art.includes(l)),lettering:[],rest:[...rest,...new Set(art.flatMap(l=>l.parts.map(p=>p.from||p)))],beside:()=>false};
 }
 const total=new Map(),read=new Map(),count=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
 for(const b of rest)if(b.ink>=0)count(total,b.ink,1);
 for(const l of lines){l.writing=isWriting(l);count(total,l.ink,l.glyphs);if(l.writing)count(read,l.ink,l.glyphs);}
 // A colour with only a word or two has to look like the sheet's main writing, or nothing else may use that colour.
 const much=lines.filter(l=>l.writing&&read.get(l.ink)>=8),thick=Math.max(0,...much.flatMap(l=>l.parts.map(strokeOf)));
 const even=l=>l.glyphs>=5&&l.parts.filter(b=>l.parts.filter(o=>o.y1===b.y1).length>l.glyphs/2).length>=l.glyphs*.75;
 const known=l=>read.get(l.ink)>=8||even(l)||read.get(l.ink)>=total.get(l.ink)*.6&&(!much.length||l.parts.every(b=>strokeOf(b)<=thick));
 const sure=lines.filter(l=>l.writing&&l.glyphs>=4&&known(l)),sizes=sure.flatMap(l=>Array(l.glyphs).fill(l.tall)).sort((a,b)=>a-b),usual=sizes[sizes.length>>1]||0;
 // Writing far bigger than the labels, in a colour no label uses, is lettering that belongs to the art.
 const small=new Set(sure.filter(l=>l.tall<=usual*2).map(l=>l.ink)),lettering=usual?lines.filter(l=>l.writing&&l.glyphs>=4&&l.tall>usual*2.5&&!small.has(l.ink)):[];
 const labels=sure.filter(l=>!lettering.includes(l)),fonts=new Map();
 for(const l of labels){const f=fonts.get(l.ink)||{sizes:new Set(),stroke:0};f.sizes.add(l.tall);f.stroke=Math.max(f.stroke,...l.parts.map(strokeOf));fonts.set(l.ink,f);}
 const like=(b,tall,least)=>{const f=fonts.get(b.ink);return !!f&&strokeOf(b)<=f.stroke&&[...f.sizes].some(s=>tall<=s*1.25&&tall>=s*least);};
 for(const l of lines)if(!sure.includes(l)&&l.parts.every(b=>like(b,l.tall,.7))&&(l.writing||l.glyphs>5||l.parts[0].from||l.parts.every(b=>l.y1-b.y1<=1&&b.y0-l.y0<=1)))labels.push(l);
 const back=new Set(lines.filter(l=>!labels.includes(l)).flatMap(l=>l.parts.map(p=>p.from||p)));
 // A dot, arrow or bracket on the same line as a label belongs to it, and so does the dot right under a question mark.
 const under=(l,b)=>b.y1-b.y0<=l.tall*.4&&b.x0>=l.x0-1&&b.x1<=l.x1+1&&b.y0>=l.y1&&b.y0-l.y1<=2;
 const beside=b=>like(b,b.y1-b.y0,0)&&labels.some(l=>l.ink===b.ink&&(under(l,b)||distance(l,b)<=Math.max(4,l.tall*1.5)&&Math.min(l.y1,b.y1)-Math.max(l.y0,b.y0)>=Math.min(l.tall,b.y1-b.y0)*.5));
 return {labels,lettering,rest:[...rest,...back],beside};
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

/** True when a thin piece is made of long straight lines, like a ruler or an empty box. A loose string is not. */
function isRuled(b){
 const own=pixelsOf(b),w=b.x1-b.x0,h=b.y1-b.y0;let straight=0;
 const runs=(n,m,at)=>{for(let j=0;j<m;j++)for(let i=0,s=0;i<=n;i++)if(i<n&&own[at(i,j)])s++;else{if(s>=12)straight+=s;s=0;}};
 runs(w,h,(i,j)=>j*w+i);runs(h,w,(i,j)=>i*w+j);
 return straight>=b.area*.7;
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
/** True when some pixels of two pieces are at most `far` apart. The boxes of thin or slanted pieces say little about that. */
function closeTo(b,o,far){
 if(!b.job?.label||!o.job?.label)return true;
 const own=pixelsOf(b),w=b.x1-b.x0,h=b.y1-b.y0,{label,w:W}=o.job;
 for(let y=Math.max(o.y0,b.y0-far);y<Math.min(o.y1,b.y1+far);y++)for(let x=Math.max(o.x0,b.x0-far);x<Math.min(o.x1,b.x1+far);x++){
  if(label[(y-o.at.y0)*W+x-o.at.x0]!==o.id)continue;
  for(let v=Math.max(0,y-b.y0-far);v<=Math.min(h-1,y-b.y0+far);v++)for(let u=Math.max(0,x-b.x0-far);u<=Math.min(w-1,x-b.x0+far);u++)if(own[v*w+u])return true;
 }
 return false;
}
const wide=b=>b.x1-b.x0,high=b=>b.y1-b.y0,longest=b=>Math.max(wide(b),high(b));
/** Merges items whose boxes are close, nearest first. `may(a,b,d)` decides about two groups; returns the groups. */
function chain(items,far,may){
 const parent=items.map((_,i)=>i),find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;},sets=items.map(b=>({box:{x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1},of:[b]})),pairs=[];
 const order=items.map((b,i)=>i).sort((a,b)=>items[a].x0-items[b].x0),most=Math.max(0,...items.map(wide));
 for(let i=0;i<order.length;i++)for(let j=i+1;j<order.length;j++){const a=items[order[i]],b=items[order[j]];if(b.x0-a.x0>most+far)break;const d=distance(a,b);if(d<=far)pairs.push([d,order[i],order[j]]);}
 for(const [d,i,j] of pairs.sort((a,b)=>a[0]-b[0])){const p=find(i),q=find(j);if(p===q||!may(sets[p],sets[q],d))continue;parent[q]=p;sets[p]={box:cover(sets[p].box,sets[q].box),of:[...sets[p].of,...sets[q].of]};}
 return sets.filter((_,i)=>find(i)===i);
}
/** Loose bits of one colour that together form a drawing of their own, such as the eyes and mouth of a face without the face. */
function findSwarms(pieces){
 const inks=new Map();
 for(const b of pieces)if(b.ink>=0&&longest(b)<=16&&Math.min(wide(b),high(b))<=12){if(!inks.has(b.ink))inks.set(b.ink,[]);inks.get(b.ink).push(b);}
 const others=pieces.filter(b=>longest(b)>16),found=[];
 for(const list of inks.values())if(list.length>=5&&list.length<400)for(const s of chain(list,7,()=>true)){
  if(s.of.length<5||s.of.length>30||longest(s.box)>48)continue;
  // Bits spread over a body, like sparks around a figure, stay with that body.
  if(!others.some(o=>distance(o,s.box)<1))found.push(s.of);
 }
 return found;
}
/** Puts frames back together that fall into bits: dissolving figures, bursts of sparks, pairs of eyes. */
function gather(boxes){
 const crumb=b=>longest(b)<=3,big=b=>longest(b)>20;
 const shared=(a,b)=>Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0))*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
 const joined=list=>list.length>1?list.reduce(cover):list[0];
 const bits=boxes.filter(b=>longest(b)<=4);
 boxes=[...boxes.filter(b=>!bits.includes(b)),...chain(bits,1,()=>true).map(s=>s.box)];
 // 1. Crumbs hold what lies around them together, but never pull two big pieces to each other.
 let sets=chain(boxes,3,(a,b,d)=>(a.of.some(crumb)||b.of.some(crumb))&&!(big(a.box)&&big(b.box)&&shared(a.box,b.box)<Math.min(boxArea(a.box),boxArea(b.box))*.2));
 const dust=sets.filter(s=>s.of.filter(crumb).length>=3),stray=sets.filter(s=>!dust.includes(s)&&s.of.every(crumb));
 for(const s of sets)if(s.of.length>1&&!dust.includes(s)&&!s.of.every(crumb)){s.split=true;}
 let out=sets.flatMap(s=>s.split?s.of:[s.box]);
 // 2. What is left of a figure that is nearly gone: single crumbs close to each other.
 const loose=out.filter(b=>crumb(b)||dust.some(s=>s.box===b)&&longest(b)<=24);
 if(loose.length>=6)out=[...out.filter(b=>!loose.includes(b)),...chain(loose,9,(a,b)=>longest(cover(a.box,b.box))<=64).map(s=>s.box)];
 out=joinPairs(out,joined);
 return out.filter(b=>longest(b)>4||!out.some(o=>o!==b&&longest(o)>16&&b.x0>=o.x0&&b.x1<=o.x1&&b.y0>=o.y0&&b.y1<=o.y1));
}
/** Finds rows of frames at equal steps in which some frames fall into bits. Everything inside one step is one frame. */
function findSteps(boxes){
 const small=b=>longest(b)<=16;
 const anchors=boxes.filter(b=>high(b)>=20&&wide(b)>=16).sort((a,b)=>a.x0-b.x0),done=new Set(),made=[],runs=[];
 const level=(a,b)=>Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>=Math.min(high(a),high(b))*.6;
 for(const first of anchors){
  const row=anchors.filter(b=>b.x0>=first.x0&&level(first,b)),second=row.find(b=>b.x0>=first.x1-2);
  if(!second||second.x0-first.x0>wide(first)*1.5+8)continue;
  const run=[first,second];
  for(;;){const n=run.length,mean=(run[n-1].x0-first.x0)/(n-1),next=row.find(b=>Math.abs(b.x0-run[n-1].x0-mean)<=5);if(!next)break;run.push(next);}
  if(run.length>=3&&!run.some((b,i)=>i&&b.x0<run[i-1].x1-1))runs.push(run);
 }
 // Two rows close below each other: the frames beside this one show where the upper row ends.
 const storeys=(cell,from,to,pace)=>{
  const list=[...cell].sort((a,b)=>a.y0-b.y0),solid=boxes.filter(b=>sideOf(b)>=8&&b.area>=40);let end=list[0].y1;
  for(let i=1;i<list.length;i++){
   const a=end,b=list[i].y0;end=Math.max(end,list[i].y1);if(b-a<2)continue;
   const beside=solid.filter(p=>!cell.includes(p)&&p.x1>from-pace*4&&p.x0<to+pace*4&&p.y1>=a&&p.y1<b&&p.y0<a&&solid.some(q=>!cell.includes(q)&&q.y0>p.y1&&q.y0<=b&&q.y1>b&&q.x0<p.x1&&p.x0<q.x1));
   if(beside.length>=3)return [list.slice(0,i),list.slice(i)];
  }
  return [cell];
 };
 // The longest row knows the step best.
 for(const run of runs.sort((a,b)=>b.length-a.length)){
  if(run.some(b=>done.has(b)))continue;
  const mid=(run.length-1)/2,pace=run.reduce((t,b,i)=>t+b.x0*(i-mid),0)/run.reduce((t,b,i)=>t+(i-mid)**2,0),left=Math.min(...run.map((b,i)=>b.x0-i*pace)),band=run.reduce(cover),middle=b=>(b.y0+b.y1)/2;
  for(let k=0,broken=false;;k++){
   const from=left+k*pace-3,to=from+pace,cell=boxes.filter(b=>!done.has(b)&&b.x0>=from&&b.x0<to&&middle(b)>=band.y0-3&&middle(b)<=band.y1+3);
   const last=k>=run.length&&!boxes.some(b=>b.x0>=to&&b.x0<to+pace&&middle(b)>=band.y0&&middle(b)<=band.y1),fits=cell.length&&!cell.some(b=>b.x1>to+(last?6:2)||b.y0<band.y0-8||b.y1>band.y1+8);
   // Past the last known frame the row goes on only as long as the next piece starts where the step says.
   if(!cell.length||k>=run.length&&(!fits||cell.every(b=>b.x0>from+pace*.4)))break;
   // A frame is in bits when most of it is dust or no piece fills much of it, and also when it follows such a frame.
   const dusty=cell.map(b=>b.area).sort((a,b)=>a-b)[cell.length>>1]<=10,bits=k<run.length?Math.max(...cell.map(boxArea))<boxArea(cell.reduce(cover))*.7:broken;
   broken=fits&&cell.length>1&&(cell.length>3&&cell.filter(small).length>=cell.length*.6&&dusty||cell.some(small)&&bits);
   if(broken){made.push(...storeys(cell,from,to,pace));for(const b of cell)done.add(b);}
  }
 }
 return made;
}
/** How far the bits move from one frame to the next, with the frames lined up by their left or right sides. */
function drift(a,b){
 if(!a.length||!b.length)return Infinity;
 const p=a.reduce(cover),q=b.reduce(cover),sum=dx=>{const to=(f,g,d)=>f.reduce((n,o)=>n+Math.min(24,...g.map(r=>Math.abs(o.x0+o.x1-r.x0-r.x1-2*d)/2+Math.abs(o.y0+o.y1-r.y0-r.y1)/2)),0);return to(a,b,-dx)+to(b,a,dx);};
 return Math.min(sum(q.x0-p.x0),sum(q.x1-p.x1));
}
/**
 * Rows of frames that hold nothing but scattered bits, such as falling petals. Frames on a sheet are packed with the same
 * gap between them, so the right cuts are clear columns of one exact width that leave frames of steadily changing width.
 */
function findScatter(pieces,labels){
 const bits=pieces.filter(b=>longest(b)<=18&&b.area>1).sort((a,b)=>a.x0-b.x0),found=[];if(bits.length<24||bits.length>4000)return found;
 const others=pieces.filter(b=>longest(b)>18),parent=bits.map((_,i)=>i),find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;};
 // A label that starts right after a gap starts a row of its own.
 const starts=(a,b)=>labels.some(l=>l.x0>=a.x1-2&&l.x0<=b.x0+2&&b.x0>a.x1&&l.y1<=Math.max(a.y1,b.y1)&&l.y1>=Math.min(a.y0,b.y0)-80);
 for(let i=0;i<bits.length;i++)for(let j=i+1;j<bits.length&&bits[j].x0-bits[i].x0<=54;j++){const a=bits[i],b=bits[j];if(b.x0-a.x1<=36&&Math.max(a.y0-b.y1,b.y0-a.y1)<=14&&!starts(a,b))parent[find(j)]=find(i);}
 const rows=new Map();bits.forEach((b,i)=>{const r=find(i);if(!rows.has(r))rows.set(r,[]);rows.get(r).push(b);});
 const groups=[...rows.values()].map(row=>({row,box:row.reduce(cover)})).sort((a,b)=>b.row.length-a.row.length);
 for(const {row,box} of groups){
  if(row.length<24)break;
  // Bits that drifted off on their own still belong to the row around them.
  for(const o of groups)if(o.row.length<24&&o.row.length&&o.box.x0>=box.x0&&o.box.y0>=box.y0&&o.box.x1<=box.x1&&o.box.y1<=box.y1)row.push(...o.row.splice(0));
  row.sort((a,b)=>a.x0-b.x0);
  if(wide(box)<high(box)*2||others.some(o=>distance(o,box)<1))continue;
  const clear=[];let end=box.x0;for(const b of row){if(b.x0>end)clear.push([end,b.x0]);end=Math.max(end,b.x1);}
  let best=null,most=0;
  for(let gap=1;gap<=8;gap++){
   const cuts=clear.filter(([a,b])=>b-a===gap);if(cuts.length<3||cuts.length>60)continue;
   const gain=Math.log(clear.length/cuts.length)+.15,from=[box.x0,...cuts.map(c=>c[1])],to=[...cuts.map(c=>c[0]),box.x1],n=from.length;
   // Best score of a chain whose last two frames are from..i and i+1..j.
   const score=new Map(),key=(h,i,j)=>(h*64+i)*64+j;
   for(let j=0;j<n;j++)for(let i=0;i<j;i++)for(let h=0;h<=i;h++){
    const w=to[j]-from[i+1],v=to[i]-from[h];if(v<12||w<12)continue;
    let top=h===0?{s:gain,back:null}:null;
    for(let g=0;g<h;g++){const p=score.get(key(g,h-1,i));if(!p)continue;const u=to[h-1]-from[g],s=p.s+gain-((w-2*v+u)/8)**2/2-(Math.abs(w-v)>Math.min(v,w)*.45?3:0);if(!top||s>top.s)top={s,back:p};}
    if(top)score.set(key(h,i,j),{...top,cut:i,len:(top.back?.len||1)+1});
   }
   for(const [k,p] of score)if(k%64===n-1&&p.len>=5&&p.s>most){most=p.s;best={p,to};}
  }
  if(!best||most<2)continue;
  const ends=[];for(let p=best.p;p;p=p.back)ends.unshift(best.to[p.cut]);ends.push(box.x1);
  const split=ends=>ends.map((e,i)=>row.filter(b=>b.x1<=e&&(!i||b.x0>=ends[i-1])));
  // Of two cuts close together, take the one that leaves the bits of a frame nearest to those of its neighbours.
  for(let i=0;i<ends.length-1;i++){
   const jump=k=>{const at=ends.with(i,k),all=split(at).slice(Math.max(0,i-1),i+3);return all.slice(1).reduce((n,f,j)=>n+drift(all[j],f),0);};
   const here=ends[i],other=best.to.slice(0,-1).filter(e=>Math.abs(e-here)<=12&&e>(ends[i-1]||0)&&e<ends[i+1]);
   ends[i]=other.reduce((a,e)=>jump(e)<jump(a)-4?e:a,here);
  }
  const frames=split(ends);
  if(frames.every(f=>f.length>=2))found.push(...frames);
 }
 return found;
}
/** A piece cut out of another one: its own pixels, with the background of the piece it came from. */
function takePart(b,mask){
 const w=wide(b),h=high(b),{label,groups}=components(mask,w,h),box=groups.reduce(cover),area=groups.reduce((n,g)=>n+g.area,0);
 for(let i=0;i<label.length;i++)if(label[i])label[i]=1;
 return {x0:box.x0+b.x0,y0:box.y0+b.y0,x1:box.x1+b.x0,y1:box.y1+b.y0,area,id:1,job:{label,w,h,isBg:b.job.isBg},at:{x0:b.x0,y0:b.y0},ink:b.ink};
}
/**
 * Long thin strings in one colour that come back on a sheet. Each string is a sprite of its own, also where it touches
 * a drawing or crosses another string.
 */
function findStrings(sheet,pieces){
 const inks=new Map(),main=b=>{const own=pixelsOf(b),w=wide(b),seen=new Map();for(let i=0;i<own.length;i++)if(own[i]){const c=sheet.idx[(b.y0+(i/w|0))*sheet.w+b.x0+i%w];seen.set(c,(seen.get(c)||0)+1);}const [c,n]=[...seen].sort((a,b)=>b[1]-a[1])[0];return n>=b.area*.95?c:-1;};
 const thin=b=>longest(b)>=24&&b.area<=longest(b)*6&&b.area<=boxArea(b)*.25&&strokeOf(b)<=3;
 const strings=[];
 for(const b of pieces)if(b.job?.label&&thin(b)&&!isRuled(b)){const c=main(b);if(c>=0){strings.push([b,c]);inks.set(c,(inks.get(c)||0)+1);}}
 const known=new Set([...inks].filter(([,n])=>n>=3).map(([c])=>c)),out=new Map();
 if(!known.size)return out;
 for(const [b,c] of strings)if(known.has(c))out.set(b,uncross(b));
 for(const b of pieces){
  if(out.has(b)||!b.job?.label||longest(b)<40)continue;
  const own=pixelsOf(b),w=wide(b),h=high(b),hit=new Map();
  for(let i=0;i<own.length;i++)if(own[i]){const c=sheet.idx[(b.y0+(i/w|0))*sheet.w+b.x0+i%w];if(known.has(c))hit.set(c,(hit.get(c)||0)+1);}
  for(const [c,n] of hit){
   if(n<24||n>b.area*.2)continue;
   const mask=new Uint8Array(own.length);for(let i=0;i<own.length;i++)if(own[i]&&sheet.idx[(b.y0+(i/w|0))*sheet.w+b.x0+i%w]===c)mask[i]=1;
   const lines=chain(components(mask,w,h).groups,4,()=>true).map(s=>s.box),part=lines.length===1&&takePart(b,mask);
   if(!part||!thin(part))continue;
   const left=own.map((v,i)=>v&&!mask[i]?1:0),body=components(left,w,h).groups.sort((a,b)=>b.area-a.area);
   // The string has to stick out of the drawing, and the drawing has to stay whole without it.
   if(!body.length||body[0].area<(b.area-n)*.97)continue;
   const rest=takePart(b,left);if(Math.max(rest.x0-part.x0,rest.y0-part.y0,part.x1-rest.x1,part.y1-rest.y1)<8)continue;
   rest.ink=-1;rest.rest=true;part.ink=c;out.set(b,[part,rest]);break;
  }
 }
 return out;
}
/** Two thin strings that cross come apart: at the crossing each one goes straight on. */
function uncross(b){
 const own=pixelsOf(b),w=wide(b),h=high(b),R=5;if(b.area>4000)return [b];
 const busy=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(own[y*w+x]){let n=0;for(let v=Math.max(0,y-3);v<=Math.min(h-1,y+3);v++)for(let u=Math.max(0,x-3);u<=Math.min(w-1,x+3);u++)n+=own[v*w+u];busy.push([n,x,y]);}
 for(const [,x,y] of busy.sort((a,b)=>b[0]-a[0]).slice(0,40)){
  const open=own.slice(),ball=[];for(let v=Math.max(0,y-R);v<=Math.min(h-1,y+R);v++)for(let u=Math.max(0,x-R);u<=Math.min(w-1,x+R);u++)if(open[v*w+u]){open[v*w+u]=0;ball.push([u,v]);}
  const {label,groups}=components(open,w,h);if(groups.length!==4||groups.some(g=>g.area<12))continue;
  const arms=groups.map((g,k)=>{let n=0,sx=0,sy=0;for(let v=Math.max(0,y-R-1);v<=Math.min(h-1,y+R+1);v++)for(let u=Math.max(0,x-R-1);u<=Math.min(w-1,x+R+1);u++)if(label[v*w+u]===k+1){n++;sx+=u;sy+=v;}return n&&{k:k+1,x:sx/n,y:sy/n,turn:Math.atan2(sy/n-y,sx/n-x)};});
  if(!arms.every(Boolean))continue;
  arms.sort((a,b)=>a.turn-b.turn);
  const away=(p,q,u,v)=>{const dx=q.x-p.x,dy=q.y-p.y,t=Math.max(0,Math.min(1,((u-p.x)*dx+(v-p.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(u-p.x-dx*t,v-p.y-dy*t);};
  const both=[[arms[0],arms[2]],[arms[1],arms[3]]],parts=both.map(([p,q],i)=>{const mask=new Uint8Array(w*h);for(let j=0;j<label.length;j++)if(label[j]===p.k||label[j]===q.k)mask[j]=1;for(const [u,v] of ball){const d=away(p,q,u,v),e=away(...both[1-i],u,v);if(d<=1.6||d<=e)mask[v*w+u]=1;}return takePart(b,mask);});
  return parts;
 }
 return [b];
}
/** Two neighbours are one picture when a bigger sprite on the sheet contains both, pixel for pixel, at the same places. */
function joinCopies(sheet,boxes){
 const {idx,bg,w:W}=sheet,list=boxes.filter(b=>longest(b)>=12&&longest(b)<=160&&boxArea(b)>=150),pairs=[];
 for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){const a=list[i],b=list[j];if(distance(a,b)<=6&&!boxes.some(o=>o!==a&&o!==b&&overlaps(o,cover(a,b))))pairs.push([a,b]);}
 if(!pairs.length||pairs.length>400)return boxes;
 const pixels=b=>{const p=[];for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)if(!bg[y*W+x])p.push([x,y,idx[y*W+x]]);return p;};
 const gone=new Set(),made=[],count=new Uint32Array(sheet.colors.length),spots=new Map();for(const c of idx)count[c]++;
 const places=c=>{if(!spots.has(c)){const s=[];for(let i=0;i<idx.length;i++)if(idx[i]===c)s.push(i);spots.set(c,s);}return spots.get(c);};
 for(const [a,b] of pairs){
  if(gone.has(a)||gone.has(b))continue;
  const all=cover(a,b),pa=pixels(a),pb=pixels(b);if(pa.length<60||pb.length<60||new Set([...pa,...pb].map(p=>p[2])).size<2)continue;
  // Look at pixels from all over the piece first, so that wrong places drop out at once.
  const mixed=[...pa,...pb].map((p,i)=>[(i*7919)%104729,p]).sort((x,y)=>x[0]-y[0]).map(x=>x[1]);
  const rare=mixed.reduce((m,p)=>count[p[2]]<count[m[2]]?p:m),inside=places(rare[2]).some(i=>{
   const dx=i%W-rare[0],dy=(i/W|0)-rare[1],at={x0:all.x0+dx,y0:all.y0+dy,x1:all.x1+dx,y1:all.y1+dy};if(!dx&&!dy||overlaps(at,all))return false;
   return mixed.every(([x,y,k])=>idx[(y+dy)*W+x+dx]===k)&&boxes.some(c=>c!==a&&c!==b&&within(at,c)&&boxArea(c)>=boxArea(all)*1.5);
  });
  if(inside){made.push({x0:all.x0,y0:all.y0,x1:all.x1,y1:all.y1});gone.add(a);gone.add(b);}
 }
 return [...boxes.filter(b=>!gone.has(b)),...made];
}
/**
 * Two versions of one picture, such as a row of buttons in two languages. When one version came out whole and two
 * sprites hold the same parts at the same distance from each other, those two are one picture as well.
 */
function joinVersions(sheet,boxes,pieces){
 const parts=pieces.filter(p=>p.job?.label&&p.area>=100&&sideOf(p)>=8),name=new Map(),home=new Map();
 const shape=p=>{if(!name.has(p)){const own=pixelsOf(p),w=wide(p);let n=w;for(let i=0;i<own.length;i++)n=Math.imul(n,31)+(own[i]?sheet.idx[(p.y0+(i/w|0))*sheet.w+p.x0+i%w]+1:0)|0;name.set(p,n);}return name.get(p);};
 for(const b of boxes){const own=parts.filter(p=>within(p,b));if(own.length)home.set(b,own);}
 for(const whole of boxes){
  const model=home.get(whole);if(!model||model.length<4||wide(whole)<high(whole)*4)continue;
  const left=boxes.filter(b=>b!==whole&&home.has(b)&&Math.abs(high(b)-high(whole))<=4&&wide(b)<wide(whole));
  for(const a of left)for(const b of left){
   const all=cover(a,b);if(b.x0<a.x1||b.x0-a.x1>high(a)*3||Math.abs(a.y1-b.y1)>4||Math.abs(wide(all)-wide(whole))>wide(whole)*.1||boxes.some(o=>o!==a&&o!==b&&overlaps(o,all)))continue;
   const same=(o,dx,dy)=>home.get(o).some(p=>model.some(q=>q.x0+dx===p.x0&&q.y0+dy===p.y0&&q.area===p.area&&shape(p)===shape(q)));
   const spots=home.get(a).flatMap(p=>model.filter(q=>q.area===p.area&&shape(p)===shape(q)).map(q=>[p.x0-q.x0,p.y0-q.y0]));
   if(spots.some(([dx,dy])=>same(b,dx,dy))){const {x0,y0,x1,y1}=all;return joinVersions(sheet,[...boxes.filter(o=>o!==a&&o!==b),{x0,y0,x1,y1}],pieces);}
  }
 }
 return boxes;
}
/** A small block of equal squares in different colours: the palette of a figure, not a picture. */
function isPalette({idx,colors,w:W},b){
 const w=wide(b),h=high(b);
 // The smallest palettes have one pixel per colour.
 if(Math.min(w,h)<=2&&w*h>=8&&w*h<=80){const seen=new Set();for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)seen.add(idx[y*W+x]);if(seen.size>=Math.max(5,w*h*.6)&&!seen.has(colors.indexOf(0)))return true;}
 for(let n=3;n<=8;n++){
  if(w%n||h%n||w*h/n/n<6||w*h/n/n>64)continue;
  const seen=new Set();let even=true;
  for(let y=0;y<h&&even;y++)for(let x=0;x<w;x++){const c=idx[(b.y0+y)*W+b.x0+x];if(c!==idx[(b.y0+y-y%n)*W+b.x0+x-x%n]){even=false;break;}seen.add(c);}
  if(even&&seen.size>=6&&seen.size>=w*h/n/n*.75)return true;
 }
 return false;
}
/** Two small pieces side by side that are exact mirror images, such as the blush on two cheeks, are one sprite. */
function joinMirrored(sheet,boxes){
 const {idx,bg,w:W}=sheet,list=boxes.filter(b=>longest(b)<=12).sort((a,b)=>a.x0-b.x0),gone=new Set(),made=[];
 const at=(x,y)=>bg[y*W+x]?-1:idx[y*W+x],same=(a,b,flip)=>{for(let y=0;y<high(a);y++)for(let x=0;x<wide(a);x++)if(at(a.x0+x,a.y0+y)!==at(flip?b.x1-1-x:b.x0+x,b.y0+y))return false;return true;};
 for(const a of list){
  if(gone.has(a))continue;
  const b=list.find(b=>b!==a&&!gone.has(b)&&b.x0>=a.x1&&b.x0-a.x1<=longest(a)*6&&Math.abs(a.y0-b.y0)<=2&&wide(a)===wide(b)&&high(a)===high(b)&&!same(a,b,false)&&same(a,b,true));
  if(!b)continue;
  const all=cover(a,b),{x0,y0,x1,y1}=all;if(boxes.some(o=>o!==a&&o!==b&&distance(o,all)<4))continue;
  made.push({x0,y0,x1,y1});gone.add(a);gone.add(b);
 }
 return [...boxes.filter(b=>!gone.has(b)),...made];
}
/**
 * In a row of frames at equal steps where most frames are one drawing, two neighbours that together fill a step in the
 * same way are one frame too: the figures in it only happen not to touch.
 */
function joinHalves(sheet,boxes){
 const {idx,bg,w:W}=sheet,rows=[],gone=new Set(),made=[];
 const colors=b=>{const seen=new Map();let n=0;for(let y=b.y0;y<b.y1;y++)for(let x=b.x0;x<b.x1;x++)if(!bg[y*W+x]){const c=idx[y*W+x];seen.set(c,(seen.get(c)||0)+1);n++;}return {seen,n};};
 for(const b of boxes.filter(b=>high(b)>=24).sort((a,b)=>a.y1-b.y1)){const r=rows.find(r=>Math.abs(r[0].y1-b.y1)<=6);if(r)r.push(b);else rows.push([b]);}
 for(const row of rows){
  row.sort((a,b)=>a.x0-b.x0);if(row.length<6)continue;
  for(const first of row){
   if(gone.has(first))continue;
   const like=row.filter(b=>Math.abs(wide(b)-wide(first))<=3&&Math.abs(high(b)-high(first))<=3);if(like.length<3)continue;
   const steps=like.slice(1).map((b,i)=>b.x0-like[i].x0).sort((a,b)=>a-b),step=steps[0];if(step>wide(first)+8||step<wide(first)-2)continue;
   const whole=colors(first);
   for(let i=0;i+1<row.length;i++){
    const a=row[i],b=row[i+1];if(gone.has(a)||gone.has(b)||like.includes(a)||like.includes(b))continue;
    const all=cover(a,b);if(Math.abs(wide(all)-wide(first))>8||Math.abs(high(all)-high(first))>8||Math.min(wide(a),wide(b))<wide(first)*.25)continue;
    const near=like.reduce((m,o)=>Math.min(m,Math.abs(o.x0-a.x0)),Infinity),off=Math.abs(near/step-Math.round(near/step))*step;if(off>6)continue;
    if(row.some(o=>o!==a&&o!==b&&overlaps(o,all)))continue;
    // Both halves have to be painted with the colours of the whole frame.
    if([a,b].some(p=>{const c=colors(p);let n=0;for(const [k,v] of c.seen)if(whole.seen.has(k))n+=v;return n<c.n*.85;}))continue;
    made.push({x0:all.x0,y0:all.y0,x1:all.x1,y1:all.y1});gone.add(a);gone.add(b);
   }
  }
 }
 return [...boxes.filter(b=>!gone.has(b)),...made];
}
/** Small twins that come back at even distances along a row, such as pairs of eyes, are one sprite per pair. */
function joinPairs(boxes,joined){
 const list=boxes.filter(b=>longest(b)<=24).sort((a,b)=>a.y0-b.y0||a.x0-b.x0),done=new Set(),made=[];
 for(const first of list){
  if(done.has(first))continue;
  const row=boxes.filter(b=>!done.has(b)&&Math.min(b.y1,first.y1)-Math.max(b.y0,first.y0)>=Math.min(high(b),high(first))*.5).sort((a,b)=>a.x0-b.x0);
  if(row.length<5||row.some(b=>longest(b)>24))continue;
  const sets=[];for(const b of row){const s=sets.at(-1);if(s&&b.x0-s.at(-1).x1<=4)s.push(b);else sets.push([b]);}
  const twins=sets.filter(s=>s.length===2),apart=sets.slice(1).map((s,i)=>s[0].x0-sets[i].at(-1).x1);
  const span=Math.max(0,...twins.map(s=>wide(joined(s)))),whole=sets.filter(s=>s.length===1&&Math.abs(wide(s[0])-span)<=3).length;
  if(twins.length<2||twins.length+whole<Math.max(3,sets.length-1)||Math.min(...apart)<span*1.5)continue;
  if(!twins.every(s=>Math.abs(wide(s[0])-wide(s[1]))<=3&&Math.abs(high(s[0])-high(s[1]))<=3))continue;
  for(const s of twins){made.push(joined(s));for(const b of s)done.add(b);}
 }
 return [...boxes.filter(b=>!done.has(b)),...made];
}
/**
 * Equal small parts laid out on one line above bigger drawings, such as spare leaves, belong to none of them. Marks that
 * belong to a figure keep their place relative to it, so the parts have to sit differently or two over one drawing.
 */
function shelve(sheet,groups){
 const looks=new Map(),look=p=>{
  const own=pixelsOf(p),w=wide(p),h=high(p),read=flip=>{let n=w*64+h;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const u=flip?w-1-x:x;n=Math.imul(n,31)+(own[y*w+u]?sheet.idx[(p.y0+y)*sheet.w+p.x0+u]+1:0)|0;}return n;};
  return Math.min(read(false),read(true));
 };
 for(const g of groups)if(!g.swarm&&g.of.length>1)for(const p of g.of)if(p!==g.body&&p.job?.label&&p.ink<0&&longest(p)<=20&&p.area>=16&&g.body.y0>=p.y1+1){const k=look(p)+','+p.y0;if(!looks.has(k))looks.set(k,[]);looks.get(k).push([p,g]);}
 const out=[...groups];
 for(const list of looks.values()){
  if(list.length<3)continue;const hosts=new Set(list.map(([,g])=>g)),off=list.map(([p,g])=>p.x0-g.body.x0);
  if(hosts.size<2||hosts.size===list.length&&Math.max(...off)-Math.min(...off)<=8)continue;
  for(const [p,g] of list){g.of=g.of.filter(o=>o!==p);const {x0,y0,x1,y1}=g.of.reduce(cover);g.box={x0,y0,x1,y1};out.push({body:p,of:[p],box:{x0:p.x0,y0:p.y0,x1:p.x1,y1:p.y1}});}
 }
 return out;
}
/**
 * Loose bits around the figures of a row can reach into the frame next door. When the same gap runs between all the
 * frames of such a row, that gap decides which bits belong to which figure.
 */
function shareOut(groups){
 const gone=new Set(),level=(a,b)=>Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>=Math.max(high(a),high(b))*.6;
 const tall=groups.filter(g=>!g.swarm&&high(g.body)>=20&&g.body.job).sort((a,b)=>a.body.x0-b.body.x0),used=new Set();
 for(const first of tall){
  if(used.has(first))continue;
  const row=[first];used.add(first);
  for(const g of tall){const last=row.at(-1).body;if(!used.has(g)&&g.body.x0>=last.x1&&g.body.x0-last.x1<=wide(last)&&level(last,g.body)&&Math.abs(high(last)-high(g.body))<=high(last)*.3){row.push(g);used.add(g);}}
  if(row.length<4||!row.some((g,i)=>i&&g.box.x0<row[i-1].box.x1&&g.box.y0<row[i-1].box.y1&&row[i-1].box.y0<g.box.y1))continue;
  const band=row.map(g=>g.box).reduce(cover),small=groups.filter(g=>!g.swarm&&!row.includes(g)&&!gone.has(g)&&longest(g.box)<=18&&distance(g.box,band)<1);
  const bits=[...row,...small].flatMap(g=>g.of).sort((a,b)=>a.x0-b.x0),clear=[];let end=band.x0;
  for(const b of bits){if(b.x0>end)clear.push([end,b.x0]);end=Math.max(end,b.x1);}
  for(let gap=8;gap>=1;gap--){
   const cuts=row.slice(1).map((g,i)=>clear.filter(([a,b])=>b-a===gap&&a>=row[i].body.x1&&b<=g.body.x0));if(!cuts.every(c=>c.length===1))continue;
   const ends=[...cuts.map(c=>c[0][0]),Infinity];
   row.forEach((g,i)=>{g.of=bits.filter(b=>b.x1<=ends[i]&&(!i||b.x0>=ends[i-1]));const {x0,y0,x1,y1}=g.of.reduce(cover);g.box={x0,y0,x1,y1};});
   for(const g of small)gone.add(g);break;
  }
 }
 return groups.filter(g=>!gone.has(g));
}
/**
 * Joins loose pieces into sprites. With a number, everything at most that many pixels apart becomes one sprite.
 * With "auto", a small detached part goes to the bigger piece next to it, and so does a bigger part that was
 * cut off by a one pixel gap. Two big pieces stay apart even when only one pixel separates them.
 */
function joinPieces(sheet,pieces,gap,fixed=[]){
 if(gap==='auto'&&fixed.length){const taken=new Set(fixed.flat());return [...joinPieces(sheet,pieces.filter(b=>!taken.has(b)),gap),...fixed.map(s=>s.reduce(cover)).map(({x0,y0,x1,y1})=>({x0,y0,x1,y1}))];}
 if(!pieces.length)return [];
 if(gap==='auto'){
  const inks=new Map(),inksOf=b=>{if(!inks.has(b)){const own=pixelsOf(b),w=b.x1-b.x0,seen=new Map();for(let i=0;i<own.length;i++)if(own[i]){const c=sheet.idx[(b.y0+(i/w|0))*sheet.w+b.x0+i%w];seen.set(c,(seen.get(c)||0)+1);}inks.set(b,seen);}return inks.get(b);};
  // A piece without a single colour of the drawing next to it is a sprite of its own. With a wider gap one main colour is enough.
  const stranger=(b,g,d)=>{if(d<1||!b.job?.label||!g.body.job?.label||b.area<8)return false;const all=[...inksOf(b)],odd=all.filter(([c])=>!inksOf(g.body).has(c));return odd.length===all.length||d>=2&&b.area>=40&&odd.some(([,n])=>n>=b.area*.1);};
  const list=[...pieces].sort((a,b)=>boxArea(b)-boxArea(a)),groups=[],steps=findSteps(list),stepped=new Set(steps.flat()),swarms=[...steps,...findSwarms(list.filter(b=>!stepped.has(b)))];
  // Small cells that thin cuts divide, such as the blocks of a bar, belong to each other before anything else.
  const cells=list.filter(b=>b.ink<0&&b.job?.label&&Math.max(b.x1-b.x0,b.y1-b.y0)<=20&&!swarms.some(s=>s.includes(b)));
  for(const s of chain(cells,1,(a,b)=>a.of.some(p=>b.of.some(q=>p.y0===q.y0&&p.y1===q.y1&&sameCut(sheet,p,q)))))if(s.of.length>=3)swarms.push(s.of);
  for(const s of swarms){const box=s.reduce(cover);groups.push({body:box,box,swarm:true});}
  const taken=new Set(swarms.flat());
  for(const b of list){
   if(taken.has(b))continue;
   let best=null,least=Infinity;
   for(const g of groups){
    if(g.swarm)continue;
    const body=g.body,d=distance(b,body),side=Math.max(body.x1-body.x0,body.y1-body.y0),minor=boxArea(b)<=boxArea(body)*.3,small=minor&&Math.max(b.x1-b.x0,b.y1-b.y0)<=20;
    const shared=Math.max(0,Math.min(b.x1,body.x1)-Math.max(b.x0,body.x0))*Math.max(0,Math.min(b.y1,body.y1)-Math.max(b.y0,body.y0));
    // Two icons of one size side by side stay two icons.
    const twins=b.ink<0&&body.ink<0&&Math.abs(b.y0-body.y0)<=1&&b.y1===body.y1&&b.y1-b.y0>=10&&Math.abs(b.x1-b.x0-body.x1+body.x0)<=1;
    const tiny=side<=16&&d<=2&&!twins;
    // The loose last lines of a picture that fades out in stripes.
    const stripe=b.ink>=0&&b.ink===body.ink&&b.y1-b.y0<=1&&d<=4&&b.x1-b.x0>=24&&b.x0>=body.x0&&b.x1<=body.x1;
    if((stripe||shared>=boxArea(b)*.6&&(!body.job||Math.max(b.x1-b.x0,b.y1-b.y0)<=40||closeTo(b,body,12))||small&&d<=Math.max(2,Math.min(10,side*.16))||tiny||minor&&d===1&&sameCut(sheet,b,body))&&d<least&&!stranger(b,g,d)){least=d;best=g;}
   }
   // A bigger neighbour that is nearer but not its body means that it stands in a row of its own.
   if(best&&least>=3&&groups.some(g=>g!==best&&!g.swarm&&g.of.some(o=>distance(o,b)<least)))best=null;
   if(best){best.box=cover(best.box,b);best.of.push(b);}else groups.push({body:b,of:[b],box:{x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1}});
  }
  return gather(shareOut(shelve(sheet,groups)).map(g=>g.box));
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

const sameBox=(a,b)=>a.x0===b.x0&&a.y0===b.y0&&a.x1===b.x1&&a.y1===b.y1;
const within=(a,b)=>a.x0>=b.x0&&a.y0>=b.y0&&a.x1<=b.x1&&a.y1<=b.y1;
/** The pixels inside a sprite's box that belong to a neighbour or a label reaching into it, or null when there are none. */
function foreign(box,sprites,pieces,others){
 const near=pieces.filter(p=>p.job?.label&&overlaps(p,box)),inner=sprites.filter(s=>s!==box&&!sameBox(s,box)&&within(s,box));
 // A piece that sticks out of the box cannot be a part of this sprite, and neither can one that is a whole sprite by itself.
 const strange=p=>!within(p,box)||!sameBox(p,box)&&inner.some(s=>sameBox(s,p));
 const away=[...near.filter(strange),...others.filter(o=>!within(o.box,box)).flatMap(o=>o.parts).filter(p=>p.job?.label&&overlaps(p,box))];if(!away.length)return null;
 const w=wide(box),mask=new Uint8Array(w*high(box));
 const mark=(p,v)=>{const {label,w:W}=p.job;for(let y=Math.max(p.y0,box.y0);y<Math.min(p.y1,box.y1);y++)for(let x=Math.max(p.x0,box.x0);x<Math.min(p.x1,box.x1);x++)if(label[(y-p.at.y0)*W+x-p.at.x0]===p.id)mask[(y-box.y0)*w+x-box.x0]=v;};
 for(const p of away)mark(p,1);
 for(const p of near)if(!strange(p))mark(p,0);
 return mask.includes(1)?{x0:box.x0,y0:box.y0,x1:box.x1,y1:box.y1,mask}:null;
}
/** The foreign pixels of a box, as long as the box is still where it was found. A box that was moved or resized shows all it covers. */
export const hiddenIn=b=>b.hide&&sameBox(b.hide,b)?b.hide:null;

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
   if(cell>=p.edge.total*.1?t.lines>=3&&t.glyphs>=25&&t.rest<t.text*.1||t.tight&&t.glyphs>=2&&!t.rest||p.key!==undefined&&t.glyphs>=8&&t.rest<t.text*.1:(t.glyphs>=8||t.tight)&&t.rest<t.text*6){add(p,'text');continue;}
  }
  real.push(p);
 }
 pieces.push(...split);
 const found=findLabels(sheet,pieces),bodies=found.rest.filter(b=>b.ink<0),filled=real.filter(p=>p.key===undefined).length,made=filled>=10&&filled>bodies.filter(b=>sideOf(b)>=PANEL).length;
 const {labels:lines,lettering,rest,beside}=sortLines(found.lines,found.rest,made),sprites=[];
 // Between loose drawings a tiny square is a spark with its glow, not a frame, and a ring beside a label is the letter O.
 if(!made)for(let i=real.length;i--;){const p=real[i];if(p.cell||!p.job||longest(p)>64)continue;p.ink=inkOf(sheet,p);if(longest(p)<=8||p.ink>=0&&beside(p))rest.push(...real.splice(i,1));}
 // On a sheet made of frames, a strip without any frame is a title bar; loose art on it is decoration.
 const under=b=>{const back=(b.job||b.on)?.isBg,p=back&&[[b.x0-1,b.y0],[b.x1,b.y1-1],[b.x0,b.y0-1],[b.x1-1,b.y1]].find(([x,y])=>x>=0&&y>=0&&x<sheet.w&&y<sheet.h&&back[sheet.idx[y*sheet.w+x]]);return p?sheet.idx[p[1]*sheet.w+p[0]]:-1;};
 const framed=new Set(real.filter(p=>p.cell).map(under)),titled=new Set(lines.map(l=>under(l.parts[0])));
 const heading=b=>made&&framed.size&&titled.has(under(b))&&!framed.has(under(b));
 // A plain bar that lines up with the frame beside it belongs to that strip of frames.
 const inStrip=b=>b.area===boxArea(b)&&real.some(p=>distance(p,b)<=2&&(p.y0===b.y0&&p.y1===b.y1||p.x0===b.x0&&p.x1===b.x1));
 // A letter that caught a stray pixel of another colour is still a letter of the line it stands in. So is a tiny digit
 // with a filled hole beside the dash of a measure.
 const spotted=b=>{
  const own=pixelsOf(b),w=wide(b),share=ink=>{let n=0;for(let i=0;i<own.length;i++)if(own[i]&&sheet.idx[(b.y0+(i/w|0))*sheet.w+b.x0+i%w]===ink)n++;return n/b.area;};
  return lines.some(l=>b.y0>=l.y0-1&&b.y1<=l.y1+1&&high(b)>=high(l)*.5&&b.x0<=l.x1+3&&b.x1>=l.x0-3&&share(l.ink)>=.9)
   ||longest(b)<=6&&b.area>=8&&!bodies.some(o=>o!==b&&distance(o,b)<=2)&&rest.some(o=>o!==b&&o.ink>=0&&longest(o)<=6&&distance(o,b)<=1&&lines.some(l=>l.ink===o.ink)&&share(o.ink)>=.85);
 };
 for(let i=real.length;i--;)if(!real[i].cell&&real[i].job?.label&&longest(real[i])<=6&&spotted(real[i]))rest.push({...real.splice(i,1)[0],ink:-1});
 const signs=boxes.length;
 for(const l of lines)add(l,'text');
 for(const b of rest){
  const w=b.x1-b.x0,h=b.y1-b.y0,flat=b.ink>=0;
  if(inStrip(b))sprites.push(b);
  else if((flat||made)&&Math.max(w,h)>=24&&(Math.min(w,h)<=2||b.area<w*h*(w>=h*4||h>=w*4?.14:.06))&&(made||isRuled(b)&&Math.max(w/sheet.w,h/sheet.h)>=.25))add(b,'line');
  else if(heading(b))add(b,'text');
  // The same goes for loose single-colour bits: arrows, equal signs, colour keys.
  else if(made&&flat&&!(b.area===w*h&&sideOf(b)>=8))add(b,'text');
  else if(flat&&bodies.some(o=>o!==b&&boxArea(o)>boxArea(b)*3&&distance(o,b)<=Math.min(10,Math.max(o.x1-o.x0,o.y1-o.y0)*.16))&&!lines.some(l=>l.ink===b.ink&&distance(l,b)<=6))sprites.push(b);
  else if(flat&&beside(b))add(b,'text');
  else if(!flat&&h<=24&&spotted(b))add(b,'text');
  else if(!flat&&h<=80&&b.area>=60){const t=readText(sheet,b,tolerance);if(t.glyphs>=3&&t.rest<t.text*.5)add(b,'text');else sprites.push(b);}
  else sprites.push(b);
 }
 // A sheet with nothing but one-colour shapes is a set of icons or letters, not a page of labels.
 if(!sprites.length&&!real.length&&pieces.length){boxes.length=signs;sprites.push(...pieces);}
 for(const b of sprites)if(b.job?.isBg)for(let y=b.y0;y<b.y1;y++)for(let x=b.x0,i=y*sheet.w+x;x<b.x1;x++,i++)if(b.job.isBg[sheet.idx[i]]&&clears(holes,sheet.colors[sheet.idx[i]]))sheet.bg[i]=1;
 // Gaps between tiles can come out as pieces of their own; a piece of plain transparency is not a sprite.
 const clear=sheet.colors.indexOf(0);if(clear>=0)for(let i=0;i<sheet.bg.length;i++)if(sheet.idx[i]===clear)sheet.bg[i]=1;
 let whole;
 if(gap==='auto'){
  const strings=findStrings(sheet,sprites),alone=[];
  for(const [b,parts] of strings){sprites.splice(sprites.indexOf(b),1,...parts);alone.push(...parts.filter(p=>!p.rest).map(p=>[p]));}
  const busy=new Set([...alone.flat(),...findSteps(sprites).flat()]);
  whole=joinPieces(sheet,sprites,gap,[...alone,...findScatter(sprites.filter(b=>!busy.has(b)),lines)]);
  whole=joinHalves(sheet,joinMirrored(sheet,joinCopies(sheet,whole)));
 }else whole=joinPieces(sheet,sprites,gap);
 for(const l of lettering){const own=whole.filter(b=>overlaps(b,l));if(own.length>1)whole=[...whole.filter(b=>!own.includes(b)),own.reduce(cover)];}
 const others=[...lines.map(l=>({box:l,parts:l.parts})),...rest.filter(b=>!sprites.includes(b)).map(b=>({box:b,parts:[b]}))];
 if(gap==='auto')whole=joinVersions(sheet,whole,sprites);
 // A coloured line drawn around some of many equal frames marks them for the reader and is not a part of the picture.
 for(const p of real){
  const c=sheet.idx[p.y0*sheet.w+p.x0],w=wide(p)-2,h=high(p)-2;if(p.cell||Math.min(w,h)<PANEL||!saturated(sheet.colors[c])||real.filter(o=>wide(o)===w&&high(o)===h).length<3)continue;
  const line=b=>uniform(sheet,b)&&sheet.idx[b.y0*sheet.w+b.x0]===c,{x0,y0,x1,y1}=p;
  if(line({x0,y0,x1,y1:y0+1})&&line({x0,y0:y1-1,x1,y1})&&line({x0,y0,x1:x0+1,y1})&&line({x0:x1-1,y0,x1,y1}))Object.assign(p,{x0:x0+1,y0:y0+1,x1:x1-1,y1:y1-1});
 }
 for(const b of whole)if(contentBox(sheet.bg,sheet.w,b)){if(isPalette(sheet,b)){add(b,'text');continue;}add(b,'sprite');const hide=foreign(b,whole,sprites,others);if(hide)boxes.at(-1).hide=hide;}
 for(const p of real){
  if(!p.cell&&heading(p)||isPalette(sheet,p)){add(p,'text');continue;}
  if(!p.cell&&whole.some(o=>boxArea(p)<=boxArea(o)*.3&&p.x0>=o.x0&&p.x1<=o.x1&&p.y0>=o.y0&&p.y1<=o.y1))continue;
  clearFrame(sheet,p,isCell,holes,tolerance);
  if(contentBox(sheet.bg,sheet.w,p))add(p,'sprite');else add(p,'empty');
 }
 // Small pictures below each other, each with its own words right behind it, are the key that explains the sheet.
 const said=b=>lines.some(l=>l.x0>=b.x1-1&&l.x0<=b.x1+3&&Math.min(l.y1,b.y1)-Math.max(l.y0,b.y0)>=Math.min(high(l),high(b))*.6),keys=boxes.filter(b=>b.kind==='sprite'&&longest(b)<=24&&said(b));
 for(const b of keys)if(keys.some(o=>o!==b&&Math.abs(o.x0-b.x0)<=1&&wide(o)===wide(b)&&high(o)===high(b)&&Math.max(o.y0-b.y1,b.y0-o.y1)<=high(b)))b.key=true;
 for(const b of keys)if(b.key){delete b.key;b.kind='text';}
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
export function cutBox(rgba,bg,W,b,hide=hiddenIn(b)){
 const w=b.x1-b.x0,h=b.y1-b.y0,out=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++){
  const from=(y+b.y0)*W+b.x0;
  out.set(rgba.subarray(from*4,(from+w)*4),y*w*4);
  for(let x=0;x<w;x++)if(bg[from+x])out.fill(0,(y*w+x)*4,(y*w+x)*4+4);
 }
 if(hide)for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(hide.mask[(y+b.y0-hide.y0)*(hide.x1-hide.x0)+x+b.x0-hide.x0])out.fill(0,(y*w+x)*4,(y*w+x)*4+4);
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
