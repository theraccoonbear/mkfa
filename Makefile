# Every node command runs in the pinned container through scripts/dev.sh.
DEV := scripts/dev.sh
DEPS := node_modules/.package-lock.json

.PHONY: check test script-test stack-test format apk recorder-test web web-test cloudflare-fit
check: $(DEPS)
	$(DEV) npm run check

test: script-test $(DEPS)
	$(DEV) npm test

script-test:
	scripts/ci-gate-test.sh
	scripts/merge-pr-test.sh
	scripts/pull-image-test.sh
	scripts/gradle-retry-test.sh
	scripts/ios-test.sh
	scripts/pages-test.sh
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

# The browser build in build/web, for a site that serves it under this path.
MKFA_WEB_BASE ?= /mkfa
web: $(DEPS)
	rm -rf build/web
	$(DEV) env MKFA_WEB_BASE=$(MKFA_WEB_BASE) npm run web:build -w @mkfa/mobile

web-test: web
	scripts/web-test.sh $(MKFA_WEB_BASE)

# CPU time and storage of the backend's work in Cloudflare's runtime (ADR-1055).
FIT := tools/cloudflare-fit
cloudflare-fit: $(DEPS) $(FIT)/node_modules/.package-lock.json
	MKFA_DEV_TIMEOUT=3600 $(DEV) env PROCESSES=$(PROCESSES) ONLY="$(ONLY)" node $(FIT)/measure.ts

$(FIT)/node_modules/.package-lock.json: $(FIT)/package-lock.json
	MKFA_DEV_NET=1 $(DEV) npm ci --prefix $(FIT) --no-audit --no-fund
	touch $@

$(DEPS): package-lock.json
	MKFA_DEV_NET=1 $(DEV) npm ci --no-audit --no-fund
	touch $@
