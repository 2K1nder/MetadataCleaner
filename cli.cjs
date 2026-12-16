#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path')
const args=process.argv.slice(2),command=args.shift()
function usage(){
 console.log('MetadataCleaner 3.0\nnode cli.cjs inspect FILE...\nnode cli.cjs clean [--remove gps,exif,xmp,comments,tags,dates] [--out DIR] FILE...\nFor documents and MP3 pass the exact group names from inspect, comma-separated. Default: remove all supported groups. Originals never overwritten.')
}
const lazy=require('node:module').createRequire(__filename)
let DOMParser,XMLSerializer,NodeFilter,PDFLib,fflate
function setup(ext){
 if(ext==='pdf')PDFLib=lazy('pdf-lib')
 if(['svg','pptx','ppsx','potx','docx','xlsx'].includes(ext)){
  fflate=lazy('fflate')
  const win=new (lazy('jsdom').JSDOM)('').window
  ;({DOMParser,XMLSerializer,NodeFilter}=win)
 }
}
// Inspect selected TIFF tags. The cleaner never copies source chunks.
function exif(bytes,report){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 const le=v.getUint16(0)===0x4949
 const u16=p=>v.getUint16(p,le),u32=p=>v.getUint32(p,le)
 if((!le&&u16(0)!==0x4d4d)||u16(2)!==42)throw Error()
 const tags={271:'make',272:'model',306:'date',315:'author',36867:'taken',42032:'owner',42033:'serial',305:'software'}
 function directory(offset,sub){
  const n=u16(offset)
  if(n>2048||offset+2+n*12>bytes.length)throw Error()
  for(let i=0;i<n;i++){
   const p=offset+2+i*12,id=u16(p),size=u32(p+4)
   if(id===0x8825)report.gps=true
   if(!sub&&id===0x8769)directory(u32(p+8),true)
   if(tags[id]&&u16(p+2)===2&&size){
    const start=size<=4?p+8:u32(p+8)
    const value=new TextDecoder().decode(bytes.subarray(start,start+Math.min(size,120))).replace(/[\x00-\x1f\u202a-\u202e]/g,'').trim()
    report[tags[id]]=value||true
   }
  }
 }
 directory(u32(4),false)
}
function inspect(b){
 const d=new DataView(b.buffer,b.byteOffset,b.length)
 const str=(p,n=4)=>String.fromCharCode(...b.subarray(p,p+n))
 const r={}
 function parse(p,end){
  r.EXIF=true
  try{exif(b.subarray(p,end),r)}catch{r.partial=true}
 }
 const fail=()=>{throw Error('invalid')}
 let type,w,h
 if(d.getUint16(0)===0xffd8){
  type='jpeg'
  let p=2
  while(p<b.length){
   if(b[p]!==255)fail()
   while(b[p]===255)p++
   const m=b[p++]
   if(m===218||m===217)break
   const end=p+d.getUint16(p)
   p+=2
   if(end<p||end>b.length)fail()
   if([192,193,194].includes(m)){h=d.getUint16(p+1);w=d.getUint16(p+3)}
   if(m===225){
    if(str(p,6)==='Exif\0\0')parse(p+6,end)
    else if(str(p,17)==='http://ns.adobe.c')r.XMP=true
    else r.APP1=true
   }
   if(m===237)r.APP13=true
   if(m===254)r.comment=true
   p=end
  }
 }else if(str(0,8)==='\x89PNG\r\n\x1a\n'){
  type='png'
  if(str(12)!=='IHDR')fail()
  w=d.getUint32(16);h=d.getUint32(20)
  for(let p=8;p<b.length;){
   const k=str(p+4),end=p+8+d.getUint32(p)
   if(end+4>b.length)fail()
   if(k==='acTL')throw Error('animated')
   if(k==='eXIf')parse(p+8,end)
   if(['tEXt','zTXt','iTXt'].includes(k))r.text=true
   if(k==='tIME')r.time=true
   if(k==='IEND')break
   p=end+4
  }
 }else if(str(0)==='RIFF'&&str(8)==='WEBP'){
  type='webp'
  for(let p=12;p<b.length;){
   const k=str(p),length=d.getUint32(p+4,true),s=p+8,end=s+length
   if(end>b.length)fail()
   if(k==='ANIM'||k==='ANMF'||(k==='VP8X'&&(b[s]&2)))throw Error('animated')
   if(k==='VP8X'){w=1+(d.getUint32(s+4,true)&0xffffff);h=1+(d.getUint32(s+6,true)>>>8)}
   if(k==='VP8 '){w=d.getUint16(s+6,true)&16383;h=d.getUint16(s+8,true)&16383}
   if(k==='VP8L'){const n=d.getUint32(s+1,true);w=1+(n&16383);h=1+((n>>>14)&16383)}
   if(k==='EXIF')parse(s+(str(s,6)==='Exif\0\0'?6:0),end)
   if(k==='XMP ')r.XMP=true
   p=end+(length%2)
  }
 }else fail()
 if(!w||!h)fail()
 if(w*h>40000000||Math.max(w,h)>16384)throw Error('large')
 return {type,r}
}
const presentations=['pptx','ppsx','potx']
const enc=new TextEncoder()
const decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b)
function requireValid(ok,msg='invalid'){if(!ok)throw Error(msg)}
function xml(b){
 const s=decode(b)
 requireValid(!/<!DOCTYPE|<!ENTITY/i.test(s),'xml')
 const doc=new DOMParser().parseFromString(s,'application/xml')
 requireValid(!doc.querySelector('parsererror'),'xml')
 return doc
}
const serialize=node=>enc.encode(new XMLSerializer().serializeToString(node))
function selected(keys,key){return keys.includes('all')||keys.includes(key)}
function docGroups(r){
 return Object.keys(r).filter(k=>['PDF Info','PDF ID','XMP','Word comments / people','SVG / RDF','comment','ID3v1','APE'].includes(k)||k.startsWith('docProps/')||k.startsWith('ID3v2.'))
}
function vector(b,keys){
 const doc=xml(b),root=doc.documentElement,r={}
 requireValid(root.localName==='svg'&&root.namespaceURI==='http://www.w3.org/2000/svg')
 const walker=doc.createTreeWalker(doc,NodeFilter.SHOW_COMMENT),comments=[]
 while(walker.nextNode())comments.push(walker.currentNode)
 if(comments.length)r.comment=comments.length
 if(selected(keys,'comment'))for(const n of comments)n.remove()
 for(const n of Array.from(doc.getElementsByTagName('*'))){
  if(['metadata','RDF','xmpmeta'].includes(n.localName)){
   r['SVG / RDF']=true;if(selected(keys,'SVG / RDF'))n.remove()
  }
 }
 return {r,bytes:serialize(doc)}
}
function audio(b,keys){
 const parts=[],tail=[]
 const r={},tag=(i,n)=>String.fromCharCode(...b.subarray(i,i+n))
 let start=0,end=b.length
 while(tag(start,3)==='ID3'){
  const v=b[start+3],flags=b[start+5],s=b.subarray(start+6,start+10)
  requireValid([2,3,4].includes(v)&&s.length===4&&s.every(x=>x<128))
  r['ID3v2.'+v]=true
  const old=start
  start+=10+s.reduce((n,x)=>n*128+x,0)+(v===4&&(flags&16)?10:0)
  if(!selected(keys,'ID3v2.'+v))parts.push(b.subarray(old,start))
 }
 if(end>=128&&tag(end-128,3)==='TAG'){r.ID3v1=true;end-=128;if(!selected(keys,'ID3v1'))tail.push(b.subarray(end))}
 if(end>=32&&tag(end-32,8)==='APETAGEX'){
  const n=new DataView(b.buffer,b.byteOffset).getUint32(end-20,true)
  requireValid(n>=32&&n<=end-start)
  const apeEnd=end
  end-=n
  if(end>=32&&tag(end-32,8)==='APETAGEX')end-=32
  if(!selected(keys,'APE'))tail.unshift(b.subarray(end,apeEnd))
  r.APE=true
 }
 let p=start,count=0
 while(p<end){
  if(b[p]===0&&b.subarray(p,end).every(x=>!x))break
  const v=b[p+1]>>3&3,k=b[p+2]>>4
  requireValid(b[p]===255&&(b[p+1]&230)===226&&v!==1&&k>0&&k<15)
  const rate=[44100,48000,32000][(b[p+2]>>2)&3]/(v===3?1:v===2?2:4)
  const kbps=(v===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[k]
  p+=Math.floor((v===3?144000:72000)*kbps/rate)+((b[p+2]>>1)&1)
  requireValid(p<=end)
  count++
 }
 requireValid(count>0)
 parts.push(b.subarray(start,p),...tail)
 const bytes=new Uint8Array(parts.reduce((n,p)=>n+p.length,0))
 let cursor=0
 for(const part of parts){bytes.set(part,cursor);cursor+=part.length}
 return {r,bytes}
}
function office(b,ext,keys){
 const slides=presentations.includes(ext)
 let count=0,total=0
 const names=new Set()
 const files=fflate.unzipSync(b,{filter(f){
  total+=f.originalSize
  requireValid(++count<=(slides?8000:3500)&&total<=(slides?180000000:80000000)&&f.originalSize<=(slides?100000000:40000000),'large')
  requireValid(!names.has(f.name)&&!/(?:^|\/)\.\.(?:\/|$)|^\/|\\|^__proto__$|^constructor$|^prototype$/i.test(f.name))
  requireValid(!/_xmlsignatures|vbaProject\.bin/i.test(f.name),'signed')
  names.add(f.name)
  return true
 }})
 const main={docx:'word/document.xml',xlsx:'xl/workbook.xml',pptx:'ppt/presentation.xml',ppsx:'ppt/presentation.xml',potx:'ppt/presentation.xml'}[ext]
 requireValid(files[main]&&files['[Content_Types].xml']&&files['_rels/.rels'])
 const r={}
 for(const name of Object.keys(files)){
  if(!/^docProps\/(core|app|custom)\.xml$/i.test(name))continue
  const root=xml(files[name]).documentElement
  for(const child of root.children){
   const key=child.localName
   if(['creator','lastModifiedBy','Company','Manager','Application','created','modified','title'].includes(key))
    r[key]=child.textContent.slice(0,120)||true
  }
  if(root.childNodes.length||Array.from(root.attributes).some(a=>!a.name.startsWith('xmlns')))r[name]=true
  if(!selected(keys,name))continue
  root.replaceChildren()
  for(const attr of Array.from(root.attributes))if(!attr.name.startsWith('xmlns'))root.removeAttributeNode(attr)
  files[name]=serialize(root)
 }
 if(ext==='docx'){
  const parts=Object.keys(files).filter(n=>/^word\/(comments[^/]*|people)\.xml$/i.test(n))
  if(parts.length)r['Word comments / people']=true
  if(parts.length&&selected(keys,'Word comments / people')){
   r['Word comments / people']=true
   for(const n of parts){
    delete files[n]
    delete files['word/_rels/'+n.slice(5)+'.rels']
   }
   for(const n of Object.keys(files)){
    if(!/^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$|^word\/_rels\/document\.xml\.rels$|^\[Content_Types\]\.xml$/i.test(n))continue
    const doc=xml(files[n])
    for(const node of Array.from(doc.getElementsByTagName('*'))){
     if(['commentRangeStart','commentRangeEnd','commentReference'].includes(node.localName)
      ||(node.localName==='Override'&&parts.includes(node.getAttribute('PartName')?.slice(1)))
      ||(node.localName==='Relationship'&&/\/(comments[^/]*|people)$/i.test(node.getAttribute('Type'))))node.remove()
    }
    files[n]=serialize(doc)
   }
  }
 }

 return {r,pack:()=>fflate.zipSync(files,{level:5,mtime:new Date(2000,0,1)})}
}
async function pdf(b,keys){
 const {PDFDocument,PDFName,PDFRef,PDFDict,PDFArray,PDFStream}=PDFLib
 const doc=await PDFDocument.load(b,{updateMetadata:false,throwOnInvalidObject:true})
 const ctx=doc.context,trailer=ctx.trailerInfo,r={},pages=doc.getPageCount()
 requireValid(pages>0)
 if(trailer.Info){
  r['PDF Info']=true
  const info=ctx.lookup(trailer.Info)
  if(info instanceof PDFDict)for(const [key,val] of info.entries()){
   const value=ctx.lookup(val)
   if(value?.decodeText)r['PDF '+key.decodeText()]=value.decodeText().slice(0,120)||true
  }
  if(selected(keys,'PDF Info'))delete trailer.Info
 }
 if(trailer.ID){r['PDF ID']=true;if(selected(keys,'PDF ID'))delete trailer.ID}
 const seen=new Set(),stack=[trailer.Root,trailer.Info,trailer.ID]
 while(stack.length){
  const obj=stack.pop()
  if(!obj||seen.has(obj))continue
  seen.add(obj)
  if(obj instanceof PDFRef)stack.push(ctx.lookup(obj))
  else if(obj instanceof PDFStream)stack.push(obj.dict)
  else if(obj instanceof PDFArray){for(let i=0;i<obj.size();i++)stack.push(obj.get(i))}
  else if(obj instanceof PDFDict){
   requireValid(!obj.has(PDFName.of('ByteRange'))&&String(obj.get(PDFName.of('Type')))!=='/Sig','signed')
   for(const [key,value] of obj.entries()){
    if(key.decodeText()==='Metadata'){r.XMP=true;if(selected(keys,'XMP'))obj.delete(key);else stack.push(value)}
    else stack.push(value)
   }
  }
 }
 for(const [ref] of ctx.enumerateIndirectObjects())if(!seen.has(ref))ctx.delete(ref)
 return {r,pages,pack:()=>doc.save({useObjectStreams:false,updateFieldAppearances:false,addDefaultPage:false})}
}
async function parse(b,ext,keys=['all']){
 const data=await readFormat(b,ext,keys)
 if(!data.type)data.groups=docGroups(data.r)
 return data
}
async function readFormat(b,ext,keys){
 if(ext==='pdf')return pdf(b,keys)
 if(ext==='svg')return vector(b,keys)
 if(ext==='mp3')return audio(b,keys)
 if(['ppt','pps','pot'].includes(ext))throw Error('legacy')
 if(['pptm','ppsm','potm'].includes(ext))throw Error('signed')
 if(['docx','xlsx',...presentations].includes(ext)){
  if(b[0]===208&&b[1]===207)throw Error('protected')
  requireValid(b[0]===80&&b[1]===75,'package')
  return office(b,ext,keys)
 }
 const {type,r}=inspect(b)
 return {type,r}
}
// Fixed-size edits preserve HEIF extents and movie sample offsets.
const mediaExt=['jpg','jpeg','png','webp','heic','heif','mp4','mov']
function media(b,ext,remove=[]){
 const view=new DataView(b.buffer,b.byteOffset,b.length),r={},groups=new Set(),jobs=[]
 const text=(p,n=4)=>String.fromCharCode(...b.subarray(p,p+n))
 const check=x=>requireValid(x,'layout')
 const select=k=>remove.includes(k)||remove.includes('all')
 const mark=(k,fn)=>{groups.add(k);if(select(k))jobs.push(fn)}
 let point,type,output=b
 function tiff(a,z){
  if(text(a,6)==='Exif\0\0')a+=6
  const d=new DataView(b.buffer,b.byteOffset+a,z-a),le=d.getUint16(0)===0x4949
  const u=p=>d.getUint16(p,le),v=p=>d.getUint32(p,le)
  check((le||u(0)===0x4d4d)&&u(2)===42)
  const base=v(4),n=u(base)
  check(n<=2048&&base+6+n*12<=z-a)
  for(let j=0;j<n;j++){
   const ptr=base+2+j*12
   if(u(ptr)!==0x8825)continue
   const off=v(ptr+8),count=u(off),end=off+6+12*count
   check(count<256&&end<=d.byteLength&&off>=8)
   const spans=[[off,end]],coords={}
   for(let x=off+2;x<end-4;x+=12){
    const id=u(x),fmt=u(x+2),len=v(x+4)*[0,1,1,2,4,8,1,1,2,4,8,4,8][fmt]
    const pos=len>4?v(x+8):x+8
    check(Number.isFinite(len)&&pos+len<=d.byteLength)
    if(len>4)spans.push([pos,pos+len])
    if((id===1||id===3)&&fmt===2)coords[id]=text(a+pos,1)
    if((id===2||id===4)&&fmt===5&&len===24)
      coords[id]=[0,1,2].reduce((sum,i)=>sum+v(pos+i*8)/v(pos+i*8+4)/60**i,0)
   }
   if(['N','S'].includes(coords[1])&&['E','W'].includes(coords[3])&&coords[2]<=90&&coords[4]<=180)
     point=[coords[2]*(coords[1]==='S'?-1:1),coords[4]*(coords[3]==='W'?-1:1)]
   if(!select('exif'))mark('gps',()=>{
    for(const [p,q] of spans)b.fill(0,a+p,a+q)
    b.copyWithin(a+ptr,a+ptr+12,a+base+6+n*12)
    b.fill(0,a+base+6+n*12-12,a+base+6+n*12)
    d.setUint16(base,n-1,le)
   })
   else groups.add('gps')
  }
 }
 function boxes(start,end){
  const list=[]
  for(let p=start;p<end;){
   check(p+8<=end&&list.length<50000)
   const n=view.getUint32(p),s=p+(n===1?16:8),z=n===0?end:p+(n===1?Number(view.getBigUint64(p+8)):n)
   check(z>=s&&z<=end)
   list.push({p,s,z,k:text(p+4)})
   p=z
  }
  return list
 }
 if(['mp4','mov'].includes(ext)){
  let tracks=0
  const top=boxes(0,b.length)
  check(top.some(o=>o.k==='mdat')&&top.some(o=>o.k==='moov'))
  function visit(list,depth){
   check(depth<9)
   for(const {p,s,z,k} of list){
    if(k==='trak')tracks++
    if(['moov','trak','mdia'].includes(k))visit(boxes(s,z),depth+1)
    if(['udta','meta','XMP_','©xyz'].includes(k)||k==='uuid'&&text(s,4)==='¾zÏË'){
     r['QuickTime / '+k]=true
     mark('tags',()=>{b.set(enc.encode('free'),p+4);b.fill(0,s,z)})
    }
    if(['mvhd','mdhd','tkhd'].includes(k)){
     const end=s+4+(b[s]===1?16:8)
     check(end<=z&&b[s]<=1)
     if(b.subarray(s+4,end).some(Boolean)){
      r['QuickTime dates']=true
      mark('dates',()=>b.fill(0,s+4,end))
     }
    }
   }
  }
  visit(top,0);check(tracks>0)
 }else if(['heic','heif'].includes(ext)){
  const top=boxes(0,b.length),meta=top.find(x=>x.k==='meta')
  check(meta&&top.some(x=>x.k==='ftyp'&&/heic|heix|mif1|hevc/.test(text(x.s,4))))
  const children=boxes(meta.s+4,meta.z),info=children.find(x=>x.k==='iinf'),loc=children.find(x=>x.k==='iloc')
  check(info&&loc)
  const kinds=new Map()
  for(const {s,k,z} of boxes(info.s+(b[info.s]?8:6),info.z)){
   check(k==='infe'&&[2,3].includes(b[s]))
   const wide=b[s]===3,id=wide?view.getUint32(s+4):view.getUint16(s+4),q=s+(wide?10:8)
   check(q+4<=z)
   const kind=text(q)
   if(kind==='Exif'||kind==='mime'&&/rdf\+xml|application\/xml/.test(text(q+4,Math.min(256,z-q-4))))kinds.set(id,kind)
  }
  let pos=loc.s
  const read=n=>{check(n<=8&&pos+n<=loc.z);let value=0;while(n--)value=value*256+b[pos++];check(Number.isSafeInteger(value));return value}
  const ver=read(1);read(3);check(ver<=2)
  const sizes=read(1),more=read(1),idWidth=ver<2?2:4,num=read(idWidth)
  check(num>0&&num<50000)
  const ranges=[]
  for(let i=0;i<num;i++){
   const id=read(idWidth),method=ver?read(2)&15:0,ref=read(2),base=read(more>>4),count=read(2)
   const kind=kinds.get(id)
   if(kind)check(count===1&&!ref&&!method)
   for(let j=0;j<count;j++){
    if(ver)read(more&15)
    const start=base+read(sizes>>4),end=start+read(sizes&15)
    if(!method&&!ref)ranges.push([start,end])
    if(!kind)continue
    check(top.some(x=>x.k==='mdat'&&start>=x.s&&end<=x.z)&&end>start)
    if(kind==='Exif'){
     const a=start+4+view.getUint32(start)
     check(a+14<=end)
     const empty=[77,77,0,42,0,0,0,8,0,0,0,0,0,0]
     if(!empty.every((v,i)=>b[a+i]===v)||b.subarray(a+14,end).some(Boolean)){
      r.EXIF=true;exif(b.subarray(a,end),r);tiff(a,end)
      mark('exif',()=>{b.fill(0,start,end);b.set(empty,start+4)})
     }
    }else if(b.subarray(start,end).some(v=>v!==32)){
     r.XMP=true;mark('xmp',()=>b.fill(32,start,end))
    }
    kinds.delete(id)
   }
  }
  ranges.sort((a,b)=>a[0]-b[0])
  check(!kinds.size&&ranges.every(([start,end],i)=>end<=b.length&&(!i||start>=ranges[i-1][1])))
 }else{
  const info=inspect(b);type=info.type;Object.assign(r,info.r)
  const cuts=[],crc=[]
  function block(p,z,key,a,end){
   if(key==='exif'){
    try{tiff(a,end)}catch(e){if(select('gps')&&!select('exif'))throw e}
    if(type==='png')crc.push([p,z])
   }
   mark(key,()=>cuts.push([p,z,key]))
  }
  if(type==='jpeg'){
   let p=2
   while(p<b.length){
    const start=p
    while(b[p]===255)p++
    const code=b[p++]
    if(code===218||code===217)break
    const z=p+view.getUint16(p),a=p+2
    if(code===225)block(start,z,text(a,6)==='Exif\0\0'?'exif':'xmp',a,z)
    if(code===237||code===254)block(start,z,'comments')
    p=z
   }
  }else if(type==='png'){
   for(let p=8;p<b.length;){
    const k=text(p+4),z=p+12+view.getUint32(p)
    if(k==='eXIf')block(p,z,'exif',p+8,z-4)
    if(['tEXt','iTXt','zTXt','tIME'].includes(k))block(p,z,'comments')
    if(k==='IEND')break
    p=z
   }
  }else{
   for(let p=12;p<b.length;){
    const k=text(p),len=view.getUint32(p+4,true),z=p+8+len+len%2
    if(k==='EXIF'||k==='XMP ')block(p,z,k==='EXIF'?'exif':'xmp',p+8,p+8+len)
    p=z
   }
  }
  jobs.push(()=>{
   if(select('gps'))for(const [p,z] of crc){
    let c=-1
    for(let i=p+4;i<z-4;i++){c^=b[i];for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0)}
    view.setUint32(z-4,~c)
   }
   if(!cuts.length)return
   let offset=0,last=0
   for(const [p,z,key] of cuts){
    if(type==='webp'&&text(12)==='VP8X')b[20]&=~(key==='exif'?8:4)
    b.copyWithin(offset,last,p);offset+=p-last;last=z
   }
   b.copyWithin(offset,last);output=b.subarray(0,offset+b.length-last)
   if(type==='webp')view.setUint32(4,output.length-8,true)
  })
 }
 if(remove.length)for(const job of jobs)job()
 return {r,point,type,groups:[...groups],bytes:output}
}
function cleanMedia(bytes,ext,remove){
 const out=media(bytes,ext,remove)
 const after=media(out.bytes,ext)
 requireValid(!after.groups.some(k=>remove.includes('all')||remove.includes(k)),'verify')
 return {...out,after:after.groups}
}

async function main(){
 if(!['inspect','clean'].includes(command)){usage();if(command!=='--help')process.exitCode=1;return}
 const files=[]
 let dir='clean',remove=['all']
 while(args.length){
  const a=args.shift()
  if(a==='--out')dir=args.shift()
  else if(a==='--remove')remove=(args.shift()||'').split(',')
  else if(a==='--'){files.push(...args);break}
  else if(a.startsWith('-'))throw Error('Unknown option '+a)
  else files.push(a)
 }
 if(!files.length||!dir||remove.some(k=>!docGroups({[k]:true}).length&&!['gps','exif','xmp','comments','tags','dates','all'].includes(k)))throw Error('Check arguments with --help')
 for(const file of files)try{
  const ext=path.extname(file).toLowerCase().slice(1)
  setup(ext);const supported=mediaExt.includes(ext)
  if(!supported&&!['pdf','mp3','svg','docx','xlsx',...presentations].includes(ext))throw Error('Unsupported extension')
  if(fs.statSync(file).size>300000000)throw Error('300 MB limit')
  const bytes=new Uint8Array(fs.readFileSync(file))
  const result=supported?media(bytes,ext):await parse(bytes,ext,remove)
  if(command==='inspect'){console.log(JSON.stringify({file,fields:result.r,groups:result.groups,coordinates:result.point}));continue}
  let out
  if(supported){
   if(!remove.includes('all')&&!remove.some(k=>result.groups.includes(k)))throw Error('No matching groups')
   out=cleanMedia(bytes,ext,remove).bytes
  }else{
   if(!remove.includes('all')&&!remove.some(k=>result.groups.includes(k)))throw Error('No matching groups')
   out=result.bytes||await result.pack()
   const check=await parse(out,ext)
   requireValid(!check.groups.some(k=>selected(remove,k))&&check.pages===result.pages,'verify')
  }
  fs.mkdirSync(dir,{recursive:true})
  let dest
  for(let n=1;;n++){
   dest=path.join(dir,'clean-'+n+'.'+ext)
   try{fs.writeFileSync(dest,out,{flag:'wx'});break}catch(e){if(e.code!=='EEXIST')throw e}
  }
  console.log(JSON.stringify({file,saved:dest}))
 }catch(e){console.error(file+': '+e.message);process.exitCode=1}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
