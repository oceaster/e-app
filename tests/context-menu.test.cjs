'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {contextMenuTemplate,attachContextMenu}=require('../desktop/context-menu.cjs');

/** A stand-in for the webContents and Menu Electron would hand over. */
function bench(){
 const handlers={};
 const contents={on:(name,handler)=>{handlers[name]=handler;}};
 const shown=[];
 const Menu={buildFromTemplate:template=>({popup:options=>{shown.push({template,options});}})};
 return {contents,Menu,shown,right:(params)=>{handlers['context-menu']({preventDefault(){}},params);}};
}

test('an editable field gets the text menu Chromium itself would show',()=>{
 const items=contextMenuTemplate({isEditable:true,editFlags:{canUndo:true,canRedo:false,canCut:false,canCopy:true,canPaste:true,canSelectAll:true}});
 assert.deepEqual(items.map(item=>item.type==='separator'?'--':item.label),
  ['Undo','Redo','--','Cut','Copy','Paste','--','Select all']);
 // Each item carries Chromium's own answer, so a disabled action says so instead of doing nothing.
 assert.deepEqual(items.filter(item=>item.role).map(item=>[item.role,item.enabled]),
  [['undo',true],['redo',false],['cut',false],['copy',true],['paste',true],['selectAll',true]]);
});

test('a selection that is not in a field offers Copy alone, and nothing else offers nothing',()=>{
 assert.deepEqual(contextMenuTemplate({isEditable:false,selectionText:'the agent said…',editFlags:{}}).map(item=>item.label),['Copy']);
 // No selection, not editable: the chat transcript, File Storage's rows and the harness's own
 // panels each keep whatever menu they draw themselves instead of a second native one.
 assert.deepEqual(contextMenuTemplate({isEditable:false,selectionText:'',editFlags:{}}),[]);
 assert.deepEqual(contextMenuTemplate({isEditable:false,selectionText:'   \n ',editFlags:{}}),[]);
 assert.deepEqual(contextMenuTemplate({}),[]);
});

test('a right-click shows the menu on a field or a selection, and stays silent elsewhere',()=>{
 const b=bench();
 attachContextMenu(b.contents,b.Menu&&{Menu:b.Menu});
 b.right({isEditable:true,editFlags:{canPaste:true}});
 assert.equal(b.shown.length,1);
 assert.ok(b.shown[0].template.some(item=>item.role==='paste'));
 b.right({isEditable:false,selectionText:''});
 b.right({isEditable:false,selectionText:'a line of the log'});
 assert.equal(b.shown.length,2);
 assert.deepEqual(b.shown[1].template.map(item=>item.role),['copy']);
});

test('the menu pops over its own window, and over none when there is none to name',()=>{
 const b=bench(),window={id:'win'};
 attachContextMenu(b.contents,{Menu:b.Menu,window});
 b.right({isEditable:true,editFlags:{}});
 assert.equal(b.shown[0].options.window,window);
 const view=bench();
 attachContextMenu(view.contents,{Menu:view.Menu});
 view.right({isEditable:true,editFlags:{}});
 assert.deepEqual(view.shown[0].options,{});
});

test('no web contents or no Menu is a no-op, not a crash',()=>{
 assert.doesNotThrow(()=>attachContextMenu(undefined,{Menu:{buildFromTemplate(){}}}));
 assert.doesNotThrow(()=>attachContextMenu({on(){}},{}));
});
