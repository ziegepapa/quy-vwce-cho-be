/* Offline local report export. Raster pages preserve Vietnamese system-font glyphs on iOS.
 * PDF 1.4, A4, 2x canvas (144 dpi). No server, telemetry, font download or ledger writes.
 */
export function pdfFromJpegs(pages) {
  const enc=new TextEncoder(), chunks=[], offsets=[0]; let length=0;
  const put=x=>{const b=typeof x==="string"?enc.encode(x):x;chunks.push(b);length+=b.length;};
  const obj=(n,body)=>{offsets[n]=length;put(n+" 0 obj\n");put(body);put("\nendobj\n");};
  put("%PDF-1.4\n");
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  obj(2,"<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>");
  pages.forEach(({bytes,width,height},i)=>{
    const n=3+i*3, stream="q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n";
    obj(n,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 "+(n+1)+" 0 R >> >> /Contents "+(n+2)+" 0 R >>");
    offsets[n+1]=length;put((n+1)+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+bytes.length+" >>\nstream\n");put(bytes);put("\nendstream\nendobj\n");
    obj(n+2,"<< /Length "+enc.encode(stream).length+" >>\nstream\n"+stream+"endstream");
  });
  const start=length;
  put("xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
  return new Blob(chunks,{type:"application/pdf"});
}
export function createReportPdf(lines) {
  const pages=[];let canvas,ctx,y,page=0;
  const W=595,H=842,M=36,limit=790, font="system-ui, -apple-system, Arial, sans-serif";
  function finish(){
    if(!canvas)return;
    ctx.fillStyle="#64748b";ctx.font="9px "+font;
    ctx.fillText("VWCE Vault  |  "+page,M,815);
    const raw=atob(canvas.toDataURL("image/jpeg",.94).split(",")[1]);
    pages.push({bytes:Uint8Array.from(raw,c=>c.charCodeAt(0)),width:canvas.width,height:canvas.height});
    canvas.width=1;canvas.height=1;
  }
  function next(){
    finish();page++;
    canvas=document.createElement("canvas");canvas.width=W*2;canvas.height=H*2;
    ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
    ctx.scale(2,2);ctx.fillStyle="#ffffff";ctx.fillRect(0,0,W,H);
    ctx.fillStyle="#15354b";ctx.fillRect(0,0,W,77);
    ctx.fillStyle="#ffffff";ctx.font="bold 19px "+font;ctx.fillText(lines[0],M,37);
    ctx.font="11px "+font;ctx.fillText(lines[1]+"  |  "+lines[2],M,57);
    y=97;
  }
  function wrap(text,max){
    const words=String(text).split(/\s+/),rows=[];let row="";
    for(const word of words){
      const combined=row?row+" "+word:word;
      if(row&&ctx.measureText(combined).width>max){rows.push(row);row="";}
      if(ctx.measureText(word).width>max){
        for(const char of word){if(row&&ctx.measureText(row+char).width>max){rows.push(row);row="";}row+=char;}
      }else row=row?row+" "+word:word;
    }
    if(row)rows.push(row);return rows;
  }
  function paragraph(text,size,color,bold=false){
    ctx.font=(bold?"bold ":"")+size+"px "+font;
    const rows=wrap(text,W-M*2),step=size+4;
    for(const row of rows){
      if(y+step>limit){next();ctx.font=(bold?"bold ":"")+size+"px "+font;}
      ctx.fillStyle=color;ctx.fillText(row,M,y);y+=step;
    }
  }
  let tableHead=null;
  const columns=[44,117,99,99,76,88];
  function tableRow(parts,heading=false){
    ctx.font=(heading?"bold ":"")+"9px "+font;
    const cells=parts.map((v,i)=>wrap(v,columns[i]-12));
    const height=Math.max(...cells.map(c=>c.length))*12+10;
    if(y+height>limit){next();if(!heading&&tableHead)tableRow(tableHead,true);}
    ctx.fillStyle=heading?"#e8eff3":"#f6f8fa";ctx.fillRect(M,y-10,W-2*M,height);
    ctx.fillStyle=heading?"#15354b":"#334155";ctx.font=(heading?"bold ":"")+"9px "+font;
    let x=M;
    cells.forEach((cell,i)=>{ctx.textAlign=i<2?"left":"right";cell.forEach((line,j)=>ctx.fillText(line,i<2?x+6:x+columns[i]-6,y+12*j));x+=columns[i];});
    ctx.textAlign="left";y+=height+2;
  }
  next();
  for(const line of lines.slice(3)){
    if(!line){y+=8;continue;}
    const parts=line.split(" | ");
    if(parts.length===6){
      const header=tableHead===null;if(header)tableHead=parts;
      tableRow(parts,header);
    }else if(parts.length===3){
      ctx.font="9.5px "+font;
      const noteHeight=wrap(parts[2],W-M*2).length*13.5;
      if(y+noteHeight+27>limit)next();
      paragraph(parts[0]+"  •  "+parts[1],11,"#102d40",true);
      paragraph(parts[2],9.5,"#475569");y+=4;
    }else{
      const section=parts.length===1&&!line.includes(":")&&!line.startsWith("http")&&!line.startsWith("Destatis");
      paragraph(line,section?12:9.5,section?"#15354b":"#475569",section);y+=section?5:3;
    }
  }
  finish();return pdfFromJpegs(pages);
}
export async function saveReport(lines,name,pdf=true){
  const blob=pdf?createReportPdf(lines):new Blob([lines.join("\n")+"\n"],{type:"text/plain;charset=utf-8"});
  const filename=name+(pdf?".pdf":".txt"),file=new File([blob],filename,{type:blob.type});
  if(pdf&&navigator.canShare?.({files:[file]})&&navigator.share){
    try{await navigator.share({files:[file],title:name});return;}catch(e){if(e?.name==="AbortError")return;}
  }
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  // Safari needs the URL alive until the share/download sheet reads it.
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
