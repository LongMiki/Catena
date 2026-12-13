import type {WorkspaceMode} from '../types/schema';

export function parseProjectRoute(hash:string){
  const match=/^#\/p\/([^/]+)\/(canvas|report|publish)$/.exec(hash);
  if(!match)return null;
  try{
    const id=decodeURIComponent(match[1]);
    if(!/^[a-zA-Z0-9_-]+$/.test(id))return null;
    return {id,mode:match[2]==='publish'?'preview':match[2] as WorkspaceMode};
  }catch{return null;}
}
export function projectPath(id:string,mode:WorkspaceMode){
  return '#/p/'+encodeURIComponent(id)+'/'+(mode==='preview'?'publish':mode);
}
