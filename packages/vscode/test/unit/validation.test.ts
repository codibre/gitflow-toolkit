import { describe, expect, it } from 'vitest';
import { validateBranchName, validateVersion } from '../../src/validation';

describe('validateBranchName', () => {
  it.each(['123-login.form', 'a', 'fix_1', '9-x'])('accepts %s', (name) => {
    expect(validateBranchName(name)).toBeUndefined();
  });

  it.each(['Feat', '-x', 'a b', '.hidden', 'feat/x', ''])('rejects %j', (name) => {
    expect(validateBranchName(name)).toEqual(expect.any(String));
  });
});

describe('validateVersion', () => {
  it.each(['1.2.3', '0.0.1', '10.20.30'])('accepts %s', (version) => {
    expect(validateVersion(version)).toBeUndefined();
  });

  it.each(['1.2', 'v1.2.3', '1.2.3-rc.1', '01.2.3', ' 1.2.3', ''])('rejects %j', (version) => {
    expect(validateVersion(version)).toEqual(expect.any(String));
  });
});
