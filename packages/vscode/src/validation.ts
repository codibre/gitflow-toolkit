import { parseVersion, WORK_BRANCH_NAME_PATTERN } from '@codibre/gitflow-toolkit-client';

/**
 * Input validation for the prompts, as the user types. UX only: the CLI
 * validates again and its rejection is shown as is.
 */
export function validateBranchName(value: string): string | undefined {
  if (value === '') {
    return 'Enter a name, e.g. 1234-login-form';
  }
  return WORK_BRANCH_NAME_PATTERN.test(value)
    ? undefined
    : `Use lowercase letters, digits, '.', '_' and '-', starting with a letter or digit (${WORK_BRANCH_NAME_PATTERN.source})`;
}

export function validateVersion(value: string): string | undefined {
  return parseVersion(value) !== undefined && value === value.trim() ? undefined : 'Enter a version as X.Y.Z, e.g. 2.1.0';
}
