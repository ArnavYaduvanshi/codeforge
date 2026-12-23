"use client";

import { useEffect, useRef } from "react";
import { useTheme } from "next-themes";
import "@xterm/xterm/css/xterm.css";

import { resizeShell, sendToShell, setTerminalSink } from "../libs/service";

const darkTheme = {
  background: "#09090b",
  foreground: "#e4e4e7",
  cursor: "#e4e4e7",
  selectionBackground: "#3f3f46",
};
const lightTheme = {
  background: "#ffffff",
  foreground: "#18181b",
  cursor: "#18181b",
  selectionBackground: "#d4d4d8",
};

/**
 * xterm.js view of the container. Process output arrives through the
 * service's terminal sink; keystrokes go to the interactive jsh shell.
 */
export default function TerminalView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const termRef = useRef<import("@xterm/xterm").Terminal | null>(null);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-web-links"),
      ]);
      if (disposed || !containerRef.current) return;

      const term = new Terminal({
        convertEol: true,
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        scrollback: 5000,
        theme: document.documentElement.classList.contains("dark") ? darkTheme : lightTheme,
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.open(containerRef.current);
      termRef.current = term;

      const doFit = () => {
        try {
          fit.fit();
          resizeShell(term.cols, term.rows);
        } catch {
          /* container hidden */
        }
      };
      doFit();

      setTerminalSink((data) => term.write(data));
      const input = term.onData((data) => sendToShell(data));
      const observer = new ResizeObserver(doFit);
      observer.observe(containerRef.current);

      cleanup = () => {
        observer.disconnect();
        input.dispose();
        setTerminalSink(null);
        term.dispose();
        termRef.current = null;
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = resolvedTheme === "dark" ? darkTheme : lightTheme;
    }
  }, [resolvedTheme]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden px-2 pt-1" />;
}
