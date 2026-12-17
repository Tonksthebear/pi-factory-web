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

function diffLineClass(line: string): string {
  if (line.startsWith("@@")) {
    return "bg-[var(--accent-soft)]/70 text-[var(--accent-text)]";
  }
  if (line.startsWith("+") && !line.startsWith("+++")) {
    return "bg-[var(--success-soft)]/75";
  }
  if (line.startsWith("-") && !line.startsWith("---")) {
    return "bg-[var(--danger-soft)]/75";
  }
  if (line.startsWith("diff --git") || line.startsWith("---") || line.startsWith("+++")) {
    return "bg-[var(--surface-muted)]/70 font-semibold";
  }
  return "";
}

function diffLineKind(line: string): "add" | "remove" | "hunk" | "meta" | "context" {
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+") && !line.startsWith("+++")) return "add";
  if (line.startsWith("-") && !line.startsWith("---")) return "remove";
  if (line.startsWith("diff --git") || line.startsWith("---") || line.startsWith("+++")) {
    return "meta";
  }
  return "context";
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
    const rawLines = code.replace(/\n$/, "").split("\n");
    try {
      const highlighter = getHighlighter();
      const result = highlighter.codeToTokens(code.replace(/\n$/, ""), {
        lang: resolvedLang as never,
        theme: shikiTheme,
      });
      return {
        tokens: result.tokens,
        bg: result.bg,
        fg: result.fg,
        rawLines,
      };
    } catch {
      return {
        tokens: rawLines.map(
          (line): ThemedToken[] => [{ content: line, offset: 0 }],
        ),
        bg: undefined,
        fg: undefined,
        rawLines,
      };
    }
  }, [code, resolvedLang, shikiTheme]);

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
          {copied ? <IconCheck size={11} className="text-[var(--success)]" /> : <IconCopy size={11} />}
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
            const rawLine = tokenized.rawLines[lineIdx] ?? "";
            const lineClass = diffMode ? diffLineClass(rawLine) : "";
            const lineKind = diffMode ? diffLineKind(rawLine) : undefined;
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

interface ContentSegment {
  type: "text" | "code";
  content: string;
  lang?: string;
}

export function parseMarkdownSegments(text: string): ContentSegment[] {
  if (!text) return [];
  const segments: ContentSegment[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index).trim();
      if (before) {
        segments.push({ type: "text", content: before });
      }
    }
    segments.push({
      type: "code",
      lang: match[1] || undefined,
      content: match[2] ?? "",
    });
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex).trim();
    if (tail) {
      if (segments.length === 0 && isUnifiedDiff(tail)) {
        segments.push({ type: "code", lang: "diff", content: tail });
      } else {
        segments.push({ type: "text", content: tail });
      }
    }
  }

  return segments;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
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
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }

  return parts;
}

export function RichTranscriptText({ content }: { content: string }) {
  const segments = useMemo(() => parseMarkdownSegments(content), [content]);

  if (segments.length === 0) return null;

  return (
    <div className="space-y-2">
      {segments.map((seg, idx) =>
        seg.type === "code" ? (
          <CodeBlock key={idx} code={seg.content} lang={seg.lang} />
        ) : (
          <p
            key={idx}
            className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text)]"
          >
            {renderInlineMarkdown(seg.content)}
          </p>
        ),
      )}
    </div>
  );
}
