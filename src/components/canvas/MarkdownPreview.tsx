import type {ReactNode} from 'react';
import {standaloneUrl} from '../../engines/content';

// Construct React nodes only. Raw HTML and unsupported links stay literal.
function inline(line:string):ReactNode[]{
  const tokens=/\x60([^\x60]+)\x60|\*\*([^*]+)\*\*|~~([^~]+)~~|\*([^*]+)\*|(!?)\[([^\]]+)\]\(([^\s)]+)\)/g;
  const out:ReactNode[]=[];
  let offset=0;
  for(const match of line.matchAll(tokens)){
    const [raw,code,bold,deleted,italic,image,label,target]=match;
    const key=match.index;
    out.push(line.slice(offset,key));
    const url=target&&standaloneUrl(target);
    if(code)out.push(<code key={key}>{code}</code>);
    else if(bold)out.push(<strong key={key}>{bold}</strong>);
    else if(deleted)out.push(<del key={key}>{deleted}</del>);
    else if(italic)out.push(<em key={key}>{italic}</em>);
    else if(url)out.push(<a key={key} className="nodrag" href={url} title={url} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()}>{image?'图片 · ':''}{label}</a>);
    else out.push(raw);
    offset=key+raw.length;
  }
  return [...out,line.slice(offset)];
}

const list=/^(\d+\.|[-*+])\s+(.+)$/;
export function MarkdownPreview({body}:{body:string}){
  const lines=body.split(/\r?\n/),blocks:ReactNode[]=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i],heading=/^(#{1,6})\s+(.+)/.exec(line),first=list.exec(line);
    if(/^\x60{3}/.test(line)){
      const start=i;
      while(i+1<lines.length&&!/^\x60{3}\s*$/.test(lines[i+1]))i++;
      blocks.push(<pre key={start} className="nowheel"><code>{lines.slice(start+1,i+1).join('\n')}</code></pre>);
      i++;
    }else if(first){
      const start=i,ordered=first[1].endsWith('.'),items:ReactNode[]=[];
      for(;i<lines.length;i++){
        const item=list.exec(lines[i]);
        if(!item||item[1].endsWith('.')!==ordered)break;
        const task=/^\[([ xX])\]\s+(.*)/.exec(item[2]);
        items.push(<li key={i}>{task?<>{task[1]===' '?'☐ ':'☑ '}{inline(task[2])}</>:inline(item[2])}</li>);
      }
      i--;
      blocks.push(ordered?<ol key={start} start={parseInt(first[1],10)}>{items}</ol>:<ul key={start}>{items}</ul>);
    }else if(heading)blocks.push(<strong key={i} role="heading" aria-level={heading[1].length}>{inline(heading[2])}</strong>);
    else if(/^> /.test(line))blocks.push(<blockquote key={i}>{inline(line.slice(2))}</blockquote>);
    else blocks.push(<div key={i}>{line?inline(line):<br/>}</div>);
  }
  return <>{blocks}</>;
}
