/**
 * Unified dependency graph over a calculation: input → subtotal → total → linked-input edges
 * (blueprint C9/§B.4). Produces a topological evaluation order and detects cycles, reporting the
 * exact ref path of the loop.
 *
 * A DERIVED node (subtotal/total, or an input linked from a subtotal) depends on every ref its
 * AST reads. Inputs that are NOT linked are leaves (their values come from the scope). The graph
 * is directed from a node to its dependencies; evaluation runs dependencies-first.
 */

import { FormulaError } from "./errors";
import { collectRefs, type AstNode } from "./ast";

/** A node whose value is computed from an AST (subtotal, total, or linked input). */
export interface DerivedNode {
  refName: string;
  ast: AstNode;
}

export interface CalcGraphSpec {
  /** Leaf input refNames (values supplied by the scope). */
  inputRefs: Iterable<string>;
  subtotals: DerivedNode[];
  totals: DerivedNode[];
  /**
   * Linked inputs: an input whose value is pulled from a subtotal in the SAME calc (the DAG
   * edge). Modeled as a derived node reading a single ref.
   */
  linkedInputs?: { refName: string; fromRefName: string }[];
}

export interface DependencyGraph {
  /** refName → list of refNames it directly depends on (only edges to known nodes). */
  edges: Map<string, string[]>;
  /** Derived refName → its AST (for evaluation). */
  derived: Map<string, AstNode>;
  /** Set of all refNames that are leaf inputs. */
  leaves: Set<string>;
  /** Topological order (dependencies before dependents), computed on build. */
  order: string[];
}

/**
 * Build the graph and topologically sort it. Throws `FormulaError('cycle', …, {cyclePath})` on
 * a back edge. Edges to refs that are neither derived nodes nor leaf inputs (e.g. globals) are
 * simply not followed — they are resolved directly from scope at eval time and cannot form a
 * cycle within this calc.
 */
export function buildGraph(spec: CalcGraphSpec): DependencyGraph {
  const derived = new Map<string, AstNode>();
  const leaves = new Set<string>(spec.inputRefs);

  for (const s of spec.subtotals) derived.set(s.refName, s.ast);
  for (const t of spec.totals) derived.set(t.refName, t.ast);
  for (const li of spec.linkedInputs ?? []) {
    // a linked input is a derived node reading exactly one ref
    derived.set(li.refName, { kind: "ref", refName: li.fromRefName });
    // it is no longer a pure leaf
    leaves.delete(li.refName);
  }

  const known = new Set<string>([...derived.keys(), ...leaves]);
  const edges = new Map<string, string[]>();
  for (const [refName, ast] of derived) {
    const deps = collectRefs(ast).filter((r) => known.has(r) && r !== refName);
    edges.set(refName, deps);
  }

  const order = topoSort(derived, edges);
  return { edges, derived, leaves, order };
}

/**
 * Depth-first topological sort with cycle detection. Colors: 0=unvisited, 1=on-stack, 2=done.
 * On a back edge (a node reached while on the current DFS stack), reconstruct the cycle path
 * from the stack and throw.
 */
function topoSort(derived: Map<string, AstNode>, edges: Map<string, string[]>): string[] {
  const color = new Map<string, 0 | 1 | 2>();
  const order: string[] = [];
  const stack: string[] = [];

  const visit = (node: string): void => {
    const c = color.get(node) ?? 0;
    if (c === 2) return;
    if (c === 1) {
      // back edge → cycle. Reconstruct path from where `node` first appears on the stack.
      const start = stack.indexOf(node);
      const path = [...stack.slice(start), node];
      throw new FormulaError("cycle", `dependency cycle: ${path.join(" → ")}`, { cyclePath: path });
    }
    color.set(node, 1);
    stack.push(node);
    for (const dep of edges.get(node) ?? []) {
      // only recurse into derived nodes; leaf deps have no outgoing edges
      if (derived.has(dep)) visit(dep);
    }
    stack.pop();
    color.set(node, 2);
    order.push(node);
  };

  // Deterministic iteration order: insertion order of the derived map.
  for (const node of derived.keys()) visit(node);
  return order;
}
