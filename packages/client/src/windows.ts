import path from 'node:path';
import { GitflowError } from './errors.js';

/**
 * Longest quoted argument passed to Git for Windows bash. Its runtime
 * (MSYS2, a Cygwin fork) runs every quoted argument through glob(3), whose
 * pattern buffer holds 8192 characters and silently truncates longer ones.
 */
export const MAX_WINDOWS_ARGUMENT_LENGTH = 4096;

/**
 * Quotes one argument of a command line read by an MSYS2/Cygwin program
 * started from a Windows process (winsup/cygwin/dcrt0.cc: build_argv,
 * quoted, globify), which does not follow the MSVCRT rules Node.js quotes
 * for. That runtime splits on spaces, tabs and newlines; single quotes also
 * quote; an argument with `? * [ " ' ( ) { }` or a leading `~` is globbed;
 * a leading `@` reads arguments from a file. Any other argument is taken
 * as is, backslashes included, so it is left unquoted. The rest is double
 * quoted: inside double quotes the runtime takes `\"` and `\\` as `"` and
 * `\` and protects every other character from globbing, so the argument
 * reaches bash verbatim (git's quote_arg_msys2 relies on the same rules).
 */
export function quoteMsysArgument(argument: string): string {
  if (argument !== '' && !/[\s"'?*[\](){}]|^[~@]/.test(argument)) {
    return argument;
  }
  if (argument.length > MAX_WINDOWS_ARGUMENT_LENGTH) {
    throw new GitflowError(
      `argument of ${argument.length} characters is longer than the ${MAX_WINDOWS_ARGUMENT_LENGTH} Git for Windows bash accepts`,
    );
  }
  return `"${argument.replace(/[\\"]/g, '\\$&')}"`;
}

/** The program name at the start of a Windows command line. */
export function quoteWindowsProgram(file: string): string {
  if (file.includes('"')) {
    throw new GitflowError(`cannot run ${file}: a Windows program path cannot contain '"'`);
  }
  return `"${file}"`;
}

// Signal numbers of the Cygwin/MSYS2 runtime (newlib sys/signal.h).
const MSYS_SIGNALS: Readonly<Record<number, NodeJS.Signals>> = {
  1: 'SIGHUP',
  2: 'SIGINT',
  3: 'SIGQUIT',
  4: 'SIGILL',
  5: 'SIGTRAP',
  6: 'SIGABRT',
  8: 'SIGFPE',
  9: 'SIGKILL',
  10: 'SIGBUS',
  11: 'SIGSEGV',
  12: 'SIGSYS',
  13: 'SIGPIPE',
  14: 'SIGALRM',
  15: 'SIGTERM',
};

/**
 * The signal that ended an MSYS2 process, read from its Windows exit code.
 * Started from a Windows process, the runtime exits with its wait status
 * byte-swapped (pinfo::exit): exit status N becomes N, death by signal S
 * becomes S << 8 (0x80 set in S when it dumped core).
 */
export function msysSignal(exitCode: number | null): NodeJS.Signals | undefined {
  if (exitCode === null || exitCode < 0x100 || exitCode > 0xffff || (exitCode & 0xff) !== 0) {
    return undefined;
  }
  return MSYS_SIGNALS[(exitCode >> 8) & 0x7f];
}

/** `taskkill.exe` from the Windows system directory, never from PATH. */
export function taskkillPath(env: Record<string, string | undefined>): string {
  const key = Object.keys(env).find((name) => name.toLowerCase() === 'systemroot');
  const systemRoot = (key === undefined ? undefined : env[key]) || 'C:\\Windows';
  return path.win32.join(systemRoot, 'System32', 'taskkill.exe');
}
