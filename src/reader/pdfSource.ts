import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc=worker;
const assetRoot=import.meta.env.DEV?'/node_modules/pdfjs-dist/':import.meta.env.BASE_URL+'pdfjs/';
export function openPdf(blob:Blob){
  const url=URL.createObjectURL(blob);
  const task=getDocument({url,isEvalSupported:false,useSystemFonts:true,
    cMapUrl:assetRoot+'cmaps/',cMapPacked:true,standardFontDataUrl:assetRoot+'standard_fonts/'});
  return {task,close(){void task.destroy();URL.revokeObjectURL(url)}};
}
