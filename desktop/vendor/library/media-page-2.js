(function(){
  "use strict";
  // RESIZABLE DRAWERS, as in the agent harness and Messages (Owen, 2026-12-23): drag a drawer's
  // edge to size it, double-click it for the default, or use the arrow keys on it. The width is
  // this app's own and kept across visits. Returns {place(now)}, which re-seats the handles.
  function resizable(root,left,right,preference,wide){
    const bounds={left:[176,420],right:[240,520]};
    const columns={left:left,right:right};
    const handles={};
    let queued=0;
    const apply=(side,width)=>{
      const name="--workspace-"+(side==="left"?"list":"right")+"-chosen";
      if(width)root.style.setProperty(name,width+"px");else root.style.removeProperty(name);
    };
    function seat(){
      queued=0;
      if(handles.left){
        const box=left.getBoundingClientRect();
        handles.left.hidden=root.hasAttribute("data-list-collapsed")||!box.width;
        handles.left.style.left=box.right+"px";
      }
      if(handles.right){
        const box=right.getBoundingClientRect();
        handles.right.hidden=right.hidden||!wide.matches||!box.width;
        handles.right.style.left=box.left+"px";
      }
    }
    const place=now=>{if(now)seat();else if(!queued)queued=requestAnimationFrame(seat);};
    function handle(side){
      const column=columns[side];
      const bar=document.createElement("div");
      bar.className="workspace-resize";bar.dataset.side=side;bar.tabIndex=0;
      bar.setAttribute("role","separator");bar.setAttribute("aria-orientation","vertical");
      bar.setAttribute("aria-label",side==="left"?"Resize the navigation":"Resize the details");
      bar.title="Drag to resize. Double-click to reset.";
      const set=width=>{
        width=Math.round(Math.min(bounds[side][1],Math.max(bounds[side][0],width)));
        apply(side,width);bar.setAttribute("aria-valuenow",String(width));
        try{localStorage.setItem(preference+side+"-width",String(width));}catch{}
        place();
      };
      let start=0,origin=0,frame=0;
      bar.addEventListener("pointerdown",e=>{
        if(e.button!==0)return;
        e.preventDefault();bar.setPointerCapture(e.pointerId);
        start=e.clientX;origin=column.getBoundingClientRect().width;
        root.setAttribute("data-workspace-dragging","");
      });
      bar.addEventListener("pointermove",e=>{
        if(!bar.hasPointerCapture(e.pointerId))return;
        const x=e.clientX;cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>set(origin+(side==="left"?x-start:start-x)));
      });
      const end=e=>{
        if(!bar.hasPointerCapture(e.pointerId))return;
        bar.releasePointerCapture(e.pointerId);root.removeAttribute("data-workspace-dragging");
      };
      bar.addEventListener("pointerup",end);bar.addEventListener("pointercancel",end);
      bar.addEventListener("dblclick",()=>{
        apply(side,0);try{localStorage.removeItem(preference+side+"-width");}catch{}
        place();
      });
      bar.addEventListener("keydown",e=>{
        const grow=side==="left"?"ArrowRight":"ArrowLeft",shrink=side==="left"?"ArrowLeft":"ArrowRight";
        if(e.key!==grow&&e.key!==shrink)return;
        e.preventDefault();
        set(column.getBoundingClientRect().width+(e.key===grow?16:-16));
      });
      root.append(bar);handles[side]=bar;
      let saved=0;
      try{saved=Number(localStorage.getItem(preference+side+"-width"))||0;}catch{}
      apply(side,saved);
    }
    if(left)handle("left");
    if(right)handle("right");
    const watch=new ResizeObserver(()=>place());
    watch.observe(root);if(left)watch.observe(left);if(right)watch.observe(right);
    root.addEventListener("transitionend",()=>place());
    addEventListener("resize",()=>place());
    document.addEventListener("easter:workspace-view",()=>place());
    return {place:place};
  }
  document.addEventListener("DOMContentLoaded",function(){
    const root=document.querySelector("[data-workspace-nav]");
    if(!root)return;
    // File Storage lays out its own sidebar; it opts in to the same resizing by marking it.
    if(root.dataset.workspaceNav==="storage"){
      const side=name=>root.querySelector('[data-workspace-resizable="'+name+'"]');
      if(side("left")||side("right"))
        resizable(root,side("left"),side("right"),"easter.storage.",matchMedia("(min-width:961px)")).place(true);
    }
    const list=root.querySelector("[data-workspace-list]");
    if(!list)return;
    const params=new URLSearchParams(location.search);
    const nav=params.get("nav"),token=params.get("tok"),route=params.get("route");
    const sibling=root.dataset.workspaceNav==="storage";
    const origin=params.get("parent")||location.origin;
    const framed=parent!==window&&params.get("shell")==="1"&&nav&&token;
    const store=framed&&"easter.workspace."+route;
    const phone=matchMedia("(max-width:599px)");
    let enabled=Boolean(framed&&phone.matches);
    let detail=false,controlsOpen=false,selected="",listOffset=0;
    if(store)try{detail=sessionStorage.getItem(store)===token+".detail";}catch{}
    const controls=root.querySelector("[data-workspace-controls]");
    const toggle=root.querySelector("[data-workspace-controls-toggle][aria-controls]");
    const drawers=root.hasAttribute("data-workspace-drawers");
    const listToggle=root.querySelector("[data-workspace-list-toggle]");
    const wide=matchMedia("(min-width:961px)");
    const preference="easter."+root.dataset.workspaceNav+".";
    const recall=key=>{try{return localStorage.getItem(preference+key)==="1";}catch{return false;}};
    const remember=(key,value)=>{try{localStorage.setItem(preference+key,value?"1":"");}catch{}};
    function setList(collapsed){
      if(!listToggle)return;
      root.toggleAttribute("data-list-collapsed",collapsed);
      const label=(collapsed?"Expand ":"Collapse ")+(listToggle.dataset.workspaceListLabel||"navigation");
      listToggle.setAttribute("aria-expanded",String(!collapsed));
      listToggle.setAttribute("aria-label",label);
      listToggle.title=label;
    }
    if(drawers&&listToggle){
      setList(recall("list-collapsed"));
      listToggle.addEventListener("click",()=>{
        const collapsed=!root.hasAttribute("data-list-collapsed");
        setList(collapsed);
        remember("list-collapsed",collapsed);
        handles?.place();
      });
    }

    function title(){
      const active=list.querySelector('[aria-current="page"]')||list.querySelector('[aria-selected="true"]');
      return root.dataset.workspaceTitle||selected||active?.textContent.trim()||"";
    }
    function publish(){
      if(parent===window||(!framed&&!sibling))return;
      parent.postMessage({
        type:sibling?"storage:mobile-state":"shell:mobile-state",
        navigationId:nav,token:token,
        view:detail?"detail":"list",title:title(),railOpen:controlsOpen,
        railAvailable:Boolean(controls)
      },sibling?location.origin:origin==="null"?"*":origin);
    }
    function paint(){
      const was=root.dataset.workspaceView;
      if(enabled)root.dataset.workspaceView=detail?"detail":"list";
      else delete root.dataset.workspaceView;
      if(controls){
        controls.hidden=!controlsOpen;
        toggle?.setAttribute("aria-expanded",String(controlsOpen));
      }
      if(was!==root.dataset.workspaceView){
        document.dispatchEvent(new Event("easter:workspace-view"));
        if(root.dataset.workspaceView==="list"){
          document.dispatchEvent(new Event("easter:workspace-list"));
        }
      }
      publish();
      handles?.place();
    }
    function changeView(open){
      if(!enabled)return;
      if(open&&!detail)listOffset=window.scrollY;
      detail=open;
      controlsOpen=false;
      if(store)try{
        if(open)sessionStorage.setItem(store,token+".detail");
        else sessionStorage.removeItem(store);
      }catch{}
      paint();
      window.scrollTo(0,open?0:listOffset);
    }
    list.addEventListener("click",function(event){
      if(!enabled||event.button!==0||event.metaKey||event.altKey||event.ctrlKey||event.shiftKey)return;
      const item=event.target.closest('a[href],[role="tab"],[data-workspace-item]');
      if(!item||item.disabled||item.getAttribute("aria-disabled")==="true")return;
      selected=item.textContent.trim();
      changeView(true);
    });
    const tablist=list.matches('[role="tablist"]')?list:list.querySelector('[role="tablist"]');
    if(tablist){
      tablist.setAttribute("aria-orientation","vertical");
      tablist.addEventListener("keydown",function(event){
        if(event.key!=="ArrowUp"&&event.key!=="ArrowDown")return;
        const tabs=Array.from(tablist.querySelectorAll('[role="tab"]')).filter(tab=>tab.getClientRects().length);
        const current=tabs.indexOf(event.target);
        if(current<0)return;
        event.preventDefault();
        const offset=event.key==="ArrowDown"?1:-1;
        tabs[(current+offset+tabs.length)%tabs.length].focus();
      });
    }
    root.addEventListener("click",function(event){
      if(event.target.closest("[data-workspace-controls-toggle]")){
        controlsOpen=!controlsOpen;
        if(drawers&&wide.matches)remember("details-collapsed",!controlsOpen);
        paint();
      }
    });
    document.addEventListener("easter:workspace-title",publish);
    document.addEventListener("easter:workspace-open-controls",function(){
      if(!controls)return;
      controlsOpen=true;
      if(drawers&&wide.matches)remember("details-collapsed",false);
      paint();
    });
    document.addEventListener("easter:workspace-close-controls",function(){
      controlsOpen=false;
      paint();
    });
    root.addEventListener("keydown",function(event){
      if(event.key!=="Escape"||!controlsOpen||!controls?.contains(event.target))return;
      controlsOpen=false;
      paint();
      toggle?.focus();
    });
    window.addEventListener("message",function(event){
      if(event.source!==parent||event.origin!==(sibling?location.origin:origin))return;
      const message=event.data;
      if(!message||typeof message.enabled!=="boolean")return;
      if(sibling){
        if(message.type!=="storage:mobile-command")return;
      }else if(!framed||message.type!=="shell:mobile-command"||
               message.navigationId!==nav||message.token!==token)return;
      if(enabled!==message.enabled)controlsOpen=Boolean(controls&&!message.enabled&&(!drawers||!recall("details-collapsed")));
      enabled=message.enabled;
      if(sibling&&message.control==="open"&&typeof message.storageFragment==="string"&&message.storageFragment.startsWith("#")){
        if(enabled)changeView(true);
        document.dispatchEvent(new CustomEvent("easter:storage-location",{detail:message.storageFragment}));
        return;
      }
      if(message.control==="back"&&sibling){
        const modal=document.activeElement?.closest("dialog[open]")||
          Array.from(document.querySelectorAll("dialog[open]")).at(-1);
        if(modal){
          if(modal.dispatchEvent(new Event("cancel",{cancelable:true})))modal.close();
          return;
        }
      }
      if(message.control==="start"||message.control==="back"){changeView(false);return;}
      else if(message.control==="rail"&&enabled&&detail&&controls)controlsOpen=!controlsOpen;
      else if(message.control==="close")controlsOpen=false;
      paint();
    });
    // RESIZABLE DRAWERS (resizable() above): the navigation's edge, and the details drawer's.
    const handles=resizable(root,list,drawers?controls:null,preference,wide);
    if(controls)controlsOpen=wide.matches&&(!drawers||!recall("details-collapsed"));
    if(drawers&&controls)wide.addEventListener("change",()=>{
      if(enabled)return;
      controlsOpen=wide.matches&&!recall("details-collapsed");
      paint();
    });
    paint();
    handles.place(true);
  },{once:true});
})();