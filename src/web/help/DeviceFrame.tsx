import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ThemeId } from '../../shared/types';
import { Backdrop } from '../components';

/**
 * Shows real game screens at the size of another device, scaled to the space available.
 * They render into an empty frame of our own, so viewport units, media queries and fixed
 * positions follow the pretend screen instead of the browser window.
 */
export function DeviceFrame({ width, height, title, className, theme, children }: { width: number; height: number; title: string; className: string; theme: ThemeId; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [root, setRoot] = useState<HTMLElement>();
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setScale(el.clientWidth / width);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);

  useEffect(() => {
    const doc = frame.current!.contentDocument!;
    // An empty frame is in quirks mode until it gets a doctype.
    doc.open();
    doc.write('<!doctype html><html><head></head><body><div id="root"></div></body></html>');
    doc.close();
    let gone = false;
    const styles = [...document.querySelectorAll<HTMLElement>('style, link[rel="stylesheet"]')].map((el) => {
      const copy = doc.importNode(el, true);
      const ready =
        copy instanceof frame.current!.contentWindow!.window.HTMLLinkElement
          ? new Promise<void>((done) => {
              copy.onload = copy.onerror = () => done();
            })
          : undefined;
      doc.head.append(copy);
      return ready;
    });
    void Promise.all(styles).then(() => {
      if (!gone) setRoot(doc.getElementById('root')!);
    });
    return () => {
      gone = true;
      setRoot(undefined);
    };
  }, []);

  useLayoutEffect(() => {
    if (root) root.ownerDocument.body.className = `theme-${theme}`;
  }, [root, theme]);

  return (
    <div className={`device ${className}`}>
      <div ref={box} className="device-screen" style={{ aspectRatio: `${width} / ${height}` }}>
        <iframe ref={frame} title={title} style={{ width, height, transform: `scale(${scale})` }} />
      </div>
      {root &&
        createPortal(
          <>
            <Backdrop />
            {children}
          </>,
          root,
        )}
    </div>
  );
}
