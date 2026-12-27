# Every node command runs in the pinned container through scripts/dev.sh.
DEV := scripts/dev.sh
DEPS := node_modules/.package-lock.json
# What a build is made of, for files of raw data (ADR-1076). Empty without git.
COMMIT = EXPO_PUBLIC_MKFA_COMMIT=$(shell git describe --always --dirty --abbrev=40 --exclude='*')
# The origin of the backend, such as https://api.example.org. While it is empty the app shows
# nothing about signing in (ADR-1028).
MKFA_BACKEND ?=
SETTINGS = $(COMMIT) EXPO_PUBLIC_MKFA_BACKEND=$(MKFA_BACKEND)

.PHONY: check test script-test stack-test format apk recorder-test web web-test
check: $(DEPS)
	$(DEV) npm run check

test: script-test $(DEPS)
	$(DEV) npm test

script-test: $(DEPS)
	scripts/ci-gate-test.sh
	scripts/merge-pr-test.sh
	scripts/pull-image-test.sh
	scripts/engine-test.sh
	scripts/gradle-retry-test.sh
	scripts/ios-test.sh
	scripts/pages-test.sh
	scripts/release-android-test.sh
	scripts/adr-index.sh --check

stack-test:
	scripts/stack-test.sh

format: $(DEPS)
	$(DEV) npm run format

# An installable app in build/apk, signed with the debug key. VARIANT=debug
# makes a development build, which needs a Metro server.
VARIANT ?= release
apk: $(DEPS)
	scripts/android.sh env $(SETTINGS) apps/mobile/build-apk.sh $(VARIANT)

# Feeds the app a track on an emulator, which needs KVM. Gradle and the emulator
# run one after the other.
recorder-test: MKFA_BACKEND = https://backend.mkfa.test
recorder-test: $(DEPS)
	scripts/android.sh env $(SETTINGS) apps/mobile/build-apk.sh test
	scripts/android.sh --emulator apps/mobile/e2e/run.sh

# The browser build in build/web, for a site that serves it under this path.
MKFA_WEB_BASE ?= /mkfa
web: $(DEPS)
	rm -rf build/web
	$(DEV) env MKFA_WEB_BASE=$(MKFA_WEB_BASE) $(SETTINGS) npm run web:build -w @mkfa/mobile -- --output-dir ../../build/web

# Tests the files that are published, and signing in with a second build for a stand-in backend.
WEB_TEST_BACKEND := http://127.0.0.1:8081
web-test: web
	rm -rf build/web-sign-in
	$(DEV) env MKFA_WEB_BASE=$(MKFA_WEB_BASE) EXPO_PUBLIC_MKFA_BACKEND=$(WEB_TEST_BACKEND) npm run web:build -w @mkfa/mobile -- --output-dir ../../build/web-sign-in
	scripts/web-test.sh $(MKFA_WEB_BASE) $(WEB_TEST_BACKEND)

$(DEPS): package-lock.json
	MKFA_DEV_NET=1 $(DEV) npm ci --no-audit --no-fund
	touch $@
