import {it,expect} from 'vitest';
import {resolveFormat} from '../../src/engines/content';
it.each([
  ['~~~','text'],['# 结论','markdown'],['https://example.org/a.PNG?q=2','imageLink'],
  ['https://example.org','link'],['javascript:alert(1)','text'],['https://example.org two','text'],
  ['\x60\x60\x60js\n# title\n\x60\x60\x60','code']
])('recognizes %s without overriding explicit plain text',(body,kind)=>{
  expect(resolveFormat(body)).toBe(kind);
  expect(resolveFormat(body,'text')).toBe('text');
});
