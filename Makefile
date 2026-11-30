SHELL_FILES := bin/gitflow $(wildcard lib/*.sh lib/commands/*.sh adapters/node adapters/text test/helpers/*.bash test/helpers/gh-stub)

.PHONY: lint test check

lint:
	shellcheck --external-sources $(SHELL_FILES)

test:
	bats test/

check: lint test
