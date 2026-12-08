/**
 * A model of how the MSYS2 runtime (Git for Windows bash) turns the Windows
 * command line into argv when started from a Windows process, with
 * globbing on (the default): build_argv, quoted and globify in
 * winsup/cygwin/dcrt0.cc, then glob(3) with GLOB_QUOTE | GLOB_NOCHECK. It
 * throws where the runtime would glob, expand `~` or read an `@file`, as
 * the result would then depend on the file system.
 */
export function msysArgv(commandLine: string): string[] {
  const line = [...commandLine];
  const isSeparator = (char: string | undefined): boolean => char !== undefined && ' \t\n\r'.includes(char);
  const argv: string[] = [];
  let cmd = 0;
  while (cmd < line.length) {
    if (isSeparator(line[cmd])) {
      cmd++;
      continue;
    }
    const word = cmd;
    let sawQuote: number | undefined;
    while (cmd < line.length) {
      if (line[cmd] !== '"' && line[cmd] !== "'") {
        cmd++;
      } else {
        sawQuote = cmd;
        cmd = argv.length > 0 ? skipQuoted(line, cmd) : stripQuoted(line, cmd);
      }
      if (isSeparator(line[cmd])) {
        break;
      }
    }
    const text = line.slice(word, cmd).join('');
    cmd++;
    if (argv.length > 0 && sawQuote !== word && text.startsWith('@')) {
      throw new Error(`the runtime would read arguments from the file ${text.slice(1)}`);
    }
    argv.push(argv.length > 0 ? globify(text) : text);
  }
  return argv;
}

// quoted() for the program name: drops the quote and the next one.
function stripQuoted(line: string[], start: number): number {
  const quote = line[start];
  line.splice(start, 1);
  const end = line.indexOf(quote as string, start);
  if (end === -1) {
    return line.length;
  }
  line.splice(end, 1);
  return end;
}

// quoted() with globbing on: keeps the quotes for globify; `\` escapes the
// next character inside double quotes and `""` becomes `\"`.
function skipQuoted(line: string[], start: number): number {
  const quote = line[start];
  const stops = quote === "'" ? ["'"] : ['\\', '"'];
  let cmd = start;
  while (cmd < line.length && ++cmd < line.length) {
    let p = cmd;
    while (p < line.length && !stops.includes(line[p] as string)) {
      p++;
    }
    if (p === line.length) {
      return line.length;
    }
    if (line[p] === '\\') {
      cmd = p + 1;
    } else if (quote === '"' && line[p + 1] === '"') {
      line[p] = '\\';
      cmd = p + 1;
    } else {
      return p + 1;
    }
  }
  return cmd;
}

interface PatternChar {
  char: string;
  protected: boolean;
}

function globify(word: string): string {
  if (!word.startsWith('~') && !/[?*["'(){}]/.test(word)) {
    return word;
  }
  const isDosPath = (text: string): boolean => /^[a-zA-Z]:/.test(text) || /^\\\\[a-zA-Z][^\\]*\\/.test(text);
  const dosSpec = isDosPath(word) || (/^["']/.test(word) && word.length > 2 && isDosPath(word.slice(1)));
  const chars = [...word];
  let pattern = '';
  for (let s = 0; s < chars.length; s++) {
    const char = chars[s] as string;
    if (char !== '"' && char !== "'") {
      pattern += dosSpec && char === '\\' ? '\\\\' : char;
      continue;
    }
    while (++s < chars.length && chars[s] !== char) {
      if (chars[s] === '\\' && (chars[s + 1] === char || chars[s + 1] === '\\')) {
        s++;
      }
      pattern += `\\${chars[s]}`;
    }
    if (s >= chars.length) {
      break;
    }
  }
  return glob(pattern);
}

// glob(3) with GLOB_QUOTE | GLOB_NOCHECK | GLOB_BRACE | GLOB_TILDE when
// nothing matches: the pattern without its quoting backslashes.
function glob(pattern: string): string {
  const chars: PatternChar[] = [];
  const source = [...pattern];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\\') {
      chars.push({ char: source[i + 1] ?? '\\', protected: true });
      i++;
    } else {
      chars.push({ char: source[i] as string, protected: false });
    }
  }
  const magic = chars.find((c, index) => !c.protected && ('*?[{'.includes(c.char) || (index === 0 && c.char === '~')));
  if (magic !== undefined && pattern !== '{}') {
    throw new Error(`the runtime would expand '${magic.char}' in ${pattern}`);
  }
  return chars.map((c) => c.char).join('');
}
