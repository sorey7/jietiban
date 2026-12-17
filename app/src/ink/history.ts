// 撤销、重做的命令栈：一次操作一条命令，最多留两百步。
//
// 一条栈只认一份文档（S28-实现2）：命令自己记着「我是哪份文档上做的」。
// 换文档时栈清空并换主人；万一有命令混进了不属于当前文档的栈（异步落盘那类窗口），
// undo/redo 一律拒绝执行 —— 宁可丢一步，也绝不把 A 的整页快照贴到 B 上。

export interface Command {
  label: string;
  undo: () => void;
  redo: () => void;
  /** 这条命令属于哪份文档。由 History.push 自动盖，调用方不用管。 */
  owner?: string | null;
}

export const HISTORY_LIMIT = 200;

export class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  limit: number;
  /** 这条栈现在归哪份文档（文档 id；没文档时 null）。 */
  private _owner: string | null = null;
  /**
   * 刚换过文档、栈被清掉了一次。留到下一次「空栈撤销」时用掉一条提示，
   * 免得用户按 Ctrl+Z 看到「没有可以撤销的操作了」，以为程序在骗他。
   */
  private resetNotice = false;

  constructor(limit = HISTORY_LIMIT) {
    this.limit = limit;
  }

  get owner(): string | null {
    return this._owner;
  }

  /**
   * 打开/切换文档时调用：把栈清空，并认下新的主人。
   * 「换文档不保留撤销记录」这条语义跟原来的 clear() 一模一样，
   * 多出来的只是记一笔「刚换过文档」——空栈撤销时能说清原因。
   */
  begin(id: string | null): void {
    const prev = this._owner;
    this.clear();
    this._owner = id;
    if (prev !== null && prev !== id) this.resetNotice = true;
  }

  /** 取走「刚换过文档」这条提示：报一次就清掉，别每按一次都弹。 */
  takeResetNotice(): boolean {
    const had = this.resetNotice;
    this.resetNotice = false;
    return had;
  }

  /**
   * 把最后一条命令的「改后」换掉，不新增一步。
   * 新拖出来的文本框，写字和调样式都算进「加文本框」这一步里，撤销一次整个框就没。
   */
  amendLast(redo: () => void, label?: string): boolean {
    const last = this.done[this.done.length - 1];
    if (!last) return false;
    last.redo = redo;
    if (label) last.label = label;
    return true;
  }

  /**
   * 把**指定那一条**命令的「改后」换掉，不新增一步。
   * 认的是命令对象本身（不是「最后一条」）：抬笔后自动拉直、写字后调样式这类
   * 「同一件事的后处理」，必须折进它自己那一步里，否则按一次撤销只会把后处理退掉，
   * 看着像「撤销没反应」。
   */
  amend(cmd: Command, redo: () => void, label?: string): boolean {
    if (!this.done.includes(cmd)) return false;
    cmd.redo = redo;
    if (label) cmd.label = label;
    return true;
  }

  /** 记下一条刚做完的操作。做新操作时，重做的记录就作废。 */
  push(cmd: Command): void {
    cmd.owner = this._owner;
    this.done.push(cmd);
    if (this.done.length > this.limit) this.done.shift();
    this.undone.length = 0;
    // 又有可撤的了，「换文档重置」这句不用再说。
    this.resetNotice = false;
  }

  /** 这条命令是不是当前这份文档上做的。 */
  private mine(cmd: Command): boolean {
    return (cmd.owner ?? this._owner) === this._owner;
  }

  undo(): Command | null {
    const top = this.done[this.done.length - 1];
    if (top && !this.mine(top)) {
      // 栈里混进了别的文档的命令：整条丢掉，一条都不执行。
      this.clear();
      this.resetNotice = true;
      return null;
    }
    const cmd = this.done.pop();
    if (!cmd) return null;
    cmd.undo();
    this.undone.push(cmd);
    return cmd;
  }

  redo(): Command | null {
    const top = this.undone[this.undone.length - 1];
    if (top && !this.mine(top)) {
      this.clear();
      this.resetNotice = true;
      return null;
    }
    const cmd = this.undone.pop();
    if (!cmd) return null;
    cmd.redo();
    this.done.push(cmd);
    return cmd;
  }

  canUndo(): boolean {
    return this.done.length > 0;
  }

  canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** 还有几步可以撤销，界面上要显示这个数。 */
  undoDepth(): number {
    return this.done.length;
  }

  redoDepth(): number {
    return this.undone.length;
  }

  clear(): void {
    this.done.length = 0;
    this.undone.length = 0;
  }
}
