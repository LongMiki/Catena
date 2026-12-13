import {useState} from 'react';
import {readServices,service,writeServices,type Service} from '../../engines/research';
import {runWorkspaceAction as run} from '../workspace/workspaceActions';

export function ServiceProfiles({url,model,apply}:{url:string;model:string;apply:(item:Service)=>void}){
  const [profiles,set]=useState(readServices);
  const [name,rename]=useState('');
  const [status,tell]=useState('');
  function save(remove=false){
    try{
      const remaining=profiles.filter(p=>p.name!==name.trim());
      if(!remove)remaining.push(service(name,url,model));
      set(writeServices(remaining));
      tell(remove?'配置已删除。':'配置已保存在此浏览器，未保存密钥。');
      if(remove)rename('');
    }catch(e){tell(e instanceof Error?e.message:'浏览器无法保存配置。');}
  }
  const exists=profiles.some(p=>p.name===name.trim());
  return <details className="service-profiles">
    <summary>管理本机配置 · {profiles.length}</summary>
    <p>仅保存名称、接口地址和模型。请勿将密钥写入这些字段。</p>
    {profiles.map(p=><button key={p.name} type="button" onClick={()=>run('ai.configure',{homeAction:()=>{apply(p);rename(p.name);tell('已切换，请核对地址并重新填写密钥。');}})}>{p.name}</button>)}
    <label>配置名称<input value={name} maxLength={48} onChange={e=>rename(e.target.value)}/></label>
    <button type="button" onClick={()=>run('ai.profileSave',{homeAction:()=>save()})}>{exists?'更新配置':'保存配置'}</button>
    {exists&&<button type="button" onClick={()=>run('ai.profileDelete',{homeAction:()=>save(true)})}>删除配置</button>}
    <p role="status">{status}</p>
  </details>;
}
