import { IconGitBranch } from "@tabler/icons-react";
import type { TaskSummary } from "../api";
import { cn } from "../lib/utils";
import { TaskStatusIndicator } from "./StatusIndicator";
import { Badge } from "./ui/Badge";

export interface DependencyGraphProps {
  goals: Array<{ goal: TaskSummary; children: TaskSummary[] }>;
  standaloneTasks: TaskSummary[];
  allTasks: TaskSummary[];
  projectMap: Map<string, string>;
  onSelectTask: (taskKey: string) => void;
}

interface PositionedNode {
  key: string;
  task: TaskSummary;
  isGoal: boolean;
  groupId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GraphEdgePath {
  id: string;
  kind: "goal-child" | "dependency";
  from: string;
  to: string;
  crossGroup: boolean;
  d: string;
}

const PAD = 16;
const GOAL_W = 248;
const GOAL_H = 84;
const NODE_W = 240;
const NODE_H = 104;
const COL_GAP = 56;
const ROW_GAP = 18;
const GROUP_GAP = 32;

function groupIntoDependencyLayers(tasks: TaskSummary[]): TaskSummary[][] {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();

  function depth(key: string, visiting = new Set<string>()): number {
    if (memo.has(key)) return memo.get(key)!;
    if (visiting.has(key)) return 0;
    visiting.add(key);
    const task = byKey.get(key);
    if (!task?.dependsOn?.length) {
      memo.set(key, 0);
      return 0;
    }
    let maxParent = 0;
    for (const dep of task.dependsOn) {
      if (byKey.has(dep)) {
        maxParent = Math.max(maxParent, depth(dep, visiting) + 1);
      }
    }
    memo.set(key, maxParent);
    return maxParent;
  }

  const layers = new Map<number, TaskSummary[]>();
  for (const task of tasks) {
    const d = depth(task.key);
    const list = layers.get(d) ?? [];
    list.push(task);
    layers.set(d, list);
  }

  return Array.from(layers.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => list);
}

function buildConnectorPath(source: PositionedNode, target: PositionedNode): string {
  // Left-to-right dependency (standard topological flow)
  if (source.x + source.w <= target.x) {
    const x1 = source.x + source.w;
    const y1 = source.y + source.h / 2;
    const x2 = target.x;
    const y2 = target.y + target.h / 2;
    const span = x2 - x1;
    // Arch layer-skipping edges cleanly so they do not cut straight through intermediate cards
    if (span > COL_GAP + 16 && Math.abs(y1 - y2) < NODE_H / 2) {
      const lift = Math.min(48, Math.max(24, span * 0.14));
      return `M ${x1} ${y1} C ${x1 + span * 0.35} ${y1 - lift}, ${x2 - span * 0.35} ${y2 - lift}, ${x2} ${y2}`;
    }
    const midX = x1 + span / 2;
    return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
  }

  // Vertical / cross-group dependency (top-to-bottom or bottom-to-top)
  const x1 = source.x + source.w / 2;
  const x2 = target.x + target.w / 2;
  if (source.y <= target.y) {
    const y1 = source.y + source.h;
    const y2 = target.y;
    const midY = y1 + (y2 - y1) / 2;
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }
  const y1 = source.y;
  const y2 = target.y + target.h;
  const midY = y1 + (y2 - y1) / 2;
  return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
}

function buildGoalTrunkPath(goal: PositionedNode, child: PositionedNode): string {
  const x1 = goal.x + goal.w;
  const y1 = goal.y + goal.h / 2;
  const x2 = child.x;
  const y2 = child.y + child.h / 2;
  const trunkX = x1 + COL_GAP * 0.42;
  return `M ${x1} ${y1} L ${trunkX} ${y1} L ${trunkX} ${y2} L ${x2} ${y2}`;
}

export function DependencyGraph({
  goals,
  standaloneTasks,
  allTasks,
  projectMap,
  onSelectTask,
}: DependencyGraphProps) {
  if (goals.length === 0 && standaloneTasks.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
        No goals or tasks to graph for this filter.
      </div>
    );
  }

  const unblocksMap = new Map<string, string[]>();
  for (const task of allTasks) {
    for (const dep of task.dependsOn ?? []) {
      const list = unblocksMap.get(dep) ?? [];
      list.push(task.key);
      unblocksMap.set(dep, list);
    }
  }

  const nodes: PositionedNode[] = [];
  const nodeByKey = new Map<string, PositionedNode>();
  const goalChildPairs: Array<{ goalKey: string; childKey: string }> = [];

  let cursorY = PAD;
  let maxX = PAD + GOAL_W;

  for (const { goal, children } of goals) {
    const groupId = `goal:${goal.key}`;
    const layers = groupIntoDependencyLayers(children);
    const maxRows = Math.max(1, ...layers.map((l) => l.length));
    const blockHeight = Math.max(
      GOAL_H,
      maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP,
    );

    const goalNode: PositionedNode = {
      key: goal.key,
      task: goal,
      isGoal: true,
      groupId,
      x: PAD,
      y: cursorY + Math.floor((blockHeight - GOAL_H) / 2),
      w: GOAL_W,
      h: GOAL_H,
    };
    nodes.push(goalNode);
    nodeByKey.set(goalNode.key, goalNode);

    layers.forEach((layer, layerIdx) => {
      const colX = PAD + GOAL_W + COL_GAP + layerIdx * (NODE_W + COL_GAP);
      layer.forEach((child, rowIdx) => {
        const childNode: PositionedNode = {
          key: child.key,
          task: child,
          isGoal: false,
          groupId,
          x: colX,
          y: cursorY + rowIdx * (NODE_H + ROW_GAP),
          w: NODE_W,
          h: NODE_H,
        };
        nodes.push(childNode);
        nodeByKey.set(childNode.key, childNode);
        maxX = Math.max(maxX, childNode.x + childNode.w);
        if (layerIdx === 0) {
          goalChildPairs.push({ goalKey: goal.key, childKey: child.key });
        }
      });
    });

    cursorY += blockHeight + GROUP_GAP;
  }

  if (standaloneTasks.length > 0) {
    const groupId = "standalone";
    const layers = groupIntoDependencyLayers(standaloneTasks);
    const maxRows = Math.max(1, ...layers.map((l) => l.length));
    const blockHeight = maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP;

    layers.forEach((layer, layerIdx) => {
      const colX = PAD + layerIdx * (NODE_W + COL_GAP);
      layer.forEach((task, rowIdx) => {
        const taskNode: PositionedNode = {
          key: task.key,
          task,
          isGoal: false,
          groupId,
          x: colX,
          y: cursorY + rowIdx * (NODE_H + ROW_GAP),
          w: NODE_W,
          h: NODE_H,
        };
        nodes.push(taskNode);
        nodeByKey.set(taskNode.key, taskNode);
        maxX = Math.max(maxX, taskNode.x + taskNode.w);
      });
    });

    cursorY += blockHeight + GROUP_GAP;
  }

  const canvasWidth = maxX + PAD;
  const canvasHeight = Math.max(140, cursorY - GROUP_GAP + PAD);

  const edgePaths: GraphEdgePath[] = [];

  // Connect each goal trunk directly to its root child nodes
  for (const pair of goalChildPairs) {
    const goalNode = nodeByKey.get(pair.goalKey);
    const childNode = nodeByKey.get(pair.childKey);
    if (!goalNode || !childNode) continue;
    edgePaths.push({
      id: `goal:${pair.goalKey}->${pair.childKey}`,
      kind: "goal-child",
      from: pair.goalKey,
      to: pair.childKey,
      crossGroup: false,
      d: buildGoalTrunkPath(goalNode, childNode),
    });
  }

  // Connect exact pairwise dependencies directly between actual graph nodes
  for (const targetNode of nodes) {
    for (const depKey of targetNode.task.dependsOn ?? []) {
      const sourceNode = nodeByKey.get(depKey);
      if (!sourceNode) continue;
      edgePaths.push({
        id: `dep:${sourceNode.key}->${targetNode.key}`,
        kind: "dependency",
        from: sourceNode.key,
        to: targetNode.key,
        crossGroup: sourceNode.groupId !== targetNode.groupId,
        d: buildConnectorPath(sourceNode, targetNode),
      });
    }
  }

  return (
    <div
      aria-label="Goal and dependency graph"
      className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]"
    >
      <div
        className="relative"
        style={{ width: `${canvasWidth}px`, height: `${canvasHeight}px` }}
      >
        <svg
          width={canvasWidth}
          height={canvasHeight}
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          aria-label="Graph connectors"
          className="pointer-events-none absolute inset-0"
        >
          <defs>
            <marker
              id="pfw-dep-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--accent)" />
            </marker>
          </defs>

          {edgePaths.map((edge) =>
            edge.kind === "goal-child" ? (
              <path
                key={edge.id}
                d={edge.d}
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="1.5"
                data-goal-edge={`${edge.from}->${edge.to}`}
                aria-label={`Goal trunk from ${edge.from} to ${edge.to}`}
              />
            ) : (
              <path
                key={edge.id}
                d={edge.d}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="1.75"
                strokeDasharray={edge.crossGroup ? "4 3" : undefined}
                markerEnd="url(#pfw-dep-arrow)"
                data-dependency-edge={`${edge.from}->${edge.to}`}
                data-cross-group={edge.crossGroup ? "true" : "false"}
                aria-label={`Dependency connector from ${edge.from} to ${edge.to}`}
              >
                <title>{`${edge.from} unblocks ${edge.to}`}</title>
              </path>
            ),
          )}
        </svg>

        {nodes.map((node) => (
          <div
            key={node.key}
            style={{
              position: "absolute",
              left: `${node.x}px`,
              top: `${node.y}px`,
              width: `${node.w}px`,
              height: `${node.h}px`,
            }}
          >
            {node.isGoal ? (
              <GraphGoalNode
                goal={node.task}
                projectName={projectMap.get(node.task.projectId) ?? node.task.projectId}
                onSelect={onSelectTask}
              />
            ) : (
              <GraphTaskNode
                task={node.task}
                projectName={
                  node.groupId === "standalone" ? projectMap.get(node.task.projectId) : undefined
                }
                blockedBy={node.task.dependsOn ?? []}
                unblocks={unblocksMap.get(node.key) ?? []}
                onSelect={onSelectTask}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function GraphGoalNode({
  goal,
  projectName,
  onSelect,
}: {
  goal: TaskSummary;
  projectName: string;
  onSelect: (taskKey: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(goal.key)}
      className="flex h-full w-full flex-col justify-between gap-1.5 rounded-xl border-2 border-[var(--accent)]/45 bg-[var(--accent-soft)]/30 p-3 text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono-code text-xs font-semibold text-[var(--text)]">
          <IconGitBranch size={14} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span>{goal.key}</span>
        </span>
        <TaskStatusIndicator task={goal} />
      </div>
      <p className="line-clamp-1 text-xs font-semibold text-[var(--text)]">{goal.title}</p>
      <span className="text-[10px] text-[var(--text-subtle)]">{projectName}</span>
    </button>
  );
}

function GraphTaskNode({
  task,
  projectName,
  blockedBy,
  unblocks,
  onSelect,
}: {
  task: TaskSummary;
  projectName?: string;
  blockedBy: string[];
  unblocks: string[];
  onSelect: (taskKey: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(task.key)}
      className={cn(
        "flex h-full w-full flex-col justify-between gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-muted)] cursor-pointer",
      )}
    >
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-1.5">
          <span className="font-mono-code text-xs font-semibold text-[var(--text)]">
            {task.key}
          </span>
          <TaskStatusIndicator task={task} />
        </div>
        <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{task.title}</p>
      </div>

      {(projectName || blockedBy.length > 0 || unblocks.length > 0) && (
        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--border)]/60 text-[10px] overflow-hidden">
          {projectName && <Badge variant="muted">{projectName}</Badge>}
          {blockedBy.map((dep) => (
            <Badge key={`in-${dep}`} variant="default" title={`Blocked by ${dep}`}>
              depends on {dep}
            </Badge>
          ))}
          {unblocks.map((target) => (
            <Badge key={`out-${target}`} variant="accent" title={`Unblocks ${target}`}>
              unblocks {target}
            </Badge>
          ))}
        </div>
      )}
    </button>
  );
}
