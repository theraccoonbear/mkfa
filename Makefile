# Every node command runs in the pinned container through scripts/dev.sh.
DEV := scripts/dev.sh
DEPS := node_modules/.package-lock.json

.PHONY: check test script-test stack-test format apk recorder-test
check: $(DEPS)
	$(DEV) npm run check

test: script-test $(DEPS)
	$(DEV) npm test

script-test:
	scripts/ci-gate-test.sh
	scripts/merge-pr-test.sh
	scripts/pull-image-test.sh
	scripts/gradle-retry-test.sh
	scripts/adr-index.sh --check

stack-test:
	scripts/stack-test.sh

format: $(DEPS)
	$(DEV) npm run format

# An installable app in build/apk, signed with the debug key. VARIANT=debug
# makes a development build, which needs a Metro server.
VARIANT ?= release
apk: $(DEPS)
	scripts/android.sh apps/mobile/build-apk.sh $(VARIANT)

# Feeds the app a track on an emulator, which needs KVM. Gradle and the emulator
# run one after the other.
recorder-test: $(DEPS)
	scripts/android.sh apps/mobile/build-apk.sh test
	scripts/android.sh --emulator apps/mobile/e2e/run.sh

$(DEPS): package-lock.json
	MKFA_DEV_NET=1 $(DEV) npm ci --no-audit --no-fund
	touch $@
