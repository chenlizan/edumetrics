import {useEffect} from 'react';

export function useDraftGuard(dirty: boolean, locked = false) {
  useEffect(() => {
    if (!dirty) return;
    let approvedLink = false;
    const unload = (e: BeforeUnloadEvent) => {e.preventDefault();e.returnValue='';};
    const click = (e: MouseEvent) => {
      const link = (e.target as Element)?.closest<HTMLAnchorElement>('a[href]');
      if (!link || e.ctrlKey || e.metaKey || e.shiftKey || link.target === '_blank') return;
      const target = new URL(link.href);
      if (target.origin !== location.origin || target.pathname !== location.pathname || target.search !== location.search || target.hash === location.hash) return;
      if (locked) {e.preventDefault();e.stopPropagation();return;}
      if (window.confirm('尚有未保存内容，确定离开吗？')) approvedLink = true;
      else {e.preventDefault();e.stopPropagation();}
    };
    const navigate = (e: Event) => {
      // The router asks before updating React state, keeping a cancelled editor mounted.
      if (approvedLink) {approvedLink = false;return;}
      if ((e as CustomEvent<{hash:string}>).detail.hash === '#login') return;
      if (locked || !window.confirm('尚有未保存内容，确定离开吗？')) e.preventDefault();
    };
    window.addEventListener('beforeunload',unload);
    window.addEventListener('edumetrics:before-route',navigate);
    document.addEventListener('click',click,true);
    return () => {window.removeEventListener('beforeunload',unload);window.removeEventListener('edumetrics:before-route',navigate);document.removeEventListener('click',click,true);};
  },[dirty,locked]);
}

