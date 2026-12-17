import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AgentStatusIndicator,
  resolveTaskVisualState,
  TaskStatusIndicator,
  type TaskVisualState,
} from "../src/components/StatusIndicator";

describe("StatusIndicator", () => {
  const cases: Array<{
    state: TaskVisualState;
    label: string;
    expectedAnim: string | null;
  }> = [
    { state: "shaping", label: "Shaping", expectedAnim: "pfw-anim-sparkle" },
    { state: "building", label: "Building", expectedAnim: "pfw-anim-spin" },
    { state: "gating", label: "In review", expectedAnim: "pfw-anim-pulse" },
    { state: "merging", label: "Merging", expectedAnim: "pfw-anim-pulse" },
    { state: "needs-you", label: "Needs you", expectedAnim: "pfw-anim-pulse" },
    { state: "paused", label: "Paused", expectedAnim: null },
    { state: "queued", label: "Queued", expectedAnim: null },
    { state: "drafting", label: "Draft", expectedAnim: null },
    { state: "done", label: "Done", expectedAnim: null },
    { state: "cancelled", label: "Cancelled", expectedAnim: null },
    { state: "unknown", label: "Unknown", expectedAnim: null },
  ];

  it.each(cases)(
    "renders $state with human label '$label', accessible tooltip, and expected animation",
    ({ state, label, expectedAnim }) => {
      const { container } = render(<TaskStatusIndicator state={state} />);
      const badge = screen.getByLabelText(`Status: ${label}`);
      expect(badge).toBeInTheDocument();
      expect(badge).toHaveTextContent(label);
      expect(badge).toHaveAttribute("title");
      expect(badge.getAttribute("title")).toContain(label);

      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      if (expectedAnim) {
        expect(svg?.getAttribute("class")).toContain(expectedAnim);
      } else {
        expect(svg?.getAttribute("class") ?? "").not.toMatch(/pfw-anim-/);
      }
    },
  );

  it("renders compact indicator with role=img, aria-label, and tooltip suffix", () => {
    render(<TaskStatusIndicator state="building" compact tooltipSuffix="ACME-12: Backoff worker" />);
    const icon = screen.getByRole("img", { name: "Building" });
    expect(icon).toHaveAttribute("title", "Building — ACME-12: Backoff worker");
  });

  it("resolves visual task states from phase, rawPhase, stage, paused, and openCardCount", () => {
    expect(resolveTaskVisualState({ phase: "running", paused: false, openCardCount: 1 })).toBe("needs-you");
    expect(resolveTaskVisualState({ phase: "queued", rawPhase: "shaping", paused: false })).toBe("shaping");
    expect(resolveTaskVisualState({ phase: "running", rawPhase: "building", paused: false })).toBe("building");
    expect(resolveTaskVisualState({ phase: "running", rawPhase: "gating", paused: false })).toBe("gating");
    expect(resolveTaskVisualState({ phase: "running", rawPhase: "merging", paused: false })).toBe("merging");
    expect(resolveTaskVisualState({ phase: "running", paused: true })).toBe("paused");
    expect(resolveTaskVisualState({ phase: "queued", rawPhase: "drafting", paused: false })).toBe("drafting");
    expect(resolveTaskVisualState({ phase: "done", paused: false })).toBe("done");
    expect(resolveTaskVisualState({ phase: "cancelled", paused: false })).toBe("cancelled");
    // Explicit phase takes precedence over stage label
    expect(resolveTaskVisualState({ phase: "queued", stage: "Build", paused: false })).toBe("queued");
    expect(
      resolveTaskVisualState({
        phase: "running",
        rawPhase: "working",
        stage: "Review",
        paused: false,
      }),
    ).toBe("building");
  });

  it("renders AgentStatusIndicator with distinct SVG icons and animations for each agent state", () => {
    const { rerender, container } = render(<AgentStatusIndicator status="running" />);
    expect(screen.getByLabelText("Agent status: Active")).toHaveTextContent("Active");
    expect(container.querySelector("svg.pfw-anim-spin")).not.toBeNull();
    const activeIconClass = container.querySelector("svg")?.getAttribute("class") ?? "";

    rerender(<AgentStatusIndicator status="waiting" />);
    expect(screen.getByLabelText("Agent status: Waiting")).toHaveTextContent("Waiting");
    expect(container.querySelector("svg.pfw-anim-pulse")).not.toBeNull();
    const waitingIconClass = container.querySelector("svg")?.getAttribute("class") ?? "";
    expect(waitingIconClass).not.toBe(activeIconClass);

    rerender(<AgentStatusIndicator status="idle" />);
    expect(screen.getByLabelText("Agent status: Idle")).toHaveTextContent("Idle");
    expect(container.querySelector("svg")?.getAttribute("class") ?? "").not.toMatch(/pfw-anim-/);

    rerender(<AgentStatusIndicator status="completed" />);
    expect(screen.getByLabelText("Agent status: Retired")).toHaveTextContent("Retired");
    expect(container.querySelector("svg")?.getAttribute("class") ?? "").not.toMatch(/pfw-anim-/);

    rerender(<AgentStatusIndicator status="error" />);
    expect(screen.getByLabelText("Agent status: Error")).toHaveTextContent("Error");
    expect(container.querySelector("svg")?.getAttribute("class") ?? "").not.toMatch(/pfw-anim-/);
  });
});
