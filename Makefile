SHELL_FILES := bin/gitflow install.sh scripts/verify-package-release.sh scripts/github-release.sh $(wildcard lib/*.sh lib/commands/*.sh adapters/node adapters/text test/helpers/*.bash test/helpers/gh-stub)

.PHONY: lint test check install uninstall

PREFIX ?= /usr/local
DESTDIR ?=
SHARE_DIR = $(PREFIX)/share/gitflow-toolkit

lint:
	shellcheck --external-sources $(SHELL_FILES)

test:
	bats test/

check: lint test

# Installs a copy of this checkout; check out a release tag first.
install:
	rm -rf '$(DESTDIR)$(SHARE_DIR)'
	mkdir -p '$(DESTDIR)$(SHARE_DIR)' '$(DESTDIR)$(PREFIX)/bin'
	cp -R bin lib adapters VERSION LICENSE '$(DESTDIR)$(SHARE_DIR)/'
	ln -sfn '$(SHARE_DIR)/bin/gitflow' '$(DESTDIR)$(PREFIX)/bin/gitflow'

uninstall:
	rm -f '$(DESTDIR)$(PREFIX)/bin/gitflow'
	rm -rf '$(DESTDIR)$(SHARE_DIR)'
