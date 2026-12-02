import test from 'node:test';import assert from 'node:assert/strict';
import {nonA4Summary} from '../src/non-a4.js';
const p=(number,width,height,extra={})=>({number,width,height,...extra});
test('A4 portrait, landscape, and normal rounding stay out of the non-A4 list',()=>{assert.deepEqual(nonA4Summary([p(1,210,297),p(2,297,210),p(3,209.9,297.1)]),{count:0,numbers:'',groups:[]});});
test('non-A4 lists include blank and unselected pages and group rotated standard sizes together',()=>{const q=nonA4Summary([p(1,210,297),p(2,210,330),p(3,420,297,{blank:true,selected:false}),p(4,330,210),p(5,200,300),p(6,200,310)]);assert.equal(q.count,5);assert.equal(q.numbers,'2-6');assert.deepEqual(q.groups.map(g=>[g.label,g.count,g.numbers]),[['F4',2,'2, 4'],['A3',1,'3'],['Kustom · 200.0 × 300.0 mm',1,'5'],['Kustom · 200.0 × 310.0 mm',1,'6']]);});
test('empty and thousand-page lists retain all source page numbers',()=>{assert.deepEqual(nonA4Summary([]),{count:0,numbers:'',groups:[]});assert.equal(nonA4Summary(Array.from({length:1000},(_,i)=>p(i+1,297,420))).numbers,'1-1000');});
