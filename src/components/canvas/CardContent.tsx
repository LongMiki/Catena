import {MarkdownPreview} from './MarkdownPreview';
import type {ReactNode} from 'react';
import {fence,resolveFormat,standaloneUrl,type Format} from '../../engines/content';

function bookmark(body:string,source:string,image=false){
  const url=standaloneUrl(body)||standaloneUrl(source);
  return <>{url&&<a className="nodrag" href={url} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>{image?'打开外部图片 · ':''}{url}</a>}
    {image&&url&&<small>仅保存链接。离线使用请上传图片。</small>}
    {body&&body.trim()!==url&&<p className="canvas-card-text">{body}</p>}</>;
}
const render:Record<Format,(body:string,source:string)=>ReactNode>={
  link:bookmark,imageLink:(body,source)=>bookmark(body,source,true),
  text:body=><p className="canvas-card-text">{body}</p>,
  code:body=><pre className="nowheel"><code>{fence.exec(body.trim())?.[2]??body}</code></pre>,
  markdown:body=><MarkdownPreview body={body}/>
};
export function CardContent({body,source,override,bookmarkCard}:{body:string;source:string;override?:Format;bookmarkCard:boolean}){
  const detected=resolveFormat(body,override);
  const format=!override&&bookmarkCard&&detected==='text'&&standaloneUrl(source)?'link':detected;
  return <div data-content-format={format}>{render[format](body,source)}</div>;
}
