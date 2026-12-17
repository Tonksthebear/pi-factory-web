import { IconCheck, IconCopy } from "@tabler/icons-react";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { createHighlighterCoreSync, type HighlighterCore, type ThemedToken } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import langBash from "shiki/langs/bash.mjs";
import langCss from "shiki/langs/css.mjs";
import langDiff from "shiki/langs/diff.mjs";
import langHtml from "shiki/langs/html.mjs";
import langJavascript from "shiki/langs/javascript.mjs";
import langJson from "shiki/langs/json.mjs";
import langMarkdown from "shiki/langs/markdown.mjs";
import langPython from "shiki/langs/python.mjs";
import langSql from "shiki/langs/sql.mjs";
import langTsx from "shiki/langs/tsx.mjs";
import langTypescript from "shiki/langs/typescript.mjs";
import langYaml from "shiki/langs/yaml.mjs";
import themeDark from "shiki/themes/github-dark.mjs";
import themeLight from "shiki/themes/github-light.mjs";
import { useTheme, type Theme } from "../lib/theme";
import { cn } from "../lib/utils";

const LANG_ALIASES: Record<string, string> = {
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  jsx: "tsx",
  js: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  sh: "bash",
  shell: "bash",
  bash: "bash",
  zsh: "bash",
  diff: "diff",
  patch: "diff",
  css: "css",
  html: "html",
  xml: "html",
  md: "markdown",
  markdown: "markdown",
  py: "python",
  python: "python",
  sql: "sql",
  yml: "yaml",
  yaml: "yaml",
};

let cachedHighlighter: HighlighterCore | null = null;

function getHighlighter(): HighlighterCore {
  if (!cachedHighlighter) {
    cachedHighlighter = createHighlighterCoreSync({
      themes: [themeLight, themeDark],
      langs: [
        langTypescript,
        langTsx,
        langJavascript,
        langJson,
        langBash,
        langDiff,
        langCss,
        langHtml,
        langMarkdown,
        langPython,
        langSql,
        langYaml,
      ],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return cachedHighlighter;
}

export function normalizeCodeLang(lang?: string): string {
  if (!lang) return "text";
  const cleaned = lang.trim().toLowerCase();
  return LANG_ALIASES[cleaned] ?? "text";
}

export function isUnifiedDiff(code: string, lang?: string): boolean {
  const normalized = lang?.trim().toLowerCase();
  if (normalized === "diff" || normalized === "patch") return true;
  const lines = code.split("\n");
  const hasHunk = lines.some((line) => line.startsWith("@@ ") && line.includes(" @@"));
  const hasHeaders =
    lines.some((line) => line.startsWith("--- ")) && lines.some((line) => line.startsWith("+++ "));
  const hasGitHeader = lines.some((line) => line.startsWith("diff --git "));
  return hasGitHeader || (hasHunk && hasHeaders);
}

function shikiThemeFor(theme: Theme): "github-light" | "github-dark" {
  return theme === "dark" ? "github-dark" : "github-light";
}

export type DiffLineKind = "add" | "remove" | "hunk" | "meta" | "context";

const DIFF_LINE_CLASSES: Record<DiffLineKind, string> = {
  add: "bg-[var(--success-soft)]/75",
  remove: "bg-[var(--danger-soft)]/75",
  hunk: "bg-[var(--accent-soft)]/70 text-[var(--accent-text)]",
  meta: "bg-[var(--surface-muted)]/70 font-semibold",
  context: "",
};

/**
 * Classifies each line of a unified diff in a single pass, distinguishing
 * file header metadata (`diff --git`, `index`, `--- `, `+++ `) from hunk body
 * lines (where `+++count` is an added `++count` line, not a file header).
 */
export function classifyDiffLines(lines: string[]): DiffLineKind[] {
  const kinds: DiffLineKind[] = [];
  let inHunk = false;

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      kinds.push("meta");
      continue;
    }
    if (line.startsWith("@@ ") && line.includes(" @@")) {
      inHunk = true;
      kinds.push("hunk");
      continue;
    }
    if (!inHunk) {
      if (
        line.startsWith("--- ") ||
        line.startsWith("+++ ") ||
        line.startsWith("index ") ||
        line.startsWith("new file mode ") ||
        line.startsWith("deleted file mode ") ||
        line.startsWith("rename from ") ||
        line.startsWith("rename to ")
      ) {
        kinds.push("meta");
        continue;
      }
      if (line.startsWith("+")) {
        kinds.push("add");
        continue;
      }
      if (line.startsWith("-")) {
        kinds.push("remove");
        continue;
      }
      kinds.push("context");
      continue;
    }

    if (line.startsWith("+")) {
      kinds.push("add");
    } else if (line.startsWith("-")) {
      kinds.push("remove");
    } else {
      kinds.push("context");
    }
  }

  return kinds;
}

export interface CodeBlockProps {
  code: string;
  lang?: string;
  label?: string;
  compact?: boolean;
  className?: string;
}

export function CodeBlock({ code, lang, label, compact = false, className }: CodeBlockProps) {
  const { theme } = useTheme();
  const [copied, setCopied] = useState(false);

  const diffMode = useMemo(() => isUnifiedDiff(code, lang), [code, lang]);
  const resolvedLang = diffMode ? "diff" : normalizeCodeLang(lang);
  const shikiTheme = shikiThemeFor(theme);

  const tokenized = useMemo(() => {
    const trimmedCode = code.replace(/\n$/, "");
    const rawLines = trimmedCode.split("\n");
    const diffKinds = diffMode ? classifyDiffLines(rawLines) : null;
    try {
      const highlighter = getHighlighter();
      const result = highlighter.codeToTokens(trimmedCode, {
        lang: resolvedLang as never,
        theme: shikiTheme,
      });
      return {
        tokens: result.tokens,
        fg: result.fg,
        diffKinds,
      };
    } catch {
      return {
        tokens: rawLines.map(
          (line): ThemedToken[] => [{ content: line, offset: 0 }],
        ),
        fg: undefined,
        diffKinds,
      };
    }
  }, [code, resolvedLang, shikiTheme, diffMode]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted environments
    }
  };

  const displayLabel = label ?? (diffMode ? "diff" : lang?.trim() || "text");

  return (
    <div
      data-shiki-block="true"
      data-shiki-lang={resolvedLang}
      data-shiki-theme={shikiTheme}
      data-diff={diffMode ? "true" : "false"}
      className={cn(
        "overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-muted)]/70 px-2.5 py-1 text-[10px] text-[var(--text-muted)]">
        <span className="font-mono-code truncate uppercase tracking-wide">{displayLabel}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${displayLabel} block`}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] cursor-pointer"
        >
          {copied ? (
            <IconCheck size={11} className="text-[var(--success)]" />
          ) : (
            <IconCopy size={11} />
          )}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      <pre
        className={cn(
          "font-mono-code m-0 overflow-x-auto text-[11px] leading-[1.55]",
          compact ? "py-1.5" : "py-2",
        )}
        style={{
          color: tokenized.fg,
        }}
      >
        <code className="block min-w-full">
          {tokenized.tokens.map((lineTokens, lineIdx) => {
            const lineKind = tokenized.diffKinds?.[lineIdx];
            const lineClass = lineKind ? DIFF_LINE_CLASSES[lineKind] : "";
            return (
              <span
                key={lineIdx}
                data-diff-line={lineKind}
                className={cn("block px-2.5 whitespace-pre", lineClass)}
              >
                {lineTokens.length === 0 ? (
                  "\n"
                ) : (
                  lineTokens.map((token, tokenIdx) => (
                    <span
                      key={tokenIdx}
                      style={{
                        color: token.color,
                        fontStyle: token.fontStyle === 1 ? "italic" : undefined,
                        fontWeight: token.fontStyle === 2 ? 600 : undefined,
                      }}
                    >
                      {token.content}
                    </span>
                  ))
                )}
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

export type MarkdownBlock =
  | { type: "code"; lang?: string; content: string }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "unordered_list"; items: string[] }
  | { type: "ordered_list"; items: string[] }
  | { type: "blockquote"; lines: string[] }
  | { type: "paragraph"; text: string };

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^`~]*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/;
const UNORDERED_ITEM_RE = /^ {0,3}[-*+]\s+(.+)$/;
const ORDERED_ITEM_RE = /^ {0,3}\d+[.)]\s+(.+)$/;
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/;

export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  if (!text.trim()) return [];

  // Standalone unified diff with no markdown fences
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

    // Fenced code block (``` or ~~~)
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
        const trimmedClose = closeLine.trim();
        if (
          trimmedClose.length >= fenceLen &&
          trimmedClose.split("").every((ch) => ch === fenceChar)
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

    // Heading (# through ######)
    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, headingMatch[1]!.length)) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: "heading", level, text: headingMatch[2]!.trim() });
      i += 1;
      continue;
    }

    // Unordered list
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

    // Ordered list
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

    // Blockquote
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

    // Paragraph (collect consecutive non-special lines)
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
      parts.push(
        <Fragment key={key++}>{text.slice(lastIndex, match.index)}</Fragment>,
      );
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
