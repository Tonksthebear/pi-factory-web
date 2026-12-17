import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useMemo, useState } from "react";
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

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Classifies each line of a unified diff in a single pass using hunk old/new line counts
 * to know when a hunk ends. This distinguishes file headers (`--- `, `+++ `) across
 * multi-file diffs (with or without `diff --git` headers) from hunk body lines such as
 * `+++count` or `---count`.
 */
export function classifyDiffLines(lines: string[]): DiffLineKind[] {
  const kinds: DiffLineKind[] = [];
  let inHunk = false;
  let oldRemaining = 0;
  let newRemaining = 0;

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      oldRemaining = 0;
      newRemaining = 0;
      kinds.push("meta");
      continue;
    }

    const hunkMatch = HUNK_HEADER_RE.exec(line);
    if (hunkMatch) {
      oldRemaining = hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1;
      newRemaining = hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1;
      inHunk = oldRemaining > 0 || newRemaining > 0;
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

    if (line.startsWith("\\ ")) {
      kinds.push("meta");
      continue;
    }

    if (line.startsWith("+")) {
      kinds.push("add");
      newRemaining = Math.max(0, newRemaining - 1);
    } else if (line.startsWith("-")) {
      kinds.push("remove");
      oldRemaining = Math.max(0, oldRemaining - 1);
    } else {
      kinds.push("context");
      oldRemaining = Math.max(0, oldRemaining - 1);
      newRemaining = Math.max(0, newRemaining - 1);
    }

    if (oldRemaining === 0 && newRemaining === 0) {
      inHunk = false;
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
