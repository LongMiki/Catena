export function standaloneUrl(body:string){
  const value=body.trim();
  if(!/^https?:\/\//i.test(value)||/\s/.test(value))return '';
  try {new URL(value);return value;}catch{return '';}
}
export const fence=/^\x60{3}([^\r\n]*)\r?\n([\s\S]*?)\r?\n\x60{3}$/;
export const rules={
  code:{label:'代码',matches:(s:string)=>fence.test(s)&&!/^\x60{3}/m.test(s.split('\n').slice(1,-1).join('\n'))},
  imageLink:{label:'图片链接',matches:(s:string)=>!!standaloneUrl(s)&&/\.(png|jpe?g|gif|webp|avif)$/i.test(new URL(s).pathname)},
  link:{label:'书签',matches:(s:string)=>!!standaloneUrl(s)},
  markdown:{label:'Markdown',matches:(s:string)=>/^(?:#{1,6}|>)\s+\S/m.test(s)||/^(?:[-*+]|\d+\.) .+\r?\n(?:[-*+]|\d+\.) /m.test(s)||/^(?:\x60{3}|[-*+] \[[ xX]\] )|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\//im.test(s)},
  text:{label:'纯文本',matches:()=>true}
};
export type Format=keyof typeof rules;
export function resolveFormat(body:string,override?:Format):Format{
  if(override&&Object.hasOwn(rules,override))return override;
  return (Object.keys(rules) as Format[]).find(k=>rules[k].matches(body.trim()))??'text';
}
