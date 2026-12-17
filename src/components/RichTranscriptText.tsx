import { Fragment, useMemo, type ReactNode } from "react";
import { CodeBlock, isUnifiedDiff } from "./CodeBlock";

export type MarkdownBlock =
  | { type: "code"; lang?: string; content: string }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "unordered_list"; items: string[] }
  | { type: "ordered_list"; items: string[] }
  | { type: "blockquote"; lines: string[] }
  | { type: "paragraph"; text: string };

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^`~]*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/;
const UNORDERED_ITEM_RE = /^ {0,3}[-*+]\s+(.+)$/;
const ORDERED_ITEM_RE = /^ {0,3}\d+[.)]\s+(.+)$/;
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/;

export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  if (!text.trim()) return [];

  if (isUnifiedDiff(text) && !text.includes("```") && !text.includes("~~~")) {
    return [{ type: "code", lang: "diff", content: text }];
  }

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block (``` or ~~~); CommonMark allows 0-3 leading spaces on opening and closing fences
    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1]!;
      const fenceChar = fenceMarker[0]!;
      const fenceLen = fenceMarker.length;
      const lang = fenceMatch[2]?.trim().split(/\s+/)[0] || undefined;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const closeLine = lines[i]!;
        const closeMatch = FENCE_CLOSE_RE.exec(closeLine);
        if (
          closeMatch &&
          closeMatch[1]![0] === fenceChar &&
          closeMatch[1]!.length >= fenceLen
        ) {
          i += 1;
          break;
        }
        codeLines.push(closeLine);
        i += 1;
      }
      blocks.push({ type: "code", lang, content: codeLines.join("\n") });
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, headingMatch[1]!.length)) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: "heading", level, text: headingMatch[2]!.trim() });
      i += 1;
      continue;
    }

    if (UNORDERED_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = UNORDERED_ITEM_RE.exec(lines[i]!);
        if (!m) break;
        items.push(m[1]!.trim());
        i += 1;
      }
      blocks.push({ type: "unordered_list", items });
      continue;
    }

    if (ORDERED_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = ORDERED_ITEM_RE.exec(lines[i]!);
        if (!m) break;
        items.push(m[1]!.trim());
        i += 1;
      }
      blocks.push({ type: "ordered_list", items });
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const m = BLOCKQUOTE_RE.exec(lines[i]!);
        if (!m) break;
        quoteLines.push(m[1]!);
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i]!;
      if (
        !cur.trim() ||
        FENCE_OPEN_RE.test(cur) ||
        HEADING_RE.test(cur) ||
        UNORDERED_ITEM_RE.test(cur) ||
        ORDERED_ITEM_RE.test(cur) ||
        BLOCKQUOTE_RE.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", text: paraLines.join("\n") });
    }
  }

  return blocks;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<Fragment key={key++}>{text.slice(lastIndex, match.index)}</Fragment>);
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="font-mono-code rounded bg-[var(--surface-muted)] px-1 py-0.5 text-[11px] text-[var(--text)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-[var(--text)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }

  return parts;
}

function renderHeading(level: 1 | 2 | 3 | 4 | 5 | 6, text: string, key: number) {
  const headingClass =
    level === 1
      ? "text-sm font-bold text-[var(--text)]"
      : level === 2
        ? "text-[13px] font-semibold text-[var(--text)]"
        : "text-xs font-semibold text-[var(--text)]";
  const children = renderInlineMarkdown(text);
  switch (level) {
    case 1:
      return <h1 key={key} className={headingClass}>{children}</h1>;
    case 2:
      return <h2 key={key} className={headingClass}>{children}</h2>;
    case 3:
      return <h3 key={key} className={headingClass}>{children}</h3>;
    case 4:
      return <h4 key={key} className={headingClass}>{children}</h4>;
    case 5:
      return <h5 key={key} className={headingClass}>{children}</h5>;
    default:
      return <h6 key={key} className={headingClass}>{children}</h6>;
  }
}

export function RichTranscriptText({ content }: { content: string }) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  if (blocks.length === 0) return null;

  return (
    <div className="space-y-2">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case "code":
            return <CodeBlock key={idx} code={block.content} lang={block.lang} />;
          case "heading":
            return renderHeading(block.level, block.text, idx);
          case "unordered_list":
            return (
              <ul
                key={idx}
                className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text)]"
              >
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
                ))}
              </ul>
            );
          case "ordered_list":
            return (
              <ol
                key={idx}
                className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-[var(--text)]"
              >
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx}>{renderInlineMarkdown(item)}</li>
                ))}
              </ol>
            );
          case "blockquote":
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-[var(--border-strong)] pl-2.5 text-xs italic leading-relaxed text-[var(--text-muted)]"
              >
                {renderInlineMarkdown(block.lines.join("\n"))}
              </blockquote>
            );
          case "paragraph":
            return (
              <p
                key={idx}
                className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text)]"
              >
                {renderInlineMarkdown(block.text)}
              </p>
            );
        }
      })}
    </div>
  );
}
