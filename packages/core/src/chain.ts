// The cheapest explanation of measurements of which some are wrong: a price for
// each that is not believed, and one for each step between two believed ones
// that is hard to explain (ADR-1074).

/** Price of a step that nothing explains: a jump. No step costs more. */
export const JUMP = 60;
/** After so many more measurements a decision is final, whatever comes. */
export const MAX_PENDING = 160;
/** How often it is checked what is final. The result depends on it, so it is fixed. */
const SETTLE_EVERY = 16;
/** Believed measurements before the last final one that a step may look back on. */
const HISTORY = 64;

/** The numbers above, for JUDGEMENT_SETTINGS. */
export const CHAIN_SETTINGS = [JUMP, MAX_PENDING, SETTLE_EVERY, HISTORY];

export interface Link<T> {
  readonly item: T;
  /** The believed measurement before this one, unless a jump lies between. */
  readonly before: Link<T> | undefined;
}

export interface Model<T> {
  /** Price of not believing a measurement; above 0. */
  weight(item: T): number;
  /** Price of the step from a believed measurement to the next; from JUMP on it is a jump. */
  step(from: Link<T>, to: T): number;
}

export interface Decision<T> {
  readonly item: T;
  readonly believed: boolean;
  /** Believed, but nothing explains how it was reached from the believed one before. */
  readonly jump: boolean;
}

interface Node<T> {
  readonly item: T;
  /** Of the best explanation that ends here; Infinity when it cannot be believed. */
  cost: number;
  /** The believed one before it in that explanation. */
  parent: Node<T> | undefined;
  /** The same, unless a jump lies between. */
  before: Node<T> | undefined;
  /** Price of believing nothing up to here, this one included. */
  readonly skipped: number;
  /** Every explanation of all up to here costs at least this much. */
  readonly floor: number;
}

export class Chain<T> {
  readonly #model: Model<T>;
  #nodes: Node<T>[] = [];
  /** #nodes[0] is believed and its decision has been handed out. */
  #rooted = false;
  #added = 0;

  constructor(model: Model<T>) {
    this.#model = model;
  }

  /** The decisions that become final with the next measurement. */
  add(item: T, usable = true): Decision<T>[] {
    const last = this.#nodes.at(-1);
    const skipped = last?.skipped ?? 0;
    const weight = usable ? this.#model.weight(item) : 0;
    let cost = usable && !this.#rooted ? skipped : Infinity;
    let parent: Node<T> | undefined;
    let jump = false;
    for (let i = this.#nodes.length - 1; usable && i >= 0; i--) {
      const from = this.#nodes[i] as Node<T>;
      const between = skipped - from.skipped;
      if (from.floor + between >= cost) break;
      if (from.cost + between >= cost) continue;
      const step = Math.min(JUMP, this.#model.step(from, item));
      if (from.cost + between + step >= cost) continue;
      cost = from.cost + between + step;
      parent = from;
      jump = step === JUMP;
    }
    this.#nodes.push({
      item,
      cost,
      parent,
      before: jump ? undefined : parent,
      skipped: skipped + weight,
      floor: Math.min(cost, (last?.floor ?? 0) + weight),
    });
    return ++this.#added % SETTLE_EVERY === 0 ? this.#settle() : [];
  }

  /** The decisions that are still open, as they stand now. */
  pending(): Decision<T>[] {
    return this.#decisions(this.#best(), this.#nodes.length);
  }

  clone(): Chain<T> {
    const copies = new Map<Node<T>, Node<T>>();
    const copyOf = (node: Node<T> | undefined): Node<T> | undefined => {
      // Oldest first, so that a long line of parents needs no recursion.
      const line: Node<T>[] = [];
      for (let n = node; n && !copies.has(n); n = n.parent) line.push(n);
      for (const n of line.reverse()) {
        copies.set(n, {
          ...n,
          parent: n.parent && copies.get(n.parent),
          before: n.before && copies.get(n.before),
        });
      }
      return node && copies.get(node);
    };
    const chain = new Chain(this.#model);
    chain.#nodes = this.#nodes.map((node) => copyOf(node) as Node<T>);
    chain.#rooted = this.#rooted;
    chain.#added = this.#added;
    return chain;
  }

  /** What it costs to believe nothing after the node. */
  #total(node: Node<T>): number {
    return node.cost + (this.#nodes.at(-1) as Node<T>).skipped - node.skipped;
  }

  /** The end of the best explanation; undefined when nothing is to be believed. */
  #best(): Node<T> | undefined {
    let best: Node<T> | undefined;
    let least = this.#rooted ? Infinity : (this.#nodes.at(-1)?.skipped ?? 0);
    for (const node of this.#nodes) {
      const total = this.#total(node);
      if (total > least || total === Infinity) continue;
      best = node;
      least = total;
    }
    return best;
  }

  /**
   * Hands out what all explanations that can still win have in common. From the
   * best one a jump leads to any later measurement, so one that costs a jump
   * more than it cannot win any more.
   */
  #settle(): Decision<T>[] {
    const best = this.#best();
    const nothing = this.#rooted ? Infinity : (this.#nodes.at(-1)?.skipped ?? 0);
    const limit = (best ? this.#total(best) : nothing) + JUMP;
    const open = new Set(this.#nodes.filter((node) => this.#total(node) < limit));
    let common = nothing < limit ? undefined : this.#still(this.#common(open));
    if ((!common || common === this.#nodes[0]) && this.#nodes.length > MAX_PENDING) {
      // Undecided for too long: what is best now stands.
      const latest = this.#nodes[this.#nodes.length - MAX_PENDING / 2] as Node<T>;
      common = best;
      while (common && common.skipped >= latest.skipped) common = common.parent;
      common = this.#still(common);
      if (!common || (this.#rooted && common === this.#nodes[0])) return this.#giveUp();
    }
    return common ? this.#makeFinal(common) : [];
  }

  /** Nothing for one that was given up: explanations can begin with it, but it is decided already. */
  #still(node: Node<T> | undefined): Node<T> | undefined {
    return node && this.#nodes.includes(node) ? node : undefined;
  }

  #common(open: Set<Node<T>>): Node<T> | undefined {
    for (let i = this.#nodes.length - 1; i >= 0; i--) {
      const node = this.#nodes[i] as Node<T>;
      if (!open.has(node)) continue;
      if (open.size === 1) return node;
      open.delete(node);
      if (!node.parent) return undefined;
      open.add(node.parent);
    }
    return undefined;
  }

  #makeFinal(root: Node<T>): Decision<T>[] {
    const at = this.#nodes.indexOf(root);
    if (at === 0 && this.#rooted) return [];
    const decisions = this.#decisions(root, at + 1);
    this.#nodes = this.#nodes.slice(at);
    this.#rooted = true;
    this.#dropOthers();
    let oldest: Node<T> | undefined = root;
    for (let i = 0; oldest && i < HISTORY; i++) oldest = oldest.parent;
    if (oldest) oldest.parent = oldest.before = undefined;
    return decisions;
  }

  /** Nothing in the older half is believed. */
  #giveUp(): Decision<T>[] {
    const first = this.#rooted ? 1 : 0;
    const given = this.#nodes.splice(first, MAX_PENDING / 2);
    if (this.#rooted) this.#dropOthers();
    return given.map(({ item }) => ({ item, believed: false, jump: false }));
  }

  /** Forgets explanations that contradict what is final. */
  #dropOthers(): void {
    const [root] = this.#nodes;
    const valid = new Set(root && [root]);
    for (const node of this.#nodes.slice(1)) {
      if (node.parent && valid.has(node.parent)) valid.add(node);
      else node.cost = Infinity;
    }
  }

  #decisions(end: Node<T> | undefined, count: number): Decision<T>[] {
    const decisions: Decision<T>[] = [];
    let next = end;
    for (let i = count - 1; i >= (this.#rooted ? 1 : 0); i--) {
      const node = this.#nodes[i] as Node<T>;
      const believed = node === next;
      decisions.push({
        item: node.item,
        believed,
        jump: believed && node.parent !== undefined && !node.before,
      });
      if (believed) next = node.parent;
    }
    return decisions.reverse();
  }
}
