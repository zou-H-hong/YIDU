import JSZip from 'jszip';
function pdf(){
  const pages=[1,2].map(n=>'BT /F1 23 Tf 45 610 Td (Document page '+n+') Tj ET');
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[5,6].map(k=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 7 0 R >> >> /Contents '+k+' 0 R >>'),
    ...pages.map(s=>'<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream'),'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let raw='%PDF-1.4\n',xref='xref\n0 8\n0000000000 65535 f \n';
  objects.forEach((obj,i)=>{xref+=String(raw.length).padStart(10,'0')+' 00000 n \n';raw+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'});
  return btoa(raw+xref+'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n'+raw.length+'\n%%EOF');
}
const zip=new JSZip();
zip.file('mimetype','application/epub+zip');
zip.file('META-INF/container.xml','<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>跨章阅读</dc:title><dc:language>zh</dc:language><dc:identifier id="id">navtest</dc:identifier></metadata>
<manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="img" href="figure.svg" media-type="image/svg+xml"/></manifest>
<spine><itemref idref="a"/><itemref idref="b"/></spine></package>`);
zip.file('figure.svg','<svg xmlns="http://www.w3.org/2000/svg" width="260" height="110"><rect width="260" height="110" rx="9" fill="#8caeb2"/></svg>');
for(const id of ['a','b'])zip.file(id+'.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>测试</title></head><body><p>章节'+id+'的示例正文</p><img src="figure.svg"/></body></html>');
const epub=await zip.generateAsync({type:'base64'});
zip.file('a.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>长章节</title></head><body>'+('<p>阅读第一章，跨过多屏之后应该仍能顺畅进入下一章。</p>').repeat(55)+'</body></html>');
const longEpub=await zip.generateAsync({type:'base64',compression:'DEFLATE'});
export {pdf,epub,longEpub};
