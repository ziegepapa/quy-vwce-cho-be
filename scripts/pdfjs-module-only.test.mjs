import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { stripUnusedPdfGlobals } from "./pdfjs-module-only.mjs";
const require=createRequire(import.meta.url);
const fixture="const getDocument=()=>1; const HighlightOutliner=class{}; globalThis._pdfjsTestingUtils={HighlightOutliner}; globalThis.pdfjsLib={getDocument,HighlightOutliner}; export {getDocument};";
test("PDF module-only transform removes only unused global namespace assignments",()=>{
  const result=stripUnusedPdfGlobals(fixture);
  assert.match(result,/export \{getDocument\}/);
  assert.doesNotMatch(result,/globalThis/);
  assert.throws(()=>stripUnusedPdfGlobals(fixture+"console.log(globalThis.pdfjsLib)"),/unexpected global use/);
  assert.throws(()=>stripUnusedPdfGlobals(fixture.replace("{getDocument,HighlightOutliner}","{getDocument:call()}")),/namespace shape/);
});
test("locked PDF.js actual module satisfies strict global-only guard",()=>{
  const original=readFileSync(require.resolve("pdfjs-dist/build/pdf.mjs"),"utf8");
  const result=stripUnusedPdfGlobals(original);
  assert.ok(result.length<original.length);
  assert.doesNotMatch(result,/globalThis\s*\.\s*(?:pdfjsLib|_pdfjsTestingUtils)\s*=/);
  assert.match(result,/getDocument/);
});

test("application sources do not depend on the removed global viewer namespaces",()=>{
  function walk(dir){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const path=dir+"/"+entry.name;
      if(entry.isDirectory()) walk(path);
      else if(/\.(?:[cm]?js|jsx|tsx?|html)$/.test(path)){
        const source=readFileSync(path,"utf8");
        assert.doesNotMatch(source,/\b(?:pdfjsLib|_pdfjsTestingUtils)\b|pdfjs-dist\/(?:legacy\/)?web\//,path);
      }
    }
  }
  walk("src");
  walk("public");
  assert.doesNotMatch(readFileSync("index.html","utf8"),/\b(?:pdfjsLib|_pdfjsTestingUtils)\b/);
});

test("static conditional testing namespace is removed without altering the surrounding condition",()=>{
  const nested=fixture.replace("globalThis._pdfjsTestingUtils={HighlightOutliner};","if (true) { globalThis._pdfjsTestingUtils={HighlightOutliner}; }");
  assert.match(stripUnusedPdfGlobals(nested),/if \(true\) \{ void 0;/);
});
