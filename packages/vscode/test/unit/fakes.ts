import { type Mock, vi } from 'vitest';
import type { Notifier, Opener, OutputLog, PickItem, ProgressReporter, Prompter } from '../../src/ports';

/** A Prompter answering from queues; an exhausted queue means "cancel". */
export class FakePrompter implements Prompter {
  picks: (string | undefined)[] = [];
  inputs: (string | undefined)[] = [];
  confirms: boolean[] = [];
  readonly pickCalls: { title: string; labels: string[]; descriptions: (string | undefined)[] }[] = [];
  readonly inputCalls: { title: string; validate: (value: string) => string | undefined }[] = [];
  readonly confirmCalls: { message: string; detail: string; action: string }[] = [];

  /** Picks the item whose label starts with the next queued text. */
  pick<T>(items: readonly PickItem<T>[], options: { title: string }): Promise<T | undefined> {
    this.pickCalls.push({ title: options.title, labels: items.map((item) => item.label), descriptions: items.map((item) => item.description) });
    const wanted = this.picks.shift();
    return Promise.resolve(wanted === undefined ? undefined : items.find((item) => item.label.startsWith(wanted))?.value);
  }

  input(options: { title: string; validate: (value: string) => string | undefined }): Promise<string | undefined> {
    this.inputCalls.push({ title: options.title, validate: options.validate });
    return Promise.resolve(this.inputs.shift());
  }

  confirm(message: string, detail: string, action: string): Promise<boolean> {
    this.confirmCalls.push({ message, detail, action });
    return Promise.resolve(this.confirms.shift() ?? false);
  }
}

export class FakeNotifier implements Notifier {
  readonly shown: { level: 'info' | 'warn' | 'error'; message: string; actions: string[] }[] = [];
  /** Button "clicked" on the next notification. */
  answers: (string | undefined)[] = [];

  info(message: string, ...actions: string[]): Promise<string | undefined> {
    return this.record('info', message, actions);
  }

  warn(message: string, ...actions: string[]): Promise<string | undefined> {
    return this.record('warn', message, actions);
  }

  error(message: string, ...actions: string[]): Promise<string | undefined> {
    return this.record('error', message, actions);
  }

  private record(level: 'info' | 'warn' | 'error', message: string, actions: string[]): Promise<string | undefined> {
    this.shown.push({ level, message, actions });
    return Promise.resolve(this.answers.shift());
  }
}

export interface FakeOpener extends Opener {
  openExternal: Mock<Opener['openExternal']>;
  openSettings: Mock<Opener['openSettings']>;
}

export function fakeOpener(): FakeOpener {
  return {
    openExternal: vi.fn<Opener['openExternal']>(() => Promise.resolve(true)),
    openSettings: vi.fn<Opener['openSettings']>(() => Promise.resolve()),
  };
}

export const immediateProgress: ProgressReporter & { titles: string[] } = {
  titles: [],
  run(title, task) {
    this.titles.push(title);
    return task(new AbortController().signal);
  },
};

export interface FakeOutput extends OutputLog {
  lines: string[];
  show: Mock<() => void>;
}

export function fakeOutput(): FakeOutput {
  const lines: string[] = [];
  return {
    lines,
    appendLine: (line) => {
      lines.push(line);
    },
    show: vi.fn<() => void>(),
  };
}
