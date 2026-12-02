/* Local text PDF with embedded OFL Noto Sans. No financial data is sent anywhere. */
let pendingFont;
export function prepareReportExport(){
  return pendingFont??=(fetch(new URL("./annual-report-font.ttf",import.meta.url),{cache:"force-cache"}).then(r=>{if(!r.ok)throw Error("PDF font unavailable");return r.arrayBuffer();}).catch(e=>{pendingFont=undefined;throw e;}));
}
const encoder=new TextEncoder(),hex=(v,n=4)=>v.toString(16).padStart(n,"0").toUpperCase();
const unicodeHex=s=>Array.from({length:s.length},(_,i)=>hex(s.charCodeAt(i))).join("");
const normalize=s=>String(s).normalize("NFC").replace(/\u00a0|\u202f/g," ");
function fontMetrics(buffer){
  const d=new DataView(buffer),u16=o=>d.getUint16(o),i16=o=>d.getInt16(o),u32=o=>d.getUint32(o),tables={};
  if(u32(0)!==0x10000)throw Error("Expected TrueType font");
  for(let i=0;i<u16(4);i++){const p=12+16*i,tag=String.fromCharCode(...new Uint8Array(buffer,p,4));tables[tag]=u32(p+8);}
  for(const tag of ["head","hhea","hmtx","cmap","maxp"])if(tables[tag]===undefined)throw Error("Incomplete font");
  const head=tables.head,hhea=tables.hhea,cmap=tables.cmap,scale=1000/u16(head+18),count=u16(hhea+34);
  let four=0,twelve=0;
  for(let i=0;i<u16(cmap+2);i++){const off=cmap+u32(cmap+4+8*i+4),format=u16(off);if(format===4)four=off;if(format===12)twelve=off;}
  function gid(cp){
    if(twelve){let lo=0,hi=u32(twelve+12)-1;while(lo<=hi){const m=(lo+hi)>>1,p=twelve+16+m*12,a=u32(p),b=u32(p+4);if(cp<a)hi=m-1;else if(cp>b)lo=m+1;else return u32(p+8)+cp-a;}}
    if(!four||cp>65535)return 0;
    const n=u16(four+6)/2,end=four+14,start=end+2*n+2,delta=start+2*n,range=delta+2*n;
    for(let i=0;i<n;i++){if(cp>u16(end+2*i))continue;if(cp<u16(start+2*i))return 0;const r=u16(range+2*i),v=r?u16(range+2*i+r+2*(cp-u16(start+2*i))):cp;return v?(v+i16(delta+2*i))&65535:0;}return 0;
  }
  return {gid,width:g=>Math.round(u16(tables.hmtx+4*Math.min(g,count-1))*scale),
    bbox:[36,38,40,42].map(o=>Math.round(i16(head+o)*scale)),
    ascent:Math.round(i16(hhea+4)*scale),descent:Math.round(i16(hhea+6)*scale)};
}
export async function createReportPdf(lines){
  const font=await prepareReportExport(),metrics=fontMetrics(font),chars=new Map(),glyphs=[0],widths=[0],texts=[""];
  function code(ch){if(chars.has(ch))return chars.get(ch);const g=metrics.gid(ch.codePointAt(0));if(!g)throw Error("PDF font missing glyph "+ch);const cid=glyphs.length;if(cid>65535)throw Error("Too many glyphs");chars.set(ch,cid);glyphs.push(g);widths.push(metrics.width(g));texts.push(ch);return cid;}
  const encode=s=>[...normalize(s)].map(ch=>hex(code(ch))).join("");
  const width=(s,size)=>[...normalize(s)].reduce((n,ch)=>n+widths[code(ch)]*size/1000,0);
  const W=595.28,H=841.89,M=34,R=W-M,limit=799,pages=[];let current,y;
  const n=v=>Number(v.toFixed(2)),ptext=(s,x,top,size=10,color="0.11 0.19 0.26",right=false)=>{
    s=normalize(s);if(right)x-=width(s,size);current.ops.push(color+" rg BT /F1 "+size+" Tf 1 0 0 1 "+n(x)+" "+n(H-top)+" Tm <"+encode(s)+"> Tj ET");
  };
  const rect=(x,top,w,h,color)=>current.ops.push(color+" rg "+n(x)+" "+n(H-top-h)+" "+n(w)+" "+n(h)+" re f");
  const line=(top)=>current.ops.push("0.87 0.90 0.92 RG 0.45 w "+n(M)+" "+n(H-top)+" m "+n(R)+" "+n(H-top)+" l S");
  function next(){current={ops:[],links:[]};pages.push(current);rect(0,0,W,72,"0.08 0.19 0.28");ptext(lines[0],M,30,18,"1 1 1");ptext(lines[1]+"  |  "+lines[2],M,51,10,"1 1 1");ptext("VWCE Vault · "+pages.length,M,823,8,"0.35 0.42 0.48");y=89;}
  function wrap(s,max,size){const out=[];let row="";for(const word of normalize(s).split(/\s+/)){const trial=row?row+" "+word:word;if(row&&width(trial,size)>max){out.push(row);row="";}if(width(word,size)>max){for(const ch of word){if(row&&width(row+ch,size)>max){out.push(row);row="";}row+=ch;}}else row=row?row+" "+word:word;}if(row)out.push(row);return out;}
  const ensure=h=>{if(y+h>limit)next();};
  function paragraph(s,size=9,color="0.28 0.34 0.4"){const rows=wrap(s,R-M,size);ensure(rows.length*(size+3)+3);for(const row of rows){ptext(row,M,y+size,size,color);y+=size+3;}y+=3;}
  function heading(s){ensure(45);rect(M,y,R-M,19,"0.91 0.94 0.96");ptext(s,M+6,y+13,11);y+=22;}
  function metric(parts){const value=parts[1],size=10;const note=wrap(parts[2],R-M-12,8.5),label=wrap(parts[0],R-M-142,size);const height=Math.max(label.length*13,13)+note.length*11+7;ensure(height);const top=y;ptext(value,R-6,top+11,11,"0.08 0.19 0.28",true);label.forEach((s,i)=>ptext(s,M+6,top+11+i*13,size));let yy=top+Math.max(label.length*13,13)+9;for(const s of note){ptext(s,M+6,yy,8.5,"0.3 0.36 0.42");yy+=11;}y+=height;line(y);}
  const cols=[40,116,94,94,80,R-M-424];
  const tableHeight=(parts,head=false)=>Math.max(...parts.map((s,i)=>wrap(s,cols[i]-10,8.5).length))*11+8;
  function tableRow(parts,head=false){const height=tableHeight(parts,head);rect(M,y,R-M,height,head?"0.85 0.90 0.94":"0.97 0.98 0.99");let x=M;parts.forEach((s,i)=>{wrap(s,cols[i]-10,8.5).forEach((w,j)=>ptext(w,i<2?x+5:x+cols[i]-5,y+11+j*11,8.5,"0.11 0.19 0.26",i>=2));x+=cols[i];});y+=height+1;}
  next();
  for(let i=3;i<lines.length;i++){
    const s=lines[i],parts=s.split(" | ");
    if(!s){y+=4;continue;}
    if(lines[i+1]?.split(" | ").length===6&&parts.length===1){
      const header=lines[i+1].split(" | "),rows=[];let j=i+2;while(j<lines.length&&lines[j].split(" | ").length===6)rows.push(lines[j++].split(" | "));
      const need=24+tableHeight(header,true)+rows.reduce((sum,row)=>sum+tableHeight(row)+1,0);
      if(need<=limit-89)ensure(need);else ensure(70);
      heading(s);tableRow(header,true);
      for(const row of rows){if(y+tableHeight(row)>limit){next();heading(s);tableRow(header,true);}tableRow(row);}
      i=j-1;continue;
    }
    if(parts.length===3){metric(parts);continue;}
    if(/^https:\/\/www\.destatis\.de\//.test(s)){const label="Destatis · VPI / CPI (2020 = 100)";ensure(16);ptext(label,M,y+10,9,"0.05 0.30 0.53");current.links.push({url:s,x:M,y:H-y-13,w:width(label,9),h:13});y+=15;continue;}
    if(i>3&&parts.length===1&&lines[i+1]?.includes(" · ")&&lines[i+2]?.split(" | ").length===3){heading(s);continue;}
    paragraph(s);
  }
  // Serialize standard PDF text objects with explicit Unicode CMap and glyph mapping.
  const chunks=[],offsets=[0];let length=0,nextId=1;const objects=new Map();
  const reserve=()=>nextId++,set=(id,body)=>objects.set(id,body);
  const stream=(bytes,extra="")=>["<< /Length "+bytes.length+" "+extra+" >>\nstream\n",bytes,"\nendstream"];
  const bytes=s=>encoder.encode(s);
  const root=reserve(),pagesId=reserve(),type0=reserve(),cidFont=reserve(),descriptor=reserve(),fontFile=reserve(),unicode=reserve(),gidMap=reserve();
  set(fontFile,stream(new Uint8Array(font),"/Length1 "+font.byteLength));
  const map=new Uint8Array(glyphs.length*2);glyphs.forEach((g,i)=>{map[i*2]=g>>8;map[i*2+1]=g&255;});set(gidMap,stream(map));
  const cmap=["/CIDInit /ProcSet findresource begin","12 dict begin","begincmap","/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def","/CMapName /VaultUnicode def","/CMapType 2 def","1 begincodespacerange","<0000> <FFFF>","endcodespacerange"];
  for(let i=1;i<texts.length;i+=100){const end=Math.min(texts.length,i+100);cmap.push((end-i)+" beginbfchar");for(let j=i;j<end;j++)cmap.push("<"+hex(j)+"> <"+unicodeHex(texts[j])+">");cmap.push("endbfchar");}cmap.push("endcmap","CMapName currentdict /CMap defineresource pop","end","end");
  set(unicode,stream(bytes(cmap.join("\n"))));
  set(descriptor,"<< /Type /FontDescriptor /FontName /NotoSans-Regular /Flags 32 /FontBBox ["+metrics.bbox.join(" ")+"] /ItalicAngle 0 /Ascent "+metrics.ascent+" /Descent "+metrics.descent+" /CapHeight 714 /StemV 80 /FontFile2 "+fontFile+" 0 R >>");
  set(cidFont,"<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoSans-Regular /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor "+descriptor+" 0 R /DW 1000 /W [1 ["+widths.slice(1).join(" ")+"]] /CIDToGIDMap "+gidMap+" 0 R >>");
  set(type0,"<< /Type /Font /Subtype /Type0 /BaseFont /NotoSans-Regular /Encoding /Identity-H /DescendantFonts ["+cidFont+" 0 R] /ToUnicode "+unicode+" 0 R >>");
  const kids=pages.map(page=>{const id=reserve(),contents=reserve(),annots=page.links.map(a=>{const aid=reserve();set(aid,"<< /Type /Annot /Subtype /Link /Rect ["+[a.x,a.y,a.x+a.w,a.y+a.h].map(n).join(" ")+"] /Border [0 0 0] /A << /S /URI /URI ("+a.url.replace(/[()\\]/g,"\\$&")+") >> >>");return aid+" 0 R";});
    set(contents,stream(bytes(page.ops.join("\n")+"\n")));
    set(id,"<< /Type /Page /Parent "+pagesId+" 0 R /MediaBox [0 0 "+W+" "+H+"] /Resources << /Font << /F1 "+type0+" 0 R >> >> /Contents "+contents+" 0 R /Annots ["+annots.join(" ")+"] >>");return id+" 0 R";});
  set(root,"<< /Type /Catalog /Pages "+pagesId+" 0 R >>");set(pagesId,"<< /Type /Pages /Count "+pages.length+" /Kids ["+kids.join(" ")+"] >>");
  function put(x){const b=typeof x==="string"?bytes(x):x;chunks.push(b);length+=b.length;}
  put("%PDF-1.4\n%");put(new Uint8Array([226,227,207,211]));put("\n");
  for(let id=1;id<nextId;id++){offsets[id]=length;put(id+" 0 obj\n");const body=objects.get(id);if(Array.isArray(body))body.forEach(put);else put(body);put("\nendobj\n");}
  const xref=length;put("xref\n0 "+nextId+"\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+nextId+" /Root "+root+" 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
  return new Blob(chunks,{type:"application/pdf"});
}
export async function saveReport(lines,name,pdf=true){
  const blob=pdf?await createReportPdf(lines):new Blob(["\uFEFF",lines.join("\r\n"),"\r\n"],{type:"text/plain;charset=utf-8"});
  const filename=name+(pdf?".pdf":".txt"),file=new File([blob],filename,{type:pdf?"application/pdf":"text/plain"});
  // iOS receives actual file bytes, not a title-only share item.
  if(navigator.canShare?.({files:[file]})&&navigator.share){
    try{await navigator.share({files:[file]});return;}catch(e){if(e?.name==="AbortError")return;}
  }
  const url=URL.createObjectURL(file),a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
