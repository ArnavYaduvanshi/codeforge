"use client";

import { memo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Check, Copy, FileInput } from "lucide-react";

interface MarkdownMessageProps {
  content: string;
  onInsertCode?: (code: string) => void;
}

function CodeBlock({ language, code, onInsert }: { language: string; code: string; onInsert?: (c: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-2 overflow-hidden rounded-md border">
      <div className="flex items-center justify-between bg-zinc-800 px-3 py-1 text-[11px] text-zinc-300">
        <span>{language || "code"}</span>
        <div className="flex gap-2">
          {onInsert && (
            <button type="button" className="flex items-center gap-1 hover:text-white" onClick={() => onInsert(code)}>
              <FileInput className="h-3 w-3" /> Insert
            </button>
          )}
          <button
            type="button"
            className="flex items-center gap-1 hover:text-white"
            onClick={() => {
              navigator.clipboard.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <SyntaxHighlighter
        language={language || "text"}
        style={oneDark}
        customStyle={{ margin: 0, fontSize: 12, borderRadius: 0 }}
        wrapLongLines
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

/** Renders an AI reply: GitHub-flavoured markdown with highlighted, copyable code blocks. */
export const MarkdownMessage = memo(function MarkdownMessage({ content, onInsertCode }: MarkdownMessageProps) {
  return (
    <div className="max-w-none break-words text-sm leading-relaxed [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h1]:my-2 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:my-2 [&_h2]:font-semibold [&_h3]:my-1.5 [&_h3]:font-medium [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_table]:my-2 [&_td]:border [&_td]:px-2 [&_th]:border [&_th]:px-2 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const text = String(children).replace(/\n$/, "");
            const isBlock = !!match || text.includes("\n");
            if (!isBlock) {
              return (
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]" {...props}>
                  {children}
                </code>
              );
            }
            return <CodeBlock language={match?.[1] ?? ""} code={text} onInsert={onInsertCode} />;
          },
          pre({ children }) {
            return <>{children}</>;
          },
          a({ children, href }) {
            return (
              <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
