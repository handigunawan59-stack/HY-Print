import test from 'node:test';import assert from 'node:assert/strict';
import {validatePageCount,pageWindow} from '../src/inspection-limits.js';
test('accepts one PDF with 1000 pages and multiple PDFs totaling 1000',()=>{assert.doesNotThrow(()=>validatePageCount(0,1000));assert.doesNotThrow(()=>validatePageCount(600,400));});
test('rejects 1001 pages including accumulated documents',()=>{assert.throws(()=>validatePageCount(0,1001),/1[.,]000/);assert.throws(()=>validatePageCount(600,401),/1[.,]000/);});
test('thousand-page preview is divided into complete nonoverlapping windows',()=>{const pages=Array.from({length:1000},(_,i)=>i+1);const windows=Array.from({length:25},(_,i)=>pageWindow(pages,i));assert.equal(windows[0].total,25);assert.deepEqual(windows[24].pages,[961,962,963,964,965,966,967,968,969,970,971,972,973,974,975,976,977,978,979,980,981,982,983,984,985,986,987,988,989,990,991,992,993,994,995,996,997,998,999,1000]);assert.deepEqual(windows.flatMap(w=>w.pages),pages);});
