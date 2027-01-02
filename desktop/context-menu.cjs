'use strict';
// THE RIGHT-CLICK MENU, WHICH ELECTRON DOES NOT GIVE YOU.
//
// Hannah, 2027-01-02: "I can't right click in the chat box." Nothing in the page swallowed it -
// e-server's agent chat has no contextmenu handler, and its two panels that do (the trajectory
// timeline and the JSON tree) keep their own DOM menus. What was missing is the menu itself: an
// Electron window paints NO context menu unless the app builds one, and this app also removes the
// application menu (`Menu.setApplicationMenu(null)` in main.cjs), so a right-click did nothing
// anywhere in the window - the chat box is just where a person reaches for it first.
//
// WHAT THIS SHOWS, AND WHAT IT DELIBERATELY DOES NOT. Two cases, both a browser's own:
//
//   * an EDITABLE field (a chat box, a server address, a card number): undo, redo, cut, copy,
//     paste, select all, each enabled by Chromium's own `editFlags` so a disabled item explains
//     itself rather than doing nothing;
//   * a TEXT SELECTION anywhere else (a message, a log line): copy.
//
// A right-click over anything else answers NOTHING — the same as before, on purpose. Pages that
// draw their own menus on a row or a node (File Storage's file list, the two harness panels) are
// neither editable nor a selection there, so they keep their own menu instead of getting a second
// native one stacked on top of it.
//
// The labels are English because the app's own copy is English throughout.

/** One item of the menu, enabled by Chromium's own flag for that action. */
const item=(role,label,enabled)=>({role,label,enabled:enabled!==false});

/**
 * The menu template for one right-click, from Electron's own `context-menu` params.
 * @param params - Electron's ContextMenuParams for the click (only the fields read here matter).
 * @returns a Menu template; an empty array means "show nothing".
 */
function contextMenuTemplate(params={}){
 const flags=params.editFlags||{};
 if(params.isEditable===true){
  return [item('undo','Undo',flags.canUndo),item('redo','Redo',flags.canRedo),{type:'separator'},
   item('cut','Cut',flags.canCut),item('copy','Copy',flags.canCopy),item('paste','Paste',flags.canPaste),
   {type:'separator'},item('selectAll','Select all',flags.canSelectAll)];
 }
 // `selectionText` arrives with the click, so this reads the selection the person right-clicked
 // on rather than whatever happened to be selected somewhere else.
 if(typeof params.selectionText==='string'&&params.selectionText.trim()!=='')return [item('copy','Copy',flags.canCopy)];
 return [];
}

/**
 * Give one web contents the app's right-click menu.
 *
 * Attached once per window rather than per navigation: the event belongs to the web contents,
 * which outlives every document it loads.
 * @param contents - the window's (or view's) webContents.
 * @param options - the Electron Menu, and the window to pop over when there is one.
 */
function attachContextMenu(contents,{Menu,window}={}){
 if(!contents||!Menu)return;
 contents.on('context-menu',(_event,params)=>{
  const template=contextMenuTemplate(params);
  if(template.length===0)return;
  Menu.buildFromTemplate(template).popup(window?{window}:{});
 });
}

module.exports={contextMenuTemplate,attachContextMenu};
