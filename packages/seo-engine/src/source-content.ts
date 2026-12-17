import * as cheerio from 'cheerio';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Draft } from './content.js';
import { escape } from '../../../src/security.mjs';

type Range={start:number;end:number};
type Section={id:string;heading:string;body:string;headingRange?:Range;bodyRange?:Range};
export type SourceModel={hash:string;sections:Section[];titleRange?:Range;descriptionRange?:Range;descriptionQuote?:string};
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
// Only plain text nodes can be changed. Inline markup, forms and navigation stay untouched.
export function sourceModel(html:string):SourceModel {
 const $=cheerio.load(html,{sourceCodeLocationInfo:true});
 const inner=(el:any):Range|undefined=>{const loc=el.sourceCodeLocation;if(!loc?.startTag||!loc?.endTag||el.children.some((n:any)=>n.type!=='text'))return;return {start:loc.startTag.endOffset,end:loc.endTag.startOffset};};
 const sections:Section[]=[];
 $('body h1,body h2,body h3,body p').each((_,el)=>{
  if(sections.length>=6||$(el).closest('form,nav,header,footer,aside,template,svg,math,[contenteditable]').length)return;
  const range=inner(el),value=$(el).text().trim();if(!range||!value||value.length>2000)return;
  const heading=el.tagName!=='p';if(heading&&value.length>180)return;
  const previous=sections.at(-1);
  if(!heading&&previous?.headingRange&&!previous.bodyRange){previous.body=value;previous.bodyRange=range;return;}
  sections.push({id:`section-${hash(`${range.start}:${html.slice(range.start,range.end)}`).slice(0,16)}`,heading:heading?value:'Paragraph',body:heading?'':value,...(heading?{headingRange:range}:{bodyRange:range})});
 });
 const title=$('head title').first()[0],description=$('head meta[name="description" i]').first()[0] as any;
 const attr=description?.sourceCodeLocation?.attrs?.content;
 let descriptionRange:Range|undefined,descriptionQuote:string|undefined;
 if(attr){const raw=html.slice(attr.startOffset,attr.endOffset),match=/^content\s*=\s*(["'])([\s\S]*)\1$/i.exec(raw);if(match?.[1]){descriptionRange={start:attr.startOffset+raw.indexOf(match[1])+1,end:attr.endOffset-1};descriptionQuote=match[1];}}
 return {hash:hash(html),sections,...(title&&inner(title)?{titleRange:inner(title)}:{}),...(descriptionRange?{descriptionRange,descriptionQuote}:{})};
}
export const contentSelection=z.object({version:z.number().int().min(0),reviewed:z.literal(true),title:z.enum(['apply','skip']),description:z.enum(['apply','skip']),sections:z.array(z.object({id:z.string().max(80),state:z.enum(['apply','skip'])}).strict()).max(6)}).strict();
export type ContentSelection=z.infer<typeof contentSelection>;
export function patchSource(html:string,model:SourceModel,draft:Draft,selection:ContentSelection){
 if(hash(html)!==model.hash)throw Error('Source changed; create a new draft before reviewing');
 const ids=selection.sections.map(s=>s.id);
 if(new Set(ids).size!==ids.length||ids.length!==model.sections.length||model.sections.some(s=>!ids.includes(s.id)))throw Error('Choose apply or skip for every source section');
 const edits:{start:number;end:number;value:string}[]=[];
 const add=(range:Range|undefined,value:string)=>{if(!range)throw Error('This field cannot be safely patched; choose skip');edits.push({...range,value:escape(value)});};
 if(selection.title==='apply')add(model.titleRange,draft.title);
 if(selection.description==='apply')add(model.descriptionRange,draft.description);
 for(const decision of selection.sections){if(decision.state==='skip')continue;const original=model.sections.find(s=>s.id===decision.id)!,suggestion=draft.sections.find(s=>s.id===decision.id);if(!suggestion)throw Error('No matched suggestion for this section; choose skip');if(original.headingRange)add(original.headingRange,suggestion.heading);if(original.bodyRange)add(original.bodyRange,suggestion.body);}
 edits.sort((a,b)=>b.start-a.start);let result=html,last=html.length;
 for(const edit of edits){if(edit.end>last||edit.start<0||edit.end<edit.start)throw Error('Overlapping source edits');result=result.slice(0,edit.start)+edit.value+result.slice(edit.end);last=edit.start;}
 return result;
}
// Preview and export never execute source code or contact resource hosts. The downloaded
// snapshot retains passive layout; scripts, forms, active embeds and external resources are disabled.
export function inertHTML(html:string){
 const $=cheerio.load(html);
 $('script,iframe,frame,frameset,object,embed,applet,base,portal,svg,math,link,meta[http-equiv],meta[name="referrer"],noscript').remove();
 $('form').each((_,el)=>{el.tagName='div';});
 $('input,button,select,textarea').attr('disabled','');
 $('*').each((_,el)=>{for(const key of Object.keys('attribs' in el?el.attribs:{})){if(/^on/i.test(key)||['src','srcset','href','action','formaction','poster','data','background','ping','autofocus','contenteditable','download','xlink:href'].includes(key.toLowerCase()))$(el).removeAttr(key);}});
 $('head').prepend('<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; img-src &apos;none&apos;; font-src &apos;none&apos;; form-action &apos;none&apos;; base-uri &apos;none&apos;"><meta name="referrer" content="no-referrer">');
 return $.html();
}
