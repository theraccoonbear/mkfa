# Every node command runs in the pinned container through scripts/dev.sh.
DEV := scripts/dev.sh
DEPS := node_modules/.package-lock.json
# What a build is made of, for files of raw data (ADR-1076). Empty without git.
COMMIT = EXPO_PUBLIC_MKFA_COMMIT=$(shell git describe --always --dirty --abbrev=40 --exclude='*')

.PHONY: check test script-test stack-test format apk recorder-test web web-test brand icons symbols illustrations places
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
	scripts/expo-fetch-order-test.sh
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
	scripts/android.sh env $(COMMIT) apps/mobile/build-apk.sh $(VARIANT)

# Feeds the app a track on an emulator, which needs KVM. Gradle and the emulator
# run one after the other. PART=recorder or PART=others runs only some of the tests.
PART ?=
recorder-test: $(DEPS)
	scripts/android.sh env $(COMMIT) apps/mobile/build-apk.sh test
	scripts/android.sh --emulator apps/mobile/e2e/run.sh $(PART)

# The browser build in build/web, for a site that serves it under this path.
MKFA_WEB_BASE ?= /mkfa
web: $(DEPS)
	rm -rf build/web
	$(DEV) env MKFA_WEB_BASE=$(MKFA_WEB_BASE) $(COMMIT) npm run web:build -w @mkfa/mobile

web-test: web
	scripts/web-test.sh $(MKFA_WEB_BASE)

# The app's PNG icons and launch image, from the SVGs in assets/brand (ADR-1138).
BRAND := tools/brand
brand: $(BRAND)/node_modules/.package-lock.json
	$(DEV) node $(BRAND)/render.ts

$(BRAND)/node_modules/.package-lock.json: $(BRAND)/package-lock.json
	MKFA_DEV_NET=1 $(DEV) npm ci --prefix $(BRAND) --no-audit --no-fund
	touch $@

# The interface icons of the app, one SVG each and their shapes as data, from the kit's sheet.
icons:
	$(DEV) node tools/brand/icons.ts
	$(DEV) npx prettier --write apps/mobile/src/icons/shapes.ts

# The map symbols: one SVG each, and the images of the map as PNG and SVG.
symbols: $(BRAND)/node_modules/.package-lock.json
	$(DEV) node $(BRAND)/symbols.ts
	$(DEV) npx prettier --write apps/mobile/src/mapSymbols.ts apps/mobile/src/mapSymbolPngs.ts

# The illustrations of the app and the lockup of its About screen as data, from the kit's SVGs.
illustrations:
	$(DEV) node tools/brand/illustrations.ts
	$(DEV) npx prettier --write apps/mobile/src/illustrations/shapes.ts apps/mobile/src/about/lockup.ts

# The files of places that come with the app, from pinned sources (ADR-1208).
places: $(DEPS)
	MKFA_DEV_NET=1 MKFA_DEV_TIMEOUT=5400 $(DEV) node packages/core/tools/places/build.ts

$(DEPS): package-lock.json
	MKFA_DEV_NET=1 $(DEV) npm ci --no-audit --no-fund
	touch $@
