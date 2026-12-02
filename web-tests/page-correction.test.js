import test from 'node:test';import assert from 'node:assert/strict';
import {correctPage} from '../src/page-correction.js';
import {analyzeDocuments} from '../src/inspection.js';import {pageNumberList} from '../src/page-numbers.js';
const settings={threshold:.2,bwPrice:500,colorPrice:1000};
const page=()=>({number:1,paper:'A4',width:210,height:297,coverage:.1,color:true,blank:false,selected:true,colorOverride:false});
test('preview color correction updates estimate and copied list while keeping source and selection',()=>{const p=page();correctPage(p,{color:false});assert.equal(p.colorOverride,true);assert.equal(p.coverage,.1);assert.equal(p.selected,true);assert.equal(pageNumberList([p],'bw'),'1');assert.equal(analyzeDocuments([{id:'a',name:'a.pdf',pages:[p]}],settings).total,500);});
test('preview blank correction excludes billing and can be corrected back to content',()=>{const p=page();correctPage(p,{blank:true});assert.equal(p.blankOverride,true);assert.equal(p.color,true);assert.equal(analyzeDocuments([{id:'a',name:'a.pdf',pages:[p]}],settings).total,0);correctPage(p,{blank:false});assert.equal(analyzeDocuments([{id:'a',name:'a.pdf',pages:[p]}],settings).total,1000);});
test('invalid corrections never partially change a page',()=>{const p=page(),before={...p};assert.throws(()=>correctPage(p,{color:false,blank:'yes'}),TypeError);assert.deepEqual(p,before);});
