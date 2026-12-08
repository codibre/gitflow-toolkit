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

/** `taskkill.exe` from the Windows system directory, never from PATH. */
export function taskkillPath(env: Record<string, string | undefined>): string {
  const key = Object.keys(env).find((name) => name.toLowerCase() === 'systemroot');
  const systemRoot = (key === undefined ? undefined : env[key]) || 'C:\\Windows';
  return path.win32.join(systemRoot, 'System32', 'taskkill.exe');
}
