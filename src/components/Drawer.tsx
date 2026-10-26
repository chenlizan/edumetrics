import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './ui';
export default function Drawer({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}) {
  const ref=useRef<HTMLElement>(null),close=useRef(onClose),id=useId();
  close.current=onClose;
  useEffect(()=>{
    const opener=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';ref.current?.focus();
    const key=(e:KeyboardEvent)=>{
      if(document.querySelector('.modal-backdrop'))return;
      if(e.key==='Escape'){e.preventDefault();close.current();}
      if(e.key==='Tab'){
        const els=[...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')||[])].filter(el=>el.getClientRects().length);
        if(!els.length){e.preventDefault();return;}
        const first=els[0],last=els.at(-1)!;
        if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===ref.current)){e.preventDefault();first.focus();}
      }
    };
    document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('keydown',key);document.body.style.overflow=overflow;if(opener?.isConnected)opener.focus();};
  },[]);
  return createPortal(<div className="drawer-backdrop" onMouseDown={e=>e.target===e.currentTarget&&close.current()}><section className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} tabIndex={-1}><header className="drawer-heading"><h2 id={id}>{title}</h2><button className="icon-button" aria-label="关闭详情" onClick={()=>close.current()}><Icon name="X" size={22}/></button></header><div className="drawer-body">{children}</div></section></div>,document.body);
}
